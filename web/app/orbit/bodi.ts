import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// Soft studio lighting, woven grain, and a cool edge light from the glacier.
function finish(base: string, rim: string, gloss = 0.1, fabric = 0, glow = false) {
  return new T.ShaderMaterial({
    uniforms: {
      glow: { value: glow }, paint: { value: new T.Color(base) }, rim: { value: new T.Color(rim) },
      gloss: { value: gloss }, fabric: { value: fabric },
    },
    vertexShader: `
      varying vec3 N;
      varying vec3 pos;
      void main() {
        pos = position;
        N = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform vec3 paint, rim;
      uniform float gloss, fabric;
      uniform bool glow;
      varying vec3 N;
      varying vec3 pos;
      float grain(vec3 p) {
        p=fract(p*.1031);
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }
      void main() {
        vec3 n=normalize(N);
        vec3 key=normalize(vec3(-.55,.78,.72));
        float edge=1.-max(0.,n.z);
        float noise=grain(floor(pos*410.))-.5;
        float light=max(dot(key,n),0.);
        vec3 col=paint*(.33+light*.74+noise*fabric*.15);
        col+=vec3(.315,.52,1.)*gloss*pow(max(0.,dot(n,normalize(key+vec3(0.,0.,1.)))),16.);
        col+=vec3(.11,.33,.93)*gloss*pow(max(0.,dot(n,normalize(vec3(1.,.34,.4)))),8.);
        col+=rim*pow(edge,2.1)*(.32+.85*max(0.,dot(n.xy,vec2(.94,.78)))+.3*fabric*noise);
        col+=vec3(.51,.35,1.)*pow(max(0.,dot(n,normalize(vec3(.76,.44,.12)))),12.)*.51;
        col+=vec3(1.,.58,.29)*pow(max(0.,dot(n,normalize(vec3(-.82,.54,.18)))),20.)*.62;
        col+=vec3(.33,.41,.86)*max(0.,-n.y)*(.034+gloss*.16);
        if(glow) col=col*.31+vec3(.72,.58,.36);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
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
  const fur = finish("#17162b", "#9c9bf1", .048, .38);
  const cream = finish("#ffdfc9", "#ccaefc", .05, .26);
  const orange = finish("#ff9632", "#ffa965", .13);
  const indigo = finish("#393965", "#9dd8ff", .45);
  const band = finish("#1b1a39", "#71baff", .22);
  const cushion = finish("#090e22", "#486196", .046, 1);
  const accent = finish("#726a97", "#addfff", .83);
  const ice = new T.MeshBasicMaterial({ color: 0xa49dda });
  const luminous = finish("#ffdfae", "#ffd59a", .16, 0, true);
  const eyes: T.Mesh[] = [];
  const wings: T.Group[] = [];
  const boots: T.Mesh[] = [];

  function place(parent: T.Group, geo: T.BufferGeometry, material: T.Material, x: number, y: number, z: number) {
    const part = new T.Mesh(geo, material);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }

  place(figure, puff(1.26, 1.43, 1.05, .88, .14), fur, 0, -.8, 0);
  place(figure, puff(.895, 1.12, .44, .70, .17), cream, 0, -.785, .696).rotation.x = .1;
  const head = new T.Group();
  head.position.y = .89;
  figure.add(head);
  place(head, puff(1.285, 1.13, 1.09, .9), fur, 0, 0, 0);

  // A shallow orange diamond with a softly bevelled top and bottom.
  const beak = new T.Shape();
  beak.moveTo(-.174, 0);
  beak.quadraticCurveTo(0, .176, .174, 0);
  beak.quadraticCurveTo(0, -.12, -.174, 0);
  const bill = new T.ExtrudeGeometry(beak, { depth: .08, bevelSegments: 5, bevelSize: .018, bevelThickness: .05 });
  place(head, bill, orange, 0, -.475, .998).rotation.x = -.15;

  const arc = new T.CatmullRomCurve3(Array.from({ length: 21 }, (_, i) => {
    const angle = i * Math.PI / 20;
    return new T.Vector3(1.409 * Math.cos(angle), 1.39 * Math.sin(angle) + .025, -.08);
  }));
  place(head, new T.TubeGeometry(arc, 70, .156, 18), cushion, 0, -.048, 0).scale.z = 1.62;
  place(head, new T.TubeGeometry(arc, 70, .107, 18), indigo, 0, .066, 0).scale.z = 2.23;
  place(head, new T.TubeGeometry(arc, 70, .015, 8), accent, 0, .106, .228);

  for (const side of [-1, 1]) {
    const eye = place(head, new T.CapsuleGeometry(.133, .39, 12, 28), luminous, side * .372, -.026, 1.048);
    eye.rotation.y = side * .204;
    eyes.push(eye);
    const cup = new T.Group();
    cup.position.set(side * 1.275, .043, 0);
    cup.rotation.z = -side * .09;
    head.add(cup);
    place(cup, puff(.206, .685, .68, .81), cushion, 0, 0, 0);
    place(cup, new RoundedBoxGeometry(.205, .64, .289, 4, .096), indigo, side * .1, .505, -.065);
    function disc(r: number, width: number, distance: number, mat: T.Material) {
      const points = [
        [0, 0], [r * .9, 0], [r * .965, .01], [r, .05],
        [r, width - .045], [r * .978, width - .014], [r * .94, width], [0, width],
      ].map(([radius, depth]) => new T.Vector2(radius, depth));
      const piece = place(cup, new T.LatheGeometry(points, 72), mat, side * distance, 0, 0);
      piece.rotation.z = -side * Math.PI / 2;
    }
    disc(.65, .24, .088, indigo);
    disc(.62, .105, .26, accent);
    disc(.599, .133, .31, band);
    disc(.529, .095, .38, indigo);
    place(cup, new T.TorusGeometry(.5, .015, 8, 80), ice, side * .477, 0, 0).rotation.y = Math.PI / 2;
    place(cup, puff(.055, .466, .466), band, side * .464, 0, 0);
    const wing = new T.Group();
    wing.position.set(side * .913, -.04, 0);
    figure.add(wing);
    place(wing, puff(.311, .868, .435, 1, -.12), fur, 0, -.64, .058);
    wings.push(wing);
    const boot = place(figure, puff(.46, .245, .52, .89), orange, side * .629, -2.048, .429);
    boot.rotation.y = side * .24;
    boots.push(boot);
  }

  function pose(t: number, look: number, lift: number) {
    head.rotation.set(.006 + .04 * Math.sin(t * 1.8) + .11 * lift, look, .035 * Math.cos(t * 1.5));
    const blink = Math.pow(Math.max(0, Math.cos(1.55 * t - 3)), 160);
    eyes.forEach(eye => { eye.scale.y = 1 - .93 * blink; });
    wings[0].rotation.set(-.26, 0, -.75 - .13 * Math.sin(t * 1.55) + lift * .48);
    // Three quick waves, then a relaxed flipper between greetings.
    const wave = (1 - lift) * (1 - T.MathUtils.smoothstep(Math.abs(t % 5.8 - 1.48), .96, 1.7));
    wings[1].rotation.set(-.21, 0, .47 + wave * (1.56 + .26 * Math.sin(t * 7.8)));
    head.rotation.z += wave * .085;
    head.position.y = .89 + wave * .046 * Math.sin(t * 7.8);
    boots[0].rotation.x = -.22 + .075 * Math.sin(t * 1.5);
    boots[1].rotation.x = -.13 + .08 * Math.cos(t * 1.5);
  }
  return { figure, pose };
}
