const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};

// One arm action with three intentional arcs. Feet stay planted; release is
// sampled at the authored key, not at an arbitrary point in the animation.
export function createThrowAction(character,style,onRelease){
  const B=BABYLON,{rig}=character,{bones,ik}=rig,V=B.Vector3;
  const names=["shoulderR","elbowR","wristR"],start=ik.position("wristR").clone();
  const rests=names.map(n=>bones[n].getRotationQuaternion(B.Space.LOCAL).clone());
  const chest=bones.chest.getRotation(B.Space.LOCAL).clone();
  const paths={
    underhand:{duration:.55,release:.30,wind:[-.31,.51,.19],send:[-.31,.76,-.28],follow:[-.28,.94,-.22],twist:-.12},
    overhand:{duration:.69,release:.37,wind:[-.43,1.04,.13],send:[-.34,1.04,-.27],follow:[-.30,.69,-.34],twist:-.24},
    behind:{duration:.60,release:.30,wind:[-.32,.62,-.20],send:[-.40,1.04,.22],follow:[-.40,.93,.28],twist:.20}
  };
  const p=paths[style],wind=V.FromArray(p.wind),send=V.FromArray(p.send),follow=V.FromArray(p.follow);
  let elapsed=0,released=false;
  function apply(t){
    const u=t/p.duration,r=p.release/p.duration,windEnd=r*.55,followEnd=r+(1-r)*.44;
    let target,weight;
    if(u<windEnd){const a=smooth(u/windEnd);target=V.Lerp(start,wind,a);weight=a;}
    else if(u<r){target=V.Lerp(wind,send,smooth((u-windEnd)/(r-windEnd)));weight=1;}
    else if(u<followEnd){target=V.Lerp(send,follow,smooth((u-r)/(followEnd-r)));weight=1;}
    else{const a=smooth((u-followEnd)/(1-followEnd));target=V.Lerp(follow,start,a);weight=1-a;}
    bones.chest.setRotation(V.Lerp(chest,chest.add(new V(-.045,p.twist,.05)),Math.sin(Math.PI*u)),B.Space.LOCAL);
    ik.solve("handR",target);
    names.forEach((n,i)=>bones[n].setRotationQuaternion(B.Quaternion.Slerp(rests[i],bones[n].getRotationQuaternion(B.Space.LOCAL),weight),B.Space.LOCAL));
  }
  return {update(dt){
    const t=Math.min(p.duration,elapsed+dt);
    if(!released&&t>=p.release){apply(p.release);onRelease();released=true;}
    elapsed=t;apply(t);return t>=p.duration;
  }};
}
