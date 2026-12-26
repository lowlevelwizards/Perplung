import { throwTiming } from "../game/actions.js";
import { angleDelta, clamp, smooth } from "../math.js";

// The arm launches almost immediately, then follows through over the existing
// walking pose. No planted-foot wait or separate motor turn.
export function createThrowAction(character,style,onRelease,destination,side="R"){
  const B=BABYLON,{root,rig}=character,{bones,ik}=rig,V=B.Vector3;
  const paths={
    underhand:{...throwTiming.underhand,send:[-.31,.76,-.28],follow:[-.28,.94,-.22],twist:-.12},
    overhand:{...throwTiming.overhand,send:[-.34,1.04,-.27],follow:[-.30,.69,-.34],twist:-.24},
    behind:{...throwTiming.behind,send:[-.40,1.04,.22],follow:[-.40,.93,.28],twist:.20}
  };
  const p=paths[style],send=V.FromArray(p.send),follow=V.FromArray(p.follow);if(side==="L"){send.x*=-1;follow.x*=-1;}
  let elapsed=0,released=false;
  function apply(t){
    const chest=bones.chest.getRotation(B.Space.LOCAL).clone(),start=ik.position("wrist"+side).clone();
    const u=t/p.duration,r=p.release/p.duration,followEnd=r+(1-r)*.40;
    const yaw=Math.atan2(-(destination.x-root.position.x),-(destination.z-root.position.z))-root.rotation.y;
    const offset=yaw-(style==="behind"?Math.PI:0),turn=clamp(angleDelta(0,offset),-1.15,1.15);
    const shoulder=ik.position("shoulder"+side);
    const steer=v=>{const d=v.subtract(shoulder),c=Math.cos(turn),s=Math.sin(turn);return shoulder.add(new V(d.x*c+d.z*s,d.y,d.z*c-d.x*s));};
    let target,weight;
    if(u<r){weight=smooth(u/r);target=V.Lerp(start,steer(send),weight);}
    else if(u<followEnd){target=V.Lerp(steer(send),steer(follow),smooth((u-r)/(followEnd-r)));weight=1;}
    else{const a=smooth((u-followEnd)/(1-followEnd));target=V.Lerp(steer(follow),start,a);weight=1-a;}
    bones.chest.setRotation(V.Lerp(chest,chest.add(new V(-.045,p.twist*(side==="L"?-1:1)+turn*.50,.05)),Math.sin(Math.PI*u)),B.Space.LOCAL);
    ik.blendHand(side,target,weight);
  }
  return {update(dt){
    const t=Math.min(p.duration,elapsed+dt);
    if(!released&&t>=p.release){apply(p.release);onRelease();released=true;elapsed=t;return false;}
    elapsed=t;apply(t);return t>=p.duration;
  }};
}
