import { stickSize } from "../objects/stick.js";

// Authored resting hand poses and actual mesh-local grip points. Each grip
// moves with the same character socket; no separate item animation rig.
export const heldPoses={
  stick:{pitch:.29,shoulder:1.06,elbow:.92,wrist:.08,grip:[-.57,-.025,0]},
  mushroom:{pitch:.27,shoulder:1.10,elbow:.78,wrist:0,grip:[-.025,-.31,0]},
  stone:{pitch:.18,shoulder:1.16,elbow:.45,wrist:0,grip:[0,-.12,0]}
};
export function gripRotation(B,kind,side){
  const p=heldPoses[kind],sign=side==="L"?1:-1,Q=B.Quaternion,V=B.Vector3;
  // Convert a deliberate character-relative orientation into the authored
  // resting hand's local frame. It remains attached during motion.
  const hand=Q.RotationYawPitchRoll(0,p.pitch,-sign*p.shoulder)
    .multiply(Q.RotationYawPitchRoll(sign*p.elbow,0,0))
    .multiply(Q.RotationYawPitchRoll(sign*p.wrist,0,0));
  let desired=Q.Identity();
  if(kind==="stick"){
    const x=new V(sign*.22,.77,-.60).normalize(),z=V.Cross(x,V.Up()).normalize(),y=V.Cross(z,x).normalize();
    desired=Q.RotationQuaternionFromAxis(x,y,z);
  }else if(kind==="mushroom")desired=Q.RotationYawPitchRoll(0,-.08,sign*.04);
  return hand.conjugate().multiply(desired);
}
export function setGripScale(B,mesh,item,factor=1){
  const grip=heldPoses[item.kind].grip,s=item.scale.map(n=>n*factor*(item.kind==="stick"?stickSize.handScale:item.kind==="stone"?.86:1));
  mesh.scaling.set(...s);
  const m=new B.Matrix();mesh.rotationQuaternion.toRotationMatrix(m);
  mesh.position.copyFrom(B.Vector3.TransformNormal(new B.Vector3(-grip[0]*s[0],-grip[1]*s[1],-grip[2]*s[2]),m));
}

export function attachHeldModel(character,mesh,item,side,name){
  const B=BABYLON;
  mesh.name=name;mesh.parent=character.sockets["hand"+side];
  mesh.rotationQuaternion=gripRotation(B,item.kind,side);
  setGripScale(B,mesh,item);
  return mesh;
}
export function createHeldModel(character,assets,item,side,name){
  const B=BABYLON,mesh=assets[item.kind].mesh.clone(name,null,true);
  attachHeldModel(character,mesh,item,side,name);
  if(item.kind==="stone"&&item.color){
    mesh.material=mesh.material.clone(name+" tint");
    mesh.material.diffuseColor=B.Color3.FromHexString(item.color);
    mesh.metadata={privateMaterial:mesh.material};
  }
  mesh.isPickable=false;mesh.setEnabled(true);
  return mesh;
}
export function disposeHeldModel(mesh){
  if(!mesh)return;
  const privateMaterial=mesh.metadata?.privateMaterial;
  mesh.dispose();privateMaterial?.dispose();
}
