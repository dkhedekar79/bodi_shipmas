import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// A compact observatory in lunar orbit. Its dish tracks independently as the
// bus rolls underneath it. Solar cells share one instanced mesh per panel.
export function satellite(scene:T.Scene) {
  const bus=new T.Group(), dish=new T.Group();
  const shell=new T.MeshStandardMaterial({color:0xfff6eb,roughness:.32});
  const metal=new T.MeshStandardMaterial({color:0x6881a8,metalness:.52,roughness:.32});
  const copper=new T.MeshStandardMaterial({color:0xff823e,metalness:.27});
  const glass=new T.MeshStandardMaterial({color:0x242e78,metalness:.34,roughness:.28});
  const light=new T.MeshBasicMaterial({color:0xffecaf});
  function part(parent:T.Group,geometry:T.BufferGeometry,material:T.Material,x=0,y=0,z=0){
    const piece=new T.Mesh(geometry,material);
    piece.position.set(x,y,z);
    parent.add(piece);
    return piece;
  }
  const box=(x:number,y:number,z:number,r=.045)=>new RoundedBoxGeometry(x,y,z,3,r);
  const drum=(r:number,h:number)=>new T.CylinderGeometry(r,r,h,48);
  part(bus,box(1.65,1.29,1.48,.29),shell);
  part(bus,box(1.68,.165,1.51,.072),copper,0,-.236);
  part(bus,drum(.664,.3),metal,0,-.695);
  part(bus,drum(.534,.185),copper,0,-.903);
  part(bus,drum(.41,.132),glass,0,-1.016);
  part(bus,drum(.394,.18),metal,0,.69);
  for(const x of [-.21,.21]){
    part(bus,box(.154,.14,.11),glass,x,.174,.73);
    part(bus,box(.076,.079,.115),light,x,.179,.739);
  }
  const wings:T.Group[]=[];
  for(const side of [-1,1]){
    const arm=new T.Group();
    wings.push(arm);
    arm.position.x=side*.79;
    bus.add(arm);
    part(arm,drum(.07,.62),metal,side*.25).rotateZ(Math.PI/2);
    part(arm,drum(.14,.17),copper,side*.327).rotateZ(Math.PI/2);
    part(arm,box(2.42,1.12,.06),shell,side*1.69);
    const panels=new T.InstancedMesh(box(.276,.322,.076,.015),glass,24);
    const transform=new T.Matrix4();
    for(let i=0;i<24;i++){
      panels.setMatrixAt(i,transform.makeTranslation(side*(.674+i%8*.29),.34*(Math.floor(i/8)-1),0));
    }
    arm.add(panels);
  }
  bus.add(dish);
  dish.position.y=.795;
  const profile=[[0,0],[.25,.04],[.48,.131],[.73,.31],[.716,.352],[.47,.183],[.21,.083],[0,.062]];
  part(dish,new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),56),shell);
  part(dish,new T.TorusGeometry(.726,.021,8,60),copper,0,.329).rotateX(Math.PI/2);
  part(dish,drum(.032,.69),metal,0,.383);
  part(dish,new T.SphereGeometry(.087,20,12),copper,0,.748);
  const sun=new T.DirectionalLight(0xffeedb,2.66);
  sun.position.set(3,5,1);
  const rim=new T.DirectionalLight(0xffb287,3.25);
  rim.position.set(-3,1,-3);
  scene.add(bus,sun,rim,new T.HemisphereLight(0xfff8ff,0xadb8ff,1.91));
  return {
    move(time:number,aspect:number,compact:boolean) {
      const turn=time*.15;
      bus.scale.setScalar(Math.min(compact ? .062 : .074,aspect*.05));
      bus.position.set(aspect*((aspect < 2.25 ? .74 : .827)+.042*Math.sin(turn)),.622+.047*Math.cos(turn*.83),0);
      bus.rotation.set(.21+.23*Math.sin(turn),-.45+.32*Math.sin(turn*.68),-.42+.18*Math.cos(turn),"ZXY");
      dish.rotation.set(.68,.1,.59+.23*Math.sin(time*.42));
      wings[0].rotation.x=wings[1].rotation.x=-.72+.33*Math.cos(turn);
    },
    dispose(){
      bus.traverse(object=>{
        if(object instanceof T.Mesh) object.geometry.dispose();
        if(object instanceof T.InstancedMesh) object.dispose();
      });
      for(const mat of [shell,metal,copper,glass,light])mat.dispose();
    }
  };
}
