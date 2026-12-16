import * as T from "three";

import { standings } from "./film";

// Use a second camera in the existing context. Viewport-relative units keep
// the crystal plinths registered with their HTML labels as the screen resizes.
export function createPodium(renderer: T.WebGLRenderer) {
  const camera = new T.OrthographicCamera(-1,1,1,0,.01,10);
  camera.position.z = 4;
  const stage = new T.Scene();
  const geometry = new T.CylinderGeometry(1,1,1,96);
  const rim = new T.TorusGeometry(.986,.016,10,96);
  const columns = standings.map(({ tint, height, rank }) => {
    const column = new T.Group();
    const crystal = new T.ShaderMaterial({
      uniforms: { color: { value: new T.Color(tint) }, light: { value: 0 } },
      transparent: true,
      vertexShader: `
        varying vec3 local;
        varying vec3 n;
        void main() {
          n = normal;
          local = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform vec3 color;
        uniform float light;
        varying vec3 local;
        varying vec3 n;
        void main() {
          float x=local.x;
          float edge=pow(1.-max(n.z,0.),2.);
          float top=exp(-10.*(.5-local.y));
          float strip=exp(-abs(x+.55)*10.)+.35*exp(-abs(x-.8)*24.);
          float cut=.25*step(.94,fract(10.*local.y));
          vec3 face=vec3(.009,.014,.051)+color*(.019+.2*edge+.09*strip+.14*top+cut*top);
          if(n.y>.9) face=color*(.23+.64*pow(length(local.xz),14.))+.03;
          gl_FragColor=vec4(face,light);
          #include <colorspace_fragment>
        }`,
    });
    const cap = new T.MeshBasicMaterial({ color: tint, transparent: true });
    const crown = new T.Mesh(rim,cap);
    crown.rotation.x = -Math.PI/2;
    crown.position.y = .5;
    column.add(new T.Mesh(geometry,crystal), crown);
    stage.add(column);
    return { column, crystal, cap, height, rank };
  });
  return {
    draw(offset: number, time: number, aspect: number, mouse: number) {
      const visibility = 1 - T.MathUtils.smoothstep(Math.abs(offset),.18,.57);
      if (!visibility) return;
      camera.left = -aspect/2;
      camera.right = aspect/2;
      camera.updateProjectionMatrix();
      const spacing = Math.min(.29 * aspect, .285);
      columns.forEach(({column,crystal,cap,height,rank},i) => {
        const enter = T.MathUtils.smoothstep(offset,-.55+(3-rank)*.064,-.04);
        const h = height * enter * visibility;
        const width = spacing * .451;
        column.scale.set(width,Math.max(h,.0001),width);
        column.position.set((i-1)*spacing,.305+h/2,0);
        column.rotation.set(.18,mouse*.18+.09*Math.sin(time*.6+i),0);
        crystal.uniforms.light.value = cap.opacity = visibility;
      });
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(stage,camera);
      renderer.autoClear = true;
    },
    dispose() {
      geometry.dispose();
      rim.dispose();
      columns.forEach(({crystal,cap}) => { crystal.dispose(); cap.dispose(); });
    },
  };
}
