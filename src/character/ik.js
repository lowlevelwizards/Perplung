// Two-bone reach in rig-local space. The character root remains the world
// transform; neither this solver nor the pose editor changes bone lengths.
export function createLimbIK(rig, bind) {
  const B=BABYLON, {bones,skeleton}=rig;
  const V=values=>B.Vector3.FromArray(values);
  const chains={};
  for(const side of ["L","R"]){
    const sign=side==="L"?1:-1;
    for(const [kind,names,pole,limit] of [
      ["hand",["shoulder","elbow","wrist"],[sign*.35,-.25,1],145],
      ["foot",["hip","knee","ankle"],[0,0,-1],150]
    ]){
      const [upper,middle,end]=names.map(name=>name+side);
      const a=B.Vector3.Distance(V(bind[upper][1]),V(bind[middle][1]));
      const b=B.Vector3.Distance(V(bind[middle][1]),V(bind[end][1]));
      chains[kind+side]={kind,sign,upper,middle,end,a,b,pole:V(pole).normalize(),limit:limit*Math.PI/180};
    }
  }
  function position(name){
    skeleton.computeAbsoluteMatrices(true);
    return bones[name].getAbsolutePosition();
  }
  function orient(bone, direction, normal, chain){
    let x,y;
    if(chain.kind==="hand"){
      x=direction.scale(chain.sign);
      y=normal.scale(chain.sign);
    }else{
      x=normal.negate();
      y=direction.negate();
    }
    const z=B.Vector3.Cross(x,y).normalize();
    bone.setRotationQuaternion(B.Quaternion.RotationQuaternionFromAxis(x,y,z),B.Space.WORLD);
  }
  function solve(name,target,footRotation=null){
    const c=chains[name], origin=position(c.upper);
    const delta=target.subtract(origin), distance=delta.length();
    const direction=distance>1e-6?delta.scale(1/distance):position(c.end).subtract(origin).normalize();
    const min=Math.sqrt(c.a*c.a+c.b*c.b+2*c.a*c.b*Math.cos(c.limit));
    const reach=Math.max(min,Math.min(c.a+c.b-.00001,distance));
    let bend=c.pole.subtract(direction.scale(B.Vector3.Dot(c.pole,direction)));
    // At the pole singularity, keep a deterministic side-facing bend.
    if(bend.lengthSquared()<1e-6){
      const axis=Math.abs(direction.x)<.8?B.Axis.X:B.Axis.Y;
      bend=axis.subtract(direction.scale(B.Vector3.Dot(axis,direction)));
    }
    bend.normalize();
    const along=(c.a*c.a+reach*reach-c.b*c.b)/(2*reach);
    const height=Math.sqrt(Math.max(0,c.a*c.a-along*along));
    const middle=origin.add(direction.scale(along)).add(bend.scale(height));
    const end=origin.add(direction.scale(reach));
    const first=middle.subtract(origin).normalize(),second=end.subtract(middle).normalize();
    const normal=B.Vector3.Cross(first,second).normalize();
    orient(bones[c.upper],first,normal,c);
    skeleton.computeAbsoluteMatrices(true);
    orient(bones[c.middle],second,normal,c);
    skeleton.computeAbsoluteMatrices(true);
    // A planted foot keeps its sole orientation independent of the leg bend.
    if(c.kind==="foot") bones[c.end].setRotationQuaternion(footRotation||B.Quaternion.Identity(),B.Space.WORLD);
    else bones[c.end].setRotationQuaternion(B.Quaternion.Identity(),B.Space.LOCAL);
    const actual=position(c.end);
    return {requested:target.clone(),actual,error:B.Vector3.Distance(actual,target)};
  }
  return {chains,position,solve};
}
