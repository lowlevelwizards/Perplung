// A short visual impulse on confirmed item placements; only active motions
// update, using the scatter batch's common upload boundary.
export function createItemSettling(scene,flush){
  const settling=new Map(),B=BABYLON;
  function start(record,from){
    const start=new B.Vector3(),end=new B.Vector3(),s0=new B.Vector3(),s1=new B.Vector3(),q0=new B.Quaternion(),q1=new B.Quaternion();
    from.decompose(s0,q0,start);record.matrix.decompose(s1,q1,end);
    settling.set(record.id,{record,start,end,s0,s1,q0,q1,time:0,
      duration:.49+Math.min(.13,B.Vector3.Distance(start,end)*.21),
      position:new B.Vector3(),scale:new B.Vector3(),rotation:new B.Quaternion(),wiggle:new B.Quaternion(),turned:new B.Quaternion(),matrix:new B.Matrix()});
  }
  // A short presentation-only impulse. Existing thin instances share their
  // original batches; no rigid bodies, clones, or idle animation scans.
  scene.onBeforeRenderObservable.add(()=>{
    if(!settling.size)return;
    const dt=Math.min(.06,scene.getEngine().getDeltaTime()/1000);
    for(const [id,s] of settling){
      const r=s.record;
      if(!r.active){settling.delete(id);continue;}
      s.time+=dt;const t=Math.min(1,s.time/s.duration),ease=t*t*(3-2*t);
      if(t>=1){r.present(r.matrix,false);settling.delete(id);continue;}
      B.Vector3.LerpToRef(s.start,s.end,ease,s.position);
      B.Vector3.LerpToRef(s.s0,s.s1,ease,s.scale);
      const first=Math.sin(Math.PI*Math.min(1,t/.77)),bounce=t>.77?Math.sin(Math.PI*(t-.77)/.23):0;
      s.position.y+=first*first*(r.kind==="stick"?.077:.105)+bounce*bounce*.022;
      const pop=1+.065*first*(1-t);
      s.scale.scaleInPlace(pop);
      B.Quaternion.SlerpToRef(s.q0,s.q1,ease,s.rotation);
      const wobble=Math.sin(t*Math.PI*5)*(1-t)*(1-t);
      B.Quaternion.RotationYawPitchRollToRef(wobble*.21,wobble*.08,-wobble*.10,s.wiggle);
      s.rotation.multiplyToRef(s.wiggle,s.turned);
      B.Matrix.ComposeToRef(s.scale,s.turned,s.position,s.matrix);
      r.present(s.matrix);
    }
    flush();
  });
  return {start,stop:id=>settling.delete(id)};
}
