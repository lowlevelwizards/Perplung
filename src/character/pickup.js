import { joints } from "./rig.js";
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};

// One short, interruptible action owns the existing rig while locomotion rests.
export function createPickupAction(character,item,onGrab,forcedSide=null){
  const B=BABYLON,{root,rig}=character,{bones,ik}=rig,V=B.Vector3;
  const inverse=root.computeWorldMatrix(true).clone().invert();
  const target=V.TransformCoordinates(new V(item.x,item.y,item.z),inverse);
  const side=forcedSide||(target.x>.035?"L":"R"),names=["shoulder","elbow","wrist"].map(n=>n+side);
  const starts=Object.fromEntries(names.map(n=>[n,bones[n].getRotationQuaternion(B.Space.LOCAL).clone()]));
  const startWrist=ik.position("wrist"+side);
  const startPelvis=ik.position("pelvis");
  const startSpine=bones.spine.getRotation(B.Space.LOCAL).clone(),
    startChest=bones.chest.getRotation(B.Space.LOCAL).clone(),startHead=bones.head.getRotation(B.Space.LOCAL).clone();
  const distance=Math.hypot(target.x,target.z),far=clamp((distance-.25)/.35,0,1);
  const crouch=new V(0,.17+clamp(target.y-.055,0,.20)*.53,-.075-.045*far);
  const bend=.74+.31*far;
  let elapsed=0,grabbed=false,finished=false;
  const duration=.96,grabAt=.48;
  function apply(time){
    const down=time<=grabAt?smooth(time/grabAt):1-smooth((time-grabAt)/(duration-grabAt));
    const reach=time<=grabAt?smooth((time-.08)/(grabAt-.08)):1-smooth((time-grabAt)/(duration-grabAt));
    bones.pelvis.setPosition(V.Lerp(startPelvis,crouch,down),B.Space.LOCAL);
    bones.pelvis.setRotation(new V(-(.38+.24*far)*down,0,0),B.Space.LOCAL);
    bones.spine.setRotation(V.Lerp(startSpine,new V(-bend*.64,0,0),down),B.Space.LOCAL);
    bones.chest.setRotation(V.Lerp(startChest,new V(-bend*.36,0,0),down),B.Space.LOCAL);
    bones.head.setRotation(V.Lerp(startHead,new V(.65+.20*far,0,0),down),B.Space.LOCAL);
    for(const s of ["L","R"])ik.solve("foot"+s,V.FromArray(joints["ankle"+s][1]));
    const shoulder=ik.position(names[0]);
    const wristTarget=target.add(shoulder.subtract(target).normalize().scale(.060));
    ik.solve("hand"+side,V.Lerp(startWrist,wristTarget,reach));
    // Blend from the displayed local arm orientation to avoid an IK snap.
    for(const n of names){
      const solved=bones[n].getRotationQuaternion(B.Space.LOCAL);
      bones[n].setRotationQuaternion(B.Quaternion.Slerp(starts[n],solved,reach),B.Space.LOCAL);
    }
    return V.Distance(ik.position("hand"+side),target);
  }
  function update(dt){
    if(finished)return true;
    const time=Math.min(duration,elapsed+dt);
    if(!grabbed&&time>=grabAt){
      const error=apply(grabAt);
      if(error<=.15)onGrab(side); // actual hand contact, not a timer-only pickup
      grabbed=true;
    }
    elapsed=time;apply(elapsed);
    if(elapsed>=duration)finished=true;
    return finished;
  }
  return {update,side};
}
