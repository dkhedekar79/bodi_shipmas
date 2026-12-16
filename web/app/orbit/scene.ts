import * as T from "three";
import { wingWake } from "./wake";
import { lastMark, mark } from "./film";
import { createPodium } from "./podium";
import { pilot } from "./flight";
import { makeBodi } from "./bodi";
import face from "./face.json";

const ease = T.MathUtils.smoothstep;

const tau = Math.PI * 2;

// Move past the limb of a rotating ice world on the way to the desktop.
function icePlanet(redraw: () => void) {
  const terrain = new T.TextureLoader().load("/orbit/lunar-4k.webp", redraw);
  terrain.wrapS = T.RepeatWrapping;
  terrain.format = T.RedFormat;
  terrain.anisotropy = 4;
  const surface = new T.ShaderMaterial({
    uniforms: { terrain: { value: terrain } },
    vertexShader: `
      varying vec3 N, V;
      varying vec2 coord;
      void main(){
        vec4 point=modelViewMatrix*vec4(position,1.);
        N=normalMatrix*normal;
        V=-point.xyz;
        coord=uv;
        gl_Position=projectionMatrix*point;
      }`,
    fragmentShader: `
      uniform sampler2D terrain;
      varying vec3 N, V;
      varying vec2 coord;
      void main(){
        vec3 n=normalize(N);
        float rim=1.-clamp(dot(n,normalize(V)),0.,1.);
        float rock=texture2D(terrain,coord).r;
        float ridges=rock-texture2D(terrain,coord,2.5).r;
        float sun=smoothstep(-.03,.48,dot(n,normalize(vec3(-.35,.72,-.58))));
        float frost=clamp(rock+1.15*ridges,.01,1.);
        vec3 shade=vec3(.004,.012,.033);
        vec3 light=mix(shade,vec3(.44,.71,1.),sun);
        vec3 edge=vec3(.05,.27,.66)*pow(rim,5.)+vec3(.39,.69,1.)*pow(rim,23.);
        gl_FragColor=vec4(light*frost*frost+edge,1.);
        #include <colorspace_fragment>
      }`,
  });
  return new T.Mesh(new T.SphereGeometry(23, 112, 76), surface);
}

// A distant, fixed star field. Concentrate the faintest stars along a tilted galactic plane.
function nightSky(terrain: T.Texture) {
  const positions = [], colors = [];
  let seed = 417;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 22000; i++) {
    const x = random() * 4 - 2;
    const y = i < 6000 ? random() * 2 - 1 :
      .28 - .38*x + .04*Math.sin(8*x) + (random()+random()+random()-1.5)*.22;
    const brightness = i < 6000 ? .04 + .8*random()**7 : .01 + .1*random()**4;
    positions.push(x, y, 0);
    colors.push(brightness*(.54+.6*random()), brightness*.84, brightness);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors,3));
  const stars = new T.Points(geometry, new T.ShaderMaterial({
    vertexColors:true, transparent:true, depthWrite:false,
    vertexShader:`
      varying vec3 tint; varying float fade;
      void main(){
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        gl_PointSize = 1.;
        // Fade behind the atmosphere before reaching the icy horizon.
        tint = color;
        fade = smoothstep(-.16,.18,gl_Position.y/gl_Position.w);
      }`,
    fragmentShader:`
      varying vec3 tint; varying float fade;
      void main(){
        gl_FragColor = vec4(tint,.77*fade);
        #include <colorspace_fragment>
      }`,
  }));
  const moon = new T.Mesh(new T.SphereGeometry(1,64,40), new T.ShaderMaterial({
    uniforms:{ terrain:{ value:terrain } },
    vertexShader:`
      varying vec3 N;
      varying vec2 coord;
      void main(){
        N = normalMatrix * normal;
        coord = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D terrain;
      varying vec3 N;
      varying vec2 coord;
      void main(){
        vec3 n = normalize(N);
        float albedo = texture2D(terrain,coord).r;
        float sun = max(0.,dot(n,normalize(vec3(.86,.45,-.47))));
        vec3 color = vec3(.004,.009,.021) + vec3(.69,.83,1.) * sun;
        gl_FragColor = vec4(color * (.15 + albedo * albedo),1.);
        #include <colorspace_fragment>
      }`,
  }));
  return { stars, moon };
}

