const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};

// Layer a quick reach over the motor's current frame, keeping its foot
// contacts. The target is resampled as the character approaches or walks on.
export function createPickupAction(character,item,onGrab,forcedSide=null){
  const B=BABYLON,{root,rig}=character,{bones,ik}=rig,V=B.Vector3;
  const targetWorld=new V(item.x,item.y,item.z);
  const localTarget=()=>V.TransformCoordinates(targetWorld,root.computeWorldMatrix(true).clone().invert());
  const initial=localTarget(),side=forcedSide||(initial.x>.055?"L":"R");
  const names=["shoulder","elbow","wrist"].map(n=>n+side);
  let elapsed=0,recovery=0,grabbed=false,finished=false;
  const reachTime=.18,recoverTime=.23;
  function apply(weight,target,walk){
    if(weight<=0)return Infinity;
    const distance=Math.hypot(target.x,target.z),far=clamp((distance-.25)/.35,0,1);
    const angle=Math.atan2(-target.x,-target.z),turn=clamp(angle,-1.15,1.15);
    const dir=new V(target.x,0,target.z).normalize();
    const pelvis=ik.position("pelvis"),low=.175+clamp(target.y-.055,0,.20)*.53;
    const desired=new V(dir.x*.04,low,dir.z*.075);
    walk.posePelvis(V.Lerp(pelvis,desired,weight));
    const bend=.74+.31*far;
    for(const [name,amount,yaw] of [["spine",-.64,.64],["chest",-.36,.36],["head",.70,0]]){
      const start=bones[name].getRotation(B.Space.LOCAL).clone();
      bones[name].setRotation(V.Lerp(start,new V(amount*bend,turn*yaw,0),weight),B.Space.LOCAL);
    }
    const starts=names.map(n=>bones[n].getRotationQuaternion(B.Space.LOCAL).clone()),startWrist=ik.position("wrist"+side);
    const shoulder=ik.position(names[0]);
    const wristTarget=target.add(shoulder.subtract(target).normalize().scale(.060));
    ik.solve("hand"+side,V.Lerp(startWrist,wristTarget,weight));
    names.forEach((n,i)=>bones[n].setRotationQuaternion(B.Quaternion.Slerp(starts[i],bones[n].getRotationQuaternion(B.Space.LOCAL),weight),B.Space.LOCAL));
    return V.Distance(ik.position("hand"+side),target);
  }
  function update(dt,walk){
    if(finished)return true;
    elapsed+=dt;
    const target=localTarget();
    if(!grabbed){
      const weight=smooth(elapsed/reachTime),error=apply(weight,target,walk);
      if((elapsed>=.07&&Math.hypot(target.x,target.z)<.70&&error<=.15)||(forcedSide&&elapsed>=reachTime)){
        onGrab(side);grabbed=true;recovery=0;
      }else if(elapsed>=1.0||(elapsed>.16&&Math.hypot(target.x,target.z)>1.15)){grabbed=true;recovery=0;}
    }else{
      recovery+=dt;apply(1-smooth(recovery/recoverTime),target,walk);
      finished=recovery>=recoverTime;
    }
    return finished;
  }
  return {update,side};
}
