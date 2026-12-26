import { reachSeconds, recoverSeconds, pickupContactSeconds,isBasket,basketContact } from "../game/actions.js";
import { clamp, smooth } from "../math.js";

// Layer a quick reach over the motor's current frame, keeping its foot
// contacts. The target is resampled as the character approaches or walks on.
export function createPickupAction(character,item,onGrab,forcedSide=null){
  const B=BABYLON,{root,rig}=character,{bones,ik}=rig,V=B.Vector3;
  const basket=isBasket(item.kind),contact=basket?basketContact(root.position,item):item;
  const targetWorld=new V(contact.x,contact.y,contact.z);
  const localTarget=()=>V.TransformCoordinates(targetWorld,root.computeWorldMatrix(true).clone().invert());
  const twoHanded=item.kind==="pot",initial=localTarget(),side=forcedSide||(initial.x>.055?"L":"R");

  let elapsed=0,recovery=0,grabbed=false,finished=false;
  const reachTime=reachSeconds,recoverTime=recoverSeconds;
  function apply(weight,target,walk){
    if(weight<=0)return;
    const distance=Math.hypot(target.x,target.z),far=clamp((distance-.25)/.35,0,1);
    const angle=Math.atan2(-target.x,-target.z),turn=clamp(angle,-1.15,1.15);
    const dir=new V(target.x,0,target.z).normalize();
    const pelvis=ik.position("pelvis"),height=smooth((target.y+.015)/.60),low=.175+.255*height;
    const desired=new V(dir.x*.04,low,dir.z*.075);
    walk.posePelvis(V.Lerp(pelvis,desired,weight));
    const bend=(.74+.31*far)*(1-.83*height);
    for(const [name,amount,yaw] of [["spine",-.64,.64],["chest",-.36,.36],["head",.70,0]]){
      const start=bones[name].getRotation(B.Space.LOCAL).clone();
      bones[name].setRotation(V.Lerp(start,new V(amount*bend,turn*yaw,0),weight),B.Space.LOCAL);
    }
    for(const hand of twoHanded?["L","R"]:[side]){
      const contact=twoHanded?target.add(new V((hand==="L"?1:-1)*.30,.015,0)):target;
      const startWrist=ik.position("wrist"+hand),shoulder=ik.position("shoulder"+hand);
      const wristTarget=contact.add(shoulder.subtract(contact).normalize().scale(.060));
      ik.blendHand(hand,V.Lerp(startWrist,wristTarget,weight),weight);
    }
  }
  function update(dt,walk){
    if(finished)return true;
    elapsed+=dt;
    const target=localTarget();
    if(!grabbed){
      const weight=smooth(elapsed/reachTime);apply(weight,target,walk);
      if((elapsed>=(twoHanded?reachTime:pickupContactSeconds)&&Math.hypot(target.x,target.z)<(twoHanded?.57:basket?.86:.70))||(forcedSide&&elapsed>=reachTime)){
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
