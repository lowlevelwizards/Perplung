import {forkCarryGrip} from "../objects/dowsing.js";
import { cookedMushroomTint,cookedFishTint,itemMeshKind,isTorchKind,isFish,featherKinds } from "../game/catalog.js";
import { traversalStow } from "../game/mantle.js";
import { installTorchCharMaterial } from "../objects/crafting.js";
import {rodGrip,fishGrip} from "../objects/fishing.js";
import {staffGrip} from "./staff.js";
import { stickSize } from "../objects/stick.js";

// Stable presentation records shared by local and remote actors. Item
// identity and cooking status still come exclusively from the world.
export function itemViewLookup(world,recordFor,assets){
  const views=new Map();
  return id=>{
    if(!id)return null;
    const item=world().items[id];if(!item)return null;
    let view=views.get(id);
    if(!view){
      const record=recordFor(id);if(!record)return null;
      view={id,kind:itemMeshKind(item.kind),color:item.kind==="mushroom"?assets.mushroom.colorFor(id):item.color,scale:item.scale,record,sizeClass:item.sizeClass,cooked:false};
      views.set(id,view);
    }
    view.rope=item.rope??null;view.type=item.kind;view.cooked=!!item.cooked;view.fuelTicks=item.fuelTicks;view.burnUntil=item.burnUntil;return view;
  };
}
// Authored resting hand poses and actual mesh-local grip points. Each grip
// moves with the same character socket; no separate item animation rig.
export const heldPoses={
  torch:{pitch:.24,shoulder:.92,elbow:.64,wrist:.08,grip:[-.66,.006,0]},
  thread:{pitch:.20,shoulder:1.16,elbow:.55,wrist:0,grip:[0,.30,0]},
  rope:{pitch:.34,shoulder:.97,elbow:1.02,wrist:.06,grip:[0,.25,0]},
  cloth:{pitch:.20,shoulder:1.16,elbow:.50,wrist:0,grip:[0,.10,0]},
  rod:{pitch:.30,shoulder:1.04,elbow:.64,wrist:.04,grip:rodGrip},
  ...Object.fromEntries(["minnow","perch","trout","carp"].map(kind=>[kind,{pitch:.20,shoulder:1.10,elbow:.55,wrist:0,grip:fishGrip}])),
  branch:{pitch:.24,shoulder:.98,elbow:.75,wrist:.03,grip:staffGrip},
  forkedStick:{pitch:.29,shoulder:1.06,elbow:.92,wrist:.08,grip:forkCarryGrip},
  ...Object.fromEntries(featherKinds.map(kind=>[kind,{pitch:.20,shoulder:1.10,elbow:.58,wrist:0,grip:[-.54,0,0]}])),
  relic:{pitch:.20,shoulder:1.16,elbow:.50,wrist:0,grip:[0,.10,0]},
  stick:{pitch:.29,shoulder:1.06,elbow:.92,wrist:.08,grip:[-.57,-.025,0]},
  berry:{pitch:.24,shoulder:1.10,elbow:.78,wrist:0,grip:[0,.51,.05]},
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
  if(kind==="branch"){
    const x=new V(sign*.13,.97,-.20).normalize(),z=V.Cross(x,V.Forward()).normalize(),y=V.Cross(z,x).normalize();
    desired=Q.RotationQuaternionFromAxis(x,y,z);
  }else if(isFish(kind)||featherKinds.includes(kind)){
    const x=new V(sign*.08,.96,.18).normalize(),z=V.Cross(x,V.Forward()).normalize(),y=V.Cross(z,x).normalize();desired=Q.RotationQuaternionFromAxis(x,y,z);
  }else if(kind==="stick"||kind==="forkedStick"||kind==="torch"||kind==="rod"){
    const x=new V(sign*(kind==="torch"?.46:.22),kind==="torch"?.84:.77,kind==="torch"?-.28:kind==="rod"?-.76:-.60).normalize(),z=V.Cross(x,V.Up()).normalize(),y=V.Cross(z,x).normalize();
    desired=Q.RotationQuaternionFromAxis(x,y,z);
  }else if(kind==="mushroom")desired=Q.RotationYawPitchRoll(0,-.08,sign*.04);
  return hand.conjugate().multiply(desired);
}
export function setGripScale(B,mesh,item,factor=1){
  if(item.kind==="pot"){mesh.scaling.set(...item.scale.map(n=>n*factor));return;}
  const grip=heldPoses[item.kind].grip,s=item.scale.map(n=>n*factor*(item.kind==="stick"?stickSize.handScale:item.kind==="stone"?.86:1));
  mesh.scaling.set(...s);
  const m=new B.Matrix();mesh.rotationQuaternion.toRotationMatrix(m);
  mesh.position.copyFrom(B.Vector3.TransformNormal(new B.Vector3(-grip[0]*s[0],-grip[1]*s[1],-grip[2]*s[2]),m));
}