function constellation() {
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(face.vertices, 3));
  geo.setIndex(face.indices);
  geo.computeVertexNormals();
  const mesh = new T.Group();
  mesh.add(new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0x0a203e, transparent: true, opacity: .69, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  mesh.add(new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0x8edeff, wireframe: true, transparent: true, opacity: .42 })));
  mesh.add(new T.Points(geo, new T.PointsMaterial({ color: 0xa8efff, size: .17 })));
  for (const s of [-1, 1]) {
    const pupil = new T.Mesh(new T.SphereGeometry(.362, 14, 12), new T.MeshBasicMaterial({ color: 0xf5ffff }));
    pupil.position.set(s * 3.13, 2.66, 3.94);
    mesh.add(pupil);
    const path = [pupil.position, new T.Vector3(s * .55, -2, 13.3)];
    mesh.add(new T.Line(new T.BufferGeometry().setFromPoints(path), new T.LineBasicMaterial({ color: 0x79e9ff, transparent: true, opacity: .64 })));
  }
  return mesh;
}

function iceField() {
  const geometry = new T.IcosahedronGeometry(1);
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec3 N, P;
      void main(){
        N=normalMatrix*normal;
        P=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 N, P;
      void main(){
        vec3 norm=normalize(N);
        float rim=pow(1.-abs(norm.z),1.3);
        float facet=dot(norm,normalize(vec3(.27,.95,.45)));
        float shine=pow(max(0.,facet),13.)+.62*rim;
        float seam=smoothstep(.968,1.,length(P));
        vec3 c=mix(vec3(.095,.33,.73),vec3(.63,.9,1.),.4+.38*facet);
        gl_FragColor=vec4(c+shine+seam,.43+shine+seam);
      }`,
  });
  return Array.from({ length: 20 }, (_, i) => {
    const mesh = new T.Mesh(geometry, material);
    const r = (i % 4 === 0 ? .25 : i % 3 === 0 ? .115 : .07);
    mesh.userData.radius = r;
    return mesh;
  });
}

function makeOrbit() {
  const rings = new T.Group();
  const glints: T.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const radius = i ? 4.21 : 3.91;
    const ring = new T.Group();
    ring.rotation.set(.24 + i * .095, -.15, .39 - i * .075, "ZXY");
    const pts = Array.from({length: 240}, (_, j) => {
      const a = tau * j / 240;
      return new T.Vector3(radius * Math.cos(a), 0, radius * Math.sin(a));
    });
    ring.add(new T.LineLoop(new T.BufferGeometry().setFromPoints(pts),
      new T.LineBasicMaterial({ color: 0xb8e7ff, transparent: true, opacity: i ? .19 : .48 })));
    const dot = new T.Mesh(new T.SphereGeometry(.047, 14, 10), new T.MeshBasicMaterial({ color: 0xd5f8ff }));
    glints.push(dot);
    ring.add(dot);
    rings.add(ring);
  }
  return { rings, glints };
}

export function orbitScene(canvas: HTMLCanvasElement, redraw: () => void) {
  const context = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "low-power" });
  if (!context) return;
  const foreground = canvas.parentElement?.querySelector<HTMLCanvasElement>(".flyer");
  const front = foreground?.getContext("webgl2", { antialias:true, alpha:true });
  if (!front || !foreground) return;
  // A transparent foreground keeps the flight continuous across DOM device demos.
  const flight = new T.WebGLRenderer({ canvas:foreground, context:front, alpha:true, antialias:true });
  const air = new T.Scene();
  const steer = pilot();
  const visionMark = mark("vision"), workspace = mark("work"), tracking = mark("time"), groups = mark("group");
  const axis = new T.Vector3(0,0,1);
  const turnAxis = new T.Vector3();
  const turn = new T.Quaternion();
  const angles = new T.Euler();
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const podium = createPodium(renderer);
  const camera = new T.PerspectiveCamera(36, 1, .2, 110);
  const scene = new T.Scene();
  const distance = 5 / Math.tan(Math.PI / 10);
  camera.position.z = distance;
  const { figure, pose, wings } = makeBodi();
  const wakes = wings.map(wingWake);
  const { rings, glints } = makeOrbit();
  const shards = iceField();
  const scan = constellation();
  const planet = icePlanet(redraw);
  const { stars, moon } = nightSky(planet.material.uniforms.terrain.value);
  scene.add(stars, moon, rings, scan, planet, ...shards);
  air.add(figure,...wakes.map(wake => wake.mesh));

  const dust = new Float32Array(1200 * 3);
  for (let i = 0; i < dust.length; i++) dust[i] = (Math.random() - .5) * (i % 3 === 0 ? 50 : 36);
  const snow = new T.Points(new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(dust, 3)),
    new T.PointsMaterial({ size: .021, color: 0xd7efff, transparent: true, opacity: .82, depthWrite: false }));
  scene.add(snow);

  let width = 0, height = 0, previousBlend = -1;
  function draw(p: number, t: number, mouseX: number, mouseY: number, mobile: boolean) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7, Math.sqrt(1600000 / (w * h))));
      renderer.setSize(w, h, false);
      flight.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(2300000 / (w*h))));
      flight.setSize(w,h,false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    // World units per viewport height at each depth in the perspective camera.
    const W = 10 * w / h;
    const skyHeight = 10 * (distance + 78) / distance;
    stars.scale.setScalar(skyHeight);
    stars.position.set(0, skyHeight * .08 * Math.sin(p), -78);
    stars.rotation.z = .09 * p;
    const moonHeight = 10 * (distance + 65) / distance;
    const offset = mobile ? -.37 : -.27;
    moon.scale.setScalar(moonHeight * (mobile ? .035 : .053));
    moon.position.set((offset - .32*Math.sin(p*.98)) * moonHeight * w/h,
      moonHeight * (.29 + .075*Math.sin(p*1.4)), -65);
    moon.quaternion.setFromUnitVectors(axis,turnAxis.set(-moon.position.x,-moon.position.y,distance+65).normalize());
    const scale = mobile ? Math.min(.808, W * .152) : Math.min(1.22, W * .085);
    const back = ease(p, lastMark - .92, lastMark - .02);
    const center = mobile ? 0 : W * .211;
    const rise = mobile ? 1.69 : .08;
    // Only hand off from the resting artwork once. Never swap mid-flight.
    const live = Math.max(ease(t,1.62,2.08),ease(p,0,.085), t > 0 ? previousBlend : 0);
    if (live !== previousBlend) {
      canvas.parentElement?.style.setProperty("--live",live.toFixed(3));
      previousBlend = live;
    }
    const path = steer(p,t,w/h,mobile);
    const ratio = Math.min(1, mobile ? W/5.15 : W/14.4);
    const projectedHeight = path.height * ratio;
    const size = scale * 1.05;
    const depth = size * .48 / projectedHeight;
    const x = (path.x-.5)*W*depth;
    const y = (.5-path.y)*10*depth;
    figure.position.set(x,y,distance*(1-depth));
    figure.scale.setScalar(size);
    // Face the viewer at the edges of the frustum, then bank around local axes.
    figure.quaternion.setFromUnitVectors(axis, turnAxis.set(-x,-y,distance*depth).normalize());
    angles.set(path.pitch + mouseY*.04, path.yaw + mouseX*.105, path.roll, "ZXY");
    figure.quaternion.multiply(turn.setFromEuler(angles));
    pose(t,path.gaze+mouseX*.065,path.effort,path.roll,path.phase,1-ease(p,0,.3));
    for (const wake of wakes) wake.update(t,path.effort);
    rings.visible = (p < .7 || p > lastMark - .7) && live > 0;
    rings.position.copy(figure.position);
    rings.scale.setScalar(size*.9);
    rings.rotation.z = Math.sin(t*.56)*.038 + p*.38;
    rings.rotation.y = -.1 + Math.sin(t*.39)*.134;
    const strength = live * (1-ease(Math.min(p,lastMark-p),.05,.7));
    rings.children.forEach((ring,i) => {
      const line = ring.children[0] as T.LineLoop<T.BufferGeometry,T.LineBasicMaterial>;
      line.material.opacity = strength * (i ? .19 : .48);
      glints[i].scale.setScalar(strength);
    });
    glints.forEach((g, i) => {
      const a = t * .39 + i * 3.37 + p * 1.8;
      const radius = i ? 4.21 : 3.91;
      g.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    });

    const vision = ease(p - visionMark, -.68, -.09) * (1 - ease(p - visionMark, .25, .71));
    scan.visible = vision > .003;
    if (scan.visible) {
      scan.scale.setScalar(vision * scale * .203);
      scan.position.set(mobile ? -.29 : -center - .45, rise + .65, 0);
      scan.rotation.set(.34 + Math.sin(t * 1.4) * .15, .47 + (1 - vision) * 1.92 + .12 * Math.cos(t * .72), -.11, "YXZ");
    }
    const pass = ease(p - workspace, -1.55, -.15) * (1 - ease(p - workspace, .22, 1.5));
    planet.visible = pass > .01;
    if (planet.visible) {
      planet.position.set((p - workspace) * W * 1.7, -42 + 15 * pass, -28);
      planet.rotation.set(.23, p * .39 + t * .008, .16);
    }
    snow.rotation.z = t * .004 + .16 * p;
    snow.position.set(mouseX * .2, mouseY * .28 + .4 * Math.sin(p), -5.35 + 2 * Math.sin(p * 1.63));
    const travel = p * 3.68;
    // Keep the floating ice outside the chart labels and scores.
    const charts = ease(p - tracking, -.6, -.15) * (1 - ease(p - groups, .18, .65));
    shards.forEach((shard, i) => {
      const angle = i * 2.4 + travel * .17 + .049 * Math.sin(t * .38 + i);
      const depth = ((i * 7 + 9 + travel) % 29) - 17;
      const radius = (3.68 + i % 5 * .43) * Math.min(1.23, W * .11);
      const origin = mobile ? 0 : center * Math.cos(Math.PI * Math.min(p, 2)) * (1 - ease(p, 2, 3)) + center * back;
      shard.position.set(origin + Math.cos(angle) * radius - mouseX * .34,
        rise + Math.sin(angle) * radius * .78 + Math.sin(i + t * .46) * .19, depth);
      shard.rotation.set(i + .18 * t, angle + i + .21 * t, i * 2 + p * .26);
      const projectedY = shard.position.y / (1 - depth / distance);
      const projectedX = shard.position.x / (1 - depth / distance);
      const clear = mobile ? projectedY > .05 : p > .5 && p < lastMark - .4 || projectedX > .24;
      const edge = ease(3.16 - Math.abs(projectedY), 0, .75) * ease(11 - depth, 0, 2);
      const margin = ease(Math.abs(projectedX) / W, .39, .46);
      const size = live * edge * (mobile ? .47 : 1) * (1 - charts * (1 - margin));
      shard.scale.setScalar(size * shard.userData.radius);
      shard.scale.y *= 1.37 + Math.sin(i) * .37;
      shard.visible = clear && size > 0;
    });
    renderer.render(scene, camera);
    podium.draw(p - groups, t, w/h, mouseX);
    flight.render(air,camera);
    if (!canvas.hasAttribute("data-ready")) canvas.dataset.ready = "";
  }

  function dispose() {
    for (const layer of [scene, air]) layer.traverse(obj => {
      if (obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
    });
    planet.material.uniforms.terrain.value.dispose();
    podium.dispose();
    renderer.dispose();
    flight.dispose();
  }
  return { draw, dispose };
}
