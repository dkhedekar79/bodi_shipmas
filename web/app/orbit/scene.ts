import * as T from "three";
import { makeBodi } from "./bodi";
import face from "./face.json";

const ease = T.MathUtils.smoothstep;
const mix = T.MathUtils.lerp;
const tau = Math.PI * 2;

// Move past the limb of a rotating ice world on the way to the desktop.
function icePlanet() {
  const terrain = new T.TextureLoader().load("/orbit/ice.webp");
  terrain.wrapS = T.RepeatWrapping;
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
        vec3 ice=texture2D(terrain,coord).rgb;
        float sun=max(0.,dot(n,normalize(vec3(-.35,.62,-.65))));
        float cracks=smoothstep(.18,.96,ice.r);
        vec3 rock=vec3(.002,.007,.025)+ice*vec3(.008,.026,.065)*cracks;
        vec3 light=vec3(.12,.46,1.)*(sun*.58+pow(rim,4.)*.45);
        gl_FragColor=vec4(rock+light*(.22+cracks)+vec3(.35,.67,1.)*pow(rim,15.),1.);
        #include <colorspace_fragment>
      }`,
  });
  return new T.Mesh(new T.SphereGeometry(23, 112, 76), surface);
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

export function orbitScene(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "low-power" });
  if (!context) return;
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const camera = new T.PerspectiveCamera(36, 1, .2, 110);
  const scene = new T.Scene();
  const distance = 5 / Math.tan(Math.PI / 10);
  camera.position.z = distance;
  const { figure, pose } = makeBodi();
  const { rings, glints } = makeOrbit();
  const shards = iceField();
  const scan = constellation();
  const planet = icePlanet();
  scene.add(figure, rings, scan, planet, ...shards);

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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7, Math.sqrt(2600000 / (w * h))));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    const W = 10 * w / h;
    const scale = mobile ? Math.min(.808, W * .152) : Math.min(1.22, W * .085);
    const drift = ease(p, .03, 1);
    const dive = ease(p, 1.1, 1.94);
    const back = ease(p, 5.08, 5.98);
    const fly = Math.sin(drift * Math.PI);
    const center = mobile ? 0 : W * .211;
    const rise = mobile ? 1.69 : .08;
    const x = mix(center * (1 - drift), center, back);
    // Hold the original artwork at rest and match its pose before each greeting.
    // Scrolling takes control immediately, including during the initial hold.
    const beat = t % 8;
    const greeting = ease(beat, 2.1, 2.36) * (1 - ease(beat, 5.76, 6.02));
    const live = Math.max(greeting, ease(p, 0, .075));
    if (live !== previousBlend) {
      canvas.parentElement?.style.setProperty("--live", live.toFixed(3));
      previousBlend = live;
    }
    const motion = Math.max(ease(p, .025, .22), ease(beat, 2.36, 2.96) * (1 - ease(beat, 5.18, 5.76)));
    const heroY = mobile ? 1.76 - drift * 1.76 : .13;
    const y = mix(heroY + fly * .98 + Math.sin(t * 1.4) * .096 * motion - dive * 3.6, rise + Math.sin(t * 1.35) * .135, back);
    const z = 2.15 * fly - dive * (1 - back) * 4.3;
    const size = scale * mix(1.05 - drift * .39 - dive * .66, .925, back);
    figure.visible = size > .003 && live > 0;
    figure.position.set(x + mouseX * .105 * motion, y + mouseY * .065 * motion, z);
    figure.scale.setScalar(Math.max(.001, size));
    const yaw = (mobile ? .34 : .115) * (1 - drift + back);
    figure.rotation.set(
      (mobile ? .08 : -.06) + mouseY * .074 * motion + fly * .2,
      yaw + (Math.sin(t * .61) * .05 + mouseX * .17) * motion + dive * 2.14 + back * (Math.PI * 2 - 2.14),
      .025 * Math.cos(t * 1.2) * motion - drift * .17 + .17 * back - .36 * fly,
    );
    pose(t, mouseX * .066 * motion, drift - back, beat - 2.52);

    rings.visible = figure.visible;
    rings.position.copy(figure.position);
    rings.scale.setScalar(size * (.9 + .43 * fly));
    rings.rotation.z = Math.sin(t * .56) * .038 + .77 * drift + .99 * dive + back * 4.48;
    rings.rotation.y = -.1 + Math.sin(t * .39) * .134;
    glints.forEach((g, i) => {
      const a = t * .39 + i * 3.37 + p * 1.8;
      const radius = i ? 4.21 : 3.91;
      g.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    });

    const vision = ease(p, 3.32, 3.91) * (1 - ease(p, 4.25, 4.71));
    scan.visible = vision > .003;
    if (scan.visible) {
      scan.scale.setScalar(vision * scale * .203);
      scan.position.set(mobile ? -.29 : -center - .45, rise + .65, 0);
      scan.rotation.set(.34 + Math.sin(t * 1.4) * .15, .47 + (1 - vision) * 1.92 + .12 * Math.cos(t * .72), -.11, "YXZ");
    }
    const pass = ease(p, 1.26, 2.85) * (1 - ease(p, 3.22, 4.68));
    planet.visible = pass > .01;
    if (planet.visible) {
      planet.position.set((p - 3) * W * 1.7, -42 + 15 * pass, -28);
      planet.rotation.set(.23, p * .39 + t * .008, .16);
    }
    snow.rotation.z = t * .004 + .16 * p;
    snow.position.set(mouseX * .2, mouseY * .28 + .4 * Math.sin(p), -5.35 + 2 * Math.sin(p * 1.63));
    const travel = p * 3.68;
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
      const clear = mobile ? projectedY > .05 : p > .5 && p < 5.6 || projectedX > .24;
      const edge = ease(3.16 - Math.abs(projectedY), 0, .75) * ease(11 - depth, 0, 2);
      const size = edge * (mobile ? .47 : 1);
      shard.scale.setScalar(size * shard.userData.radius);
      shard.scale.y *= 1.37 + Math.sin(i) * .37;
      shard.visible = clear && size > 0;
    });
    renderer.render(scene, camera);
    if (!canvas.hasAttribute("data-ready")) canvas.dataset.ready = "";
  }

  function dispose() {
    scene.traverse(obj => {
      if (obj instanceof T.Mesh || obj instanceof T.Line || obj instanceof T.Points) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
    });
    planet.material.uniforms.terrain.value.dispose();
    renderer.dispose();
  }
  return { draw, dispose };
}