const shownScale=new WeakMap();
export function poseHeldTraversal(mesh,item,motion,pop=1){
  if(!mesh||!item||item.kind==="pot")return;
  const r=item.rope,d=r?Math.hypot(motion.position.x-r.a.point.x,motion.position.y+.62-r.a.point.y,motion.position.z-r.a.point.z):0;
  const coil=r?.a?.point?.y!=null ? .14+.86*Math.sqrt(Math.max(0,1-d/12)) : 1;
  const scale=pop*coil*(item.kind==="torch"&&item.burnUntil?1:1-traversalStow(motion.traversal));
  if(shownScale.get(mesh)===scale)return;
  shownScale.set(mesh,scale);
  mesh.setEnabled(scale>.012);
  setGripScale(BABYLON,mesh,item,Math.max(.012,scale));
}

export const handSide=item=>isTorchKind(item?.kind)||item?.rope?"L":"R";
export function attachHeldModel(character,mesh,item,side,name){
  const B=BABYLON;
  mesh.name=name;mesh.parent=item.kind==="pot"?character.root:character.sockets["hand"+side];
  mesh.rotationQuaternion=item.kind==="pot"?B.Quaternion.Identity():gripRotation(B,item.kind,side);
  setGripScale(B,mesh,item);
  return mesh;
}
const torchMeshes=new WeakMap();
export function visibleTorchModels(scene){let models=torchMeshes.get(scene);if(!models){models=new Map();torchMeshes.set(scene,models);}return models;}
export function createHeldModel(character,assets,item,side,name){
  const B=BABYLON,asset=assets[item.kind],mesh=((item.kind==="stick"||item.kind==="forkedStick"||item.kind==="branch")&&item.color?asset.gatheredMesh:asset.meshFor?.(item.id)??asset.mesh).clone(name,null,true);
  attachHeldModel(character,mesh,item,side,name);
  if((item.kind==="stone"||item.kind==="stick"||item.kind==="forkedStick"||item.kind==="branch")&&item.color||(item.kind==="mushroom"||isFish(item.kind))&&item.cooked){
    mesh.material=mesh.material.clone(name+" tint");
    mesh.material.diffuseColor=item.cooked?new B.Color3(...(isFish(item.kind)?cookedFishTint:cookedMushroomTint)):B.Color3.FromHexString(item.color);
    mesh.metadata={privateMaterial:mesh.material};
  }
  if(item.kind==="torch"){mesh.material=mesh.material.clone(name+" torch tint");installTorchCharMaterial(mesh.material);mesh.metadata={privateMaterial:mesh.material,torchId:item.id};const models=visibleTorchModels(mesh.getScene());models.set(item.id,mesh);mesh.onDisposeObservable.addOnce(()=>{if(models.get(item.id)===mesh)models.delete(item.id);});}
  mesh.metadata={...mesh.metadata,heldItemId:item.id};mesh.isPickable=false;mesh.setEnabled(true);
  return mesh;
}
export function disposeHeldModel(mesh){
  if(!mesh)return;
  const privateMaterial=mesh.metadata?.privateMaterial;
  mesh.dispose();privateMaterial?.dispose();
}


// A two-handed object has one rigid transform; both hand targets derive from
// its actual handle contacts, not from independently animated props.
export function posePotCarry(character,mesh,walk=null,lift=null){
  const B=BABYLON,{ik}=character.rig,pelvis=ik.position("pelvis"),size=mesh.scaling.x;
  const step=walk?.contacts().step,phase=step?Math.PI*step.elapsed/step.duration:0,sign=step?.swing==="L"?1:-1;
  const sway=step?Math.sin(phase)*sign*.020:0,fore=step?Math.sin(2*phase)*.012:0;
  const target=new B.Vector3(pelvis.x*.5+sway,Math.max(.19,.69+(pelvis.y-.45)*1.55),-.565+(.80-size)*.5+fore);
  mesh.position.copyFrom(lift?B.Vector3.Lerp(lift.position,target,lift.weight):target);
  const q=B.Quaternion.RotationYawPitchRoll(sway*.8,fore*.7,sway*.9);
  mesh.rotationQuaternion=lift?B.Quaternion.Slerp(lift.rotation,q,lift.weight):q;
  const rotation=new B.Matrix();mesh.rotationQuaternion.toRotationMatrix(rotation);
  for(const side of ["L","R"]){
    // Grip the rear portion of each handle, closer to the shoulder.
    const contact=new B.Vector3((side==="L"?1:-1)*.53*size,.105*size,.18*size);
    const grip=mesh.position.add(B.Vector3.TransformNormal(contact,rotation));
    const shoulder=ik.position("shoulder"+side),wrist=grip.add(shoulder.subtract(grip).normalize().scale(.060));
    ik.solve("hand"+side,wrist);
  }
}
