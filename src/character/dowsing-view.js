import {dowsingItem,dowsingSignal} from "../game/dowsing.js";
import {forkGrips} from "../objects/dowsing.js";
import {attachHeldModel} from "./held.js";
import {consuming} from "../game/actions.js";
import {clamp,lerp} from "../math.js";

// One physical Y-shaped prop and two grip contacts. The signal changes
// the angle of that prop; hands solve to its contacts, not to independent
// animated points. No extra HUD, particles or replicated bone state.
export function createDowsingPresenter(character){
  const B=BABYLON,V=B.Vector3,Q=B.Quaternion,{root,rig}=character;
  let mesh=null,item=null,weight=0,pitch=0,turn=0,tremor=0,age=0,entry=null,lastSignal=null;
  function reset(){
    if(mesh&&!mesh.isDisposed()&&item)attachHeldModel(character,mesh,item,"R",mesh.name);
    mesh=null;item=null;entry=null;lastSignal=null;weight=pitch=turn=tremor=0;
  }
  function update(world,p,motion,held,view,dt,allowed=true){
    const active=allowed&&dowsingItem(world,{...p,motion})?.id===view?.id&&!consuming(p.foodAction,world.tick)&&held&&!held.isDisposed();
    if(!active){if(mesh)reset();return;}
    if(mesh!==held){
      reset();mesh=held;item=view;
      const local=mesh.computeWorldMatrix(true).multiply(root.computeWorldMatrix(true).clone().invert()),rotation=new Q(),position=new V();
      local.decompose(new V(),rotation,position);entry={rotation,position};mesh.parent=root;mesh.scaling.set(...view.scale);
    }
    age+=dt;
    const p0=motion.position;
    if(!lastSignal||world.itemRevision!==lastSignal.revision||Math.hypot(p0.x-lastSignal.x,p0.y-lastSignal.y,p0.z-lastSignal.z)>.055||Math.abs(motion.yaw-lastSignal.yaw)>.035){
      lastSignal={x:p0.x,y:p0.y,z:p0.z,yaw:motion.yaw,revision:world.itemRevision,value:dowsingSignal(world,p0,motion.yaw)};
    }
    const signal=lastSignal.value,t=1-Math.exp(-dt*9);
    weight=lerp(weight,1,t);
    pitch=lerp(pitch,-.07-.18*signal.strength-.43*signal.close,t);
    turn=lerp(turn,clamp(signal.bearing,-1.1,1.1)*signal.strength*.42,t);
    tremor=lerp(tremor,signal.strength*(.035+.048*signal.close),t);
    const wobble=tremor*Math.sin(age*17),yaw=turn+wobble,tipPitch=pitch+tremor*.85*Math.sin(age*12),
      forward=new V(-Math.sin(yaw)*Math.cos(tipPitch),Math.sin(tipPitch),-Math.cos(yaw)*Math.cos(tipPitch)),
      side=new V(Math.cos(yaw),0,-Math.sin(yaw)),up=V.Cross(forward,side).normalize(),
      q=Q.RotationQuaternionFromAxis(forward,side,up);
    const pelvis=rig.ik.position("pelvis"),pos=new V(turn*.035,.72+(pelvis.y-.45)*.48,-.43);
    mesh.rotationQuaternion=Q.Slerp(entry.rotation,q,weight);mesh.position.copyFrom(V.Lerp(entry.position,pos,weight));mesh.computeWorldMatrix(true);
    const matrix=new B.Matrix();mesh.rotationQuaternion.toRotationMatrix(matrix);
    for(let n=0;n<2;n++){
      const hand=n===0?"L":"R",sign=n===0?1:-1,contact=mesh.position.add(V.TransformNormal(new V(...forkGrips[n].map((v,i)=>v*view.scale[i])),matrix)),
        shoulder=rig.ik.position("shoulder"+hand),wrist=contact.add(shoulder.subtract(contact).normalize().scale(.061));
      rig.ik.blendHand(hand,wrist,weight,new V(sign*.68,-.46,.26));
      // The palm, not the elbow's inherited direction, points into the
      // prong. Both wrists share their actual solved grip contact.
      const direction=contact.subtract(rig.ik.position("wrist"+hand)).normalize().scale(sign),z=V.Cross(direction,V.Up()).normalize(),y=V.Cross(z,direction).normalize();
      const bone=rig.bones["wrist"+hand],goal=Q.RotationQuaternionFromAxis(direction,y,z);
      bone.setRotationQuaternion(Q.Slerp(bone.getRotationQuaternion(B.Space.WORLD),goal,weight),B.Space.WORLD);
    }
  }
  return {update,reset};
}
