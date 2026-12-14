import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// Broad softboxes for the cloth, narrower strip reflections for the shells.
function finish(base: string, gloss: number, fabric = 0, body = false, glow = false) {
  return new T.ShaderMaterial({
    uniforms: {
      paint: { value: new T.Color(base) }, gloss: { value: gloss }, fabric: { value: fabric },
      body: { value: body }, glow: { value: glow }, nod: { value: new T.Matrix3() },
    },
    vertexShader: `
      uniform bool body;
      uniform mat3 nod;
      varying vec3 N, V, pos;
      void main() {
        pos = position;
        vec3 p=position, n=normal;
        if(body){
          float weight=smoothstep(-.5,.55,p.y);
          vec3 pivot=vec3(0.,.87,0.);
          p=mix(p,nod*(p-pivot)+pivot,weight);
          n=mix(n,nod*n,weight);
        }
        N=normalMatrix*n;
        vec4 point=modelViewMatrix*vec4(p,1.);
        V=-point.xyz;
        gl_Position=projectionMatrix*point;
      }`,
    fragmentShader: `
      uniform vec3 paint;
      uniform float gloss, fabric;
      uniform bool body, glow;
      varying vec3 N, V, pos;
      float grain(vec3 p) {
        p=fract(p*.1031);
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z)-.5;
      }
      float light(vec3 n, vec3 d, float k) {
        return pow(max(0.,dot(n,normalize(d))),k);
      }
      void main() {
        vec3 n=normalize(N), v=normalize(V);
        float edge=1.-clamp(dot(n,v),0.,1.);
        float fibre=grain(floor(pos*325.));
        float occlusion=1.;
        vec3 color=paint;
        if(body){
          // The cream bib follows the surface across the neck and curved abdomen.
          float h=(pos.y+.806)/1.052;
          float shape=pow(abs(h),2.7)+pow(abs(pos.x)/(.886-.105*exp(-pow(abs(h-.36)*3.,2.))),2.3);
          if(pos.z>0.){
            float seam=1.-smoothstep(.985,1.015,shape);
            color=mix(color,vec3(.875,.587,.45),seam);
            occlusion-=.26*exp(-abs(shape-1.)*39.);
            occlusion-=.43*exp(-length(vec2(pos.x*4.,(pos.y-.346)*11.)));
            float eye=length(vec2(abs(pos.x)-.365,max(0.,abs(pos.y-.925)-.224)));
            occlusion-=.59*exp(-max(eye-.12,0.)*18.);
            color+=vec3(.15,.069,.022)*exp(-abs(eye-.126)*27.);
          }
          float ear=length(vec2(pos.y-.9,pos.z));
          occlusion*=.35+.65*smoothstep(.6,.92,ear);
          occlusion*=1.-.38*smoothstep(.83,1.2,abs(pos.x))*exp(-abs(pos.y+.63));
          occlusion*=.56+.44*smoothstep(-2.18,-1.72,pos.y);
        }
        vec3 warm=vec3(1.,.56,.276), violet=vec3(.48,.15,1.);
        float key=max(0.,dot(n,normalize(vec3(-.48,.68,.84))));
        vec3 col=color*(.39+.59*key+.14*n.z);
        col+=color*vec3(.12,.065,.26)*max(0.,n.x);
        col*=1.-.21*max(0.,-n.y);
        col+=vec3(.25,.22,.42)*gloss*light(n,vec3(-.37,.75,.72),10.);
        col+=warm*(.42+gloss)*light(n,vec3(-.84,.53,.26),48.);
        col+=violet*.54*light(n,vec3(.76,.48,.21),18.);
        col+=pow(edge,3.)*(warm*max(-n.x,0.)+violet*max(n.x,0.))*(.53+gloss);
        col+=vec3(.25,.15,.36)*pow(edge,2.)*.12;
        vec3 r=reflect(-v,n);
        float strip=abs(r.y-.41-.2*r.x);
        col+=gloss*(vec3(.72,.56,1.)*exp(-strip*22.)*(1.-smoothstep(-.5,.4,r.z))
          +vec3(.49,.37,1.)*light(r,vec3(.28,.68,-.8),22.)
          +vec3(1.,.78,.53)*light(r,vec3(-.6,.46,-.7),20.));
        float metal=smoothstep(.18,.55,gloss);
        float panel=abs(r.y-.23+.23*r.x);
        col+=metal*(vec3(.7,.38,1.)*exp(-panel*8.)*.42
          +vec3(.67,.48,1.)*light(n,vec3(.19,.82,.55),35.)
          +vec3(1.,.81,.62)*light(n,vec3(-.64,.61,.48),28.));
        col+=warm*.22*light(n,vec3(-.72,.59,.38),61.);
        col+=metal*vec3(.6,.46,1.)*light(n,vec3(.16,.77,.62),85.);
        col*=occlusion*(1.+fabric*fibre*.15);
        if(glow) col=vec3(1.,.61,.34)+vec3(.1,.17,.16)*(edge+.6*key);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
}

function silhouette() {
  const profile = new T.CatmullRomCurve3([
    [0,-2.18],[.6,-2.14],[1,-1.98],[1.246,-1.64],[1.327,-1.17],
    [1.285,-.73],[1.175,-.27],[1.103,-.04],[1.14,.18],[1.23,.53],
    [1.245,.91],[1.18,1.25],[.963,1.62],[.61,1.89],[.29,2.006],[0,2.04],
  ].map(([r,y])=>new T.Vector3(r,y,0)));
  const rings = profile.getPoints(100).map(p=>new T.Vector2(p.x,p.y));
  const geo = new T.LatheGeometry(rings, 112);
  geo.scale(1,1,.914);
  return geo;
}

function foot() {
  const geo = puff(.495,.328,.53,.94);
  const points = geo.attributes.position;
  for(let i=0;i<points.count;i++){
    const x=points.getX(i), y=points.getY(i), z=points.getZ(i);
    const groove=Math.exp(-Math.pow((Math.abs(x)-.15-.042*z)*58,2))*Math.max(0,z);
    points.setXYZ(i,x,y<0 ? y*.25 : y-.042*groove,z-.069*groove);
  }
  geo.computeVertexNormals();
  return geo;
}

function puff(x: number, y: number, z: number, power = 1, pear = 0) {
  const geo = new T.SphereGeometry(1, 64, 44);
  const points = geo.attributes.position;
  const curve = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), power);
  for (let i = 0; i < points.count; i++) {
    const h = curve(points.getY(i));
    points.setXYZ(i, x * curve(points.getX(i)) * (1 - h * pear), y * h, z * curve(points.getZ(i)) * (1 - h * pear));
  }
  geo.computeVertexNormals();
  return geo;
}

export function makeBodi() {
  const figure = new T.Group();
  const body = finish("#242136", .044, .72, true);
  const fur = finish("#242136", .045, .72);
  const orange = finish("#ff8526", .13);
  const indigo = finish("#383456", .78);
  const band = finish("#23213e", .72);
  const cushion = finish("#15142a", .026, 1);
  const accent = finish("#716c9b", .62);
  const luminous = finish("#ffdeaf", .1, 0, false, true);
  const eyes: T.Mesh[] = [];
  const wings: T.Group[] = [];
  const boots: T.Mesh[] = [];

  function place(parent: T.Group, geo: T.BufferGeometry, material: T.Material, x: number, y: number, z: number) {
    const part = new T.Mesh(geo, material);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }

  place(figure, silhouette(), body, 0, 0, 0);
  const head = new T.Group();
  head.position.y = .87;
  figure.add(head);

  // A shallow orange diamond with a softly bevelled top and bottom.
  const beak = new T.Shape();
  beak.moveTo(-.131, .01);
  beak.lineTo(-.02,.082);
  beak.lineTo(.02,.082);
  beak.lineTo(.131,.01);
  beak.quadraticCurveTo(.15,0,.131,-.01);
  beak.lineTo(.016,-.053);
  beak.lineTo(-.016,-.053);
  beak.lineTo(-.131,-.01);
  beak.quadraticCurveTo(-.15,0,-.131,.01);
  beak.closePath();
  const bill = new T.ExtrudeGeometry(beak, { depth: .08, bevelSegments: 5, bevelSize: .018, bevelThickness: .05 });
  const vertices = bill.attributes.position;
  for (let i=0; i<vertices.count; i++) {
    const depth = vertices.getZ(i);
    vertices.setZ(i, depth + Math.max(0, depth) * (.8 - 10 * Math.abs(vertices.getY(i))));
  }
  bill.computeVertexNormals();
  place(head, bill, orange, 0, -.476, 1.024).rotation.x = -.1;

  const arc = new T.CatmullRomCurve3(Array.from({ length: 21 }, (_, i) => {
    const angle = i * Math.PI / 20;
    return new T.Vector3(1.375 * Math.cos(angle), 1.394 * Math.sin(angle) + .025, -.08);
  }));
  place(head, new T.TubeGeometry(arc, 70, .187, 32), cushion, 0, -.058, 0).scale.z = 1.62;
  place(head, new T.TubeGeometry(arc, 70, .138, 32), indigo, 0, .086, 0).scale.z = 2.08;
  place(head, new T.TubeGeometry(arc, 70, .015, 8), accent, 0, .075, .307);

  for (const side of [-1, 1]) {
    const eye = place(head, new T.CapsuleGeometry(.126, .47, 16, 32), luminous, side * .365, .055, 1.074);
    eye.rotation.y = side * .266;
    eye.scale.z = .48;
    eyes.push(eye);
    const cup = new T.Group();
    cup.position.set(side * 1.244, .008, .075);
    cup.rotation.y = -side * .23;
    cup.rotation.z = -side * .045;
    head.add(cup);
    place(cup, puff(.218, .70, .694, .81), cushion, 0, 0, 0);
    place(cup, new RoundedBoxGeometry(.205, .64, .289, 4, .096), indigo, side * .1, .505, -.065);
    function disc(r: number, width: number, distance: number, mat: T.Material) {
      const points = [
        [0, 0], [r * .9, 0], [r * .965, .01], [r, .05],
        [r, width - .045], [r * .978, width - .014], [r * .94, width], [0, width],
      ].map(([radius, depth]) => new T.Vector2(radius, depth));
      const piece = place(cup, new T.LatheGeometry(points, 72), mat, side * distance, 0, 0);
      piece.rotation.z = -side * Math.PI / 2;
    }
    disc(.678, .219, .081, accent);
    disc(.666, .095, .215, indigo);
    disc(.604, .178, .28, band);
    place(cup, puff(.036,.44,.44), accent, side * .455, 0, 0);
    place(cup, new T.TorusGeometry(.44, .009, 8, 80), indigo, side * .478, 0, 0).rotation.y = Math.PI / 2;

    const wing = new T.Group();
    wing.position.set(side * 1.013, -.159, .128);
    figure.add(wing);
    place(wing, puff(.395, .91, .418, 1, .02), fur, 0, -.69, .18);
    wings.push(wing);
    const boot = place(figure, foot(), orange, side * .65, -2.167, .586);
    boot.rotation.y = side * .24;
    boots.push(boot);
  }

  const rotation = new T.Matrix4();
  function pose(t: number, look: number, drive: number, bank: number, phase: number, welcome: number) {
    const stroke = Math.sin(phase - .42);
    const recovery = Math.cos(phase - .42);
    const wave = welcome * (1 - T.MathUtils.smoothstep(Math.abs(t - 3.62), .86, 1.42));
    head.rotation.set(
      .032 * Math.sin(t * 1.8) - .28 * drive,
      look,
      .21 * (1-drive) - bank*.34 + .033*Math.cos(t*1.48) + wave*.035,
    );
    body.uniforms.nod.value.setFromMatrix4(rotation.makeRotationFromEuler(head.rotation));
    const blink = Math.pow(Math.max(0,Math.cos(1.55*t - 5.8)), 148);
    for (let i = 0; i < 2; i++) {
      eyes[i].scale.y = 1 - .93*blink;
      const side = i ? 1 : -1;
      const reach = .43 + .13*stroke + drive*(.89 + .22*stroke) + side*bank*.29;
      const greeting = i ? wave : 0;
      wings[i].rotation.set(
        -.16 + drive*(.82 + .34*recovery),
        -greeting*.38 + side*drive*.26*recovery,
        side * T.MathUtils.lerp(reach, 1.94 + .245*Math.sin(t*7.8), greeting),
      );
      boots[i].rotation.x = -.04 + .98*drive + (.04+.19*drive)*Math.sin(phase-.9+side*.72);
      boots[i].rotation.z = side*drive*.15 - bank*.22;
    }
  }
  return { figure, pose, wings };
}
