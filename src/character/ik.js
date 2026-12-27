// Two-bone reach in rig-local space. The character root remains the world
// transform; neither this solver nor the pose editor changes bone lengths.
export function createLimbIK(rig, bind) {
  const B=BABYLON, {bones}=rig,{Vector3:Vec,Quaternion:Q}=B;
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
      const radians=limit*Math.PI/180;
      chains[kind+side]={kind,sign,upper,middle,end,a,b,pole:V(pole).normalize(),
        min:Math.sqrt(a*a+b*b+2*a*b*Math.cos(radians)),max:a+b-.00001};
    }
  }
  // One rig-local workspace. Two planted contacts are solved every tick;
  // interactive hands reuse exactly the same vectors, never creating a
  // second solver or retaining scratch references in authoritative state.
  const origin=new Vec(),delta=new Vec(),direction=new Vec(),bend=new Vec(),middle=new Vec(),end=new Vec(),
    first=new Vec(),second=new Vec(),normal=new Vec(),axisX=new Vec(),axisY=new Vec(),axisZ=new Vec(),temp=new Vec();
  const orientation=new Q(),identity=Q.Identity(),blendInput=new Q(),blendResult=new Q(),
    saved=Array.from({length:3},()=>new Q());
  // Public position reads return independent values for authored callers.
  const position=name=>bones[name].getAbsolutePosition();
  function orient(bone,dir,n,chain){
    if(chain.kind==="hand"){
      dir.scaleToRef(chain.sign,axisX);n.scaleToRef(chain.sign,axisY);
    }else{
      n.negateToRef(axisX);dir.negateToRef(axisY);
    }
    Vec.CrossToRef(axisX,axisY,axisZ);axisZ.normalize();
    Q.RotationQuaternionFromAxisToRef(axisX,axisY,axisZ,orientation);
    bone.setRotationQuaternion(orientation,B.Space.WORLD);
  }
  function solve(name,target,footRotation=null,poleOverride=null){
    const c=chains[name];bones[c.upper].getAbsolutePositionToRef(null,origin);
    target.subtractToRef(origin,delta);const distance=delta.length();
    if(distance>1e-6)delta.scaleToRef(1/distance,direction);
    else{bones[c.end].getAbsolutePositionToRef(null,direction);direction.subtractInPlace(origin).normalize();}
    const reach=Math.max(c.min,Math.min(c.max,distance)),pole=poleOverride??c.pole;
    direction.scaleToRef(Vec.Dot(pole,direction),temp);pole.subtractToRef(temp,bend);
    // At the pole singularity, keep a deterministic side-facing bend.
    if(bend.lengthSquared()<1e-6){
      const axis=Math.abs(direction.x)<.8?B.Axis.X:B.Axis.Y;
      direction.scaleToRef(Vec.Dot(axis,direction),temp);axis.subtractToRef(temp,bend);
    }
    bend.normalize();
    const along=(c.a*c.a+reach*reach-c.b*c.b)/(2*reach);
    const height=Math.sqrt(Math.max(0,c.a*c.a-along*along));
    direction.scaleToRef(along,temp);origin.addToRef(temp,middle);
    bend.scaleToRef(height,temp);middle.addInPlace(temp);
    direction.scaleToRef(reach,temp);origin.addToRef(temp,end);
    middle.subtractToRef(origin,first);first.normalize();
    end.subtractToRef(middle,second);second.normalize();
    Vec.CrossToRef(first,second,normal);normal.normalize();
    orient(bones[c.upper],first,normal,c);
    orient(bones[c.middle],second,normal,c);
    // A planted foot keeps its sole orientation independent of the leg bend.
    bones[c.end].setRotationQuaternion(c.kind==="foot"?(footRotation??identity):identity,c.kind==="foot"?B.Space.WORLD:B.Space.LOCAL);
    if(c.kind==="foot")rig.updateTunicDrape(c.sign===1?"L":"R");
  }
  function blendBone(bone,rest,weight){
    bone.getRotationQuaternionToRef(B.Space.LOCAL,null,blendInput);
    Q.SlerpToRef(rest,blendInput,weight,blendResult);
    bone.setRotationQuaternion(blendResult,B.Space.LOCAL);
  }
  function blendHand(side,target,weight,pole=null){
    const name="hand"+side,c=chains[name];
    const upper=bones[c.upper],middle=bones[c.middle],end=bones[c.end];
    upper.getRotationQuaternionToRef(B.Space.LOCAL,null,saved[0]);
    middle.getRotationQuaternionToRef(B.Space.LOCAL,null,saved[1]);
    end.getRotationQuaternionToRef(B.Space.LOCAL,null,saved[2]);
    solve(name,target,null,pole);
    blendBone(upper,saved[0],weight);blendBone(middle,saved[1],weight);blendBone(end,saved[2],weight);
  }
  return {chains,position,solve,blendHand};
}
