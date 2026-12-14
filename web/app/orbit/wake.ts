import * as T from "three";

// Record actual wingtip positions. Each ribbon thins with age, so stopping or
// reversing the flight leaves the previous curve to dissipate in place.
export function wingWake(wing: T.Group) {
  const count = 36;
  const history = Array.from({length:count}, () => new T.Vector3());
  const positions = new T.BufferAttribute(new Float32Array(count * 6), 3);
  positions.setUsage(T.DynamicDrawUsage);
  const color = new T.BufferAttribute(new Float32Array(count * 8), 4);
  const geometry = new T.BufferGeometry();
  const indices: number[] = [];
  for (let i=0; i<count; i++) {
    const j = i*2;
    const fade = (1-i/count)**2;
    for (let k=0; k<2; k++) color.setXYZW(j+k,.39,.77,1,fade);
    if (i) indices.push(j-2,j-1,j, j,j-1,j+1);
  }
  geometry.setIndex(indices);
  geometry.setAttribute("position",positions);
  geometry.setAttribute("color",color);
  const material = new T.MeshBasicMaterial({
    transparent:true, vertexColors:true, side:T.DoubleSide, depthWrite:false,
    blending:T.AdditiveBlending,
  });
  const mesh = new T.Mesh(geometry,material);
  mesh.frustumCulled = false;
  const normal = new T.Vector3();
  let previous = -1;
  function update(time:number, effort:number) {
    const dt = time-previous;
    previous = time;
    mesh.visible = effort > .065;
    if (!mesh.visible) { previous = -1; return; }
    material.opacity = .38*effort*effort;
    const head = wing.localToWorld(history[0].set(0,-1.54,.18));
    if (dt > .15 || dt <= 0) history.forEach(point => point.copy(head));
    const step = Math.min(1,dt*60);
    for(let i=count-1;i>0;i--) history[i].lerp(history[i-1],step);
    history.forEach((point,i) => {
      const tangent = normal.subVectors(history[Math.max(0,i-1)],history[Math.min(count-1,i+1)]).normalize();
      const radius = .022*(1-i/count);
      const x = -tangent.y*radius, y = tangent.x*radius;
      positions.setXYZ(i*2,point.x+x,point.y+y,point.z);
      positions.setXYZ(i*2+1,point.x-x,point.y-y,point.z);
    });
    positions.needsUpdate=true;
  }
  return {mesh,update};
}
