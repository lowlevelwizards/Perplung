import { flingSample } from "../game/actions.js";
// A short visual impulse on confirmed item placements; only active motions
// update, using the scatter batch's common upload boundary.
export function createItemSettling(scene,flush){
  const settling=new Map(),floating=new Map(),baskets=new Map(),B=BABYLON;
  function start(record,from,mode=null,elapsed=0,duration=null){
    const start=new B.Vector3(),end=new B.Vector3(),s0=new B.Vector3(),s1=new B.Vector3(),q0=new B.Quaternion(),q1=new B.Quaternion();
    from.decompose(s0,q0,start);record.matrix.decompose(s1,q1,end);record.present(from);
    settling.set(record.id,{record,start,end,s0,s1,q0,q1,time:elapsed,
      mode,delay:mode==="basket"?.10:0,duration:duration??(mode==="basket"?.64:.49+Math.min(.13,B.Vector3.Distance(start,end)*.21)),
      position:new B.Vector3(),scale:new B.Vector3(),rotation:new B.Quaternion(),wiggle:new B.Quaternion(),turned:new B.Quaternion(),matrix:new B.Matrix()});
  }
  function basket(record,open,makeView){
    const family=record.id.replace(/:open$/,""),old=baskets.get(family),from=old?.amount??(open?0:1);
    if(old)old.view.dispose();
    const view=makeView(record.matrix),hidden=record.matrix.clone();
    // Temporarily conceal the static instance, keeping the same item and
    // contact. A transient bowl and hinged lid exist only during the motion.
    const translation=hidden.getTranslation();hidden.copyFrom(B.Matrix.Scaling(.00001,.00001,.00001));hidden.setTranslation(translation);
    record.present(hidden);view.pose(from,!!record.pool?.mesh?.isEnabled());
    baskets.set(family,{record,from,to:open?1:0,amount:from,view,time:0,duration:open?.38:.31});
  }
  function float(record,from,beach=false){
    settling.delete(record.id);
    let f=floating.get(record.id);
    if(!f){
      const position=new B.Vector3(),scale=new B.Vector3(),base=new B.Quaternion();
      (from??record.matrix).decompose(scale,base,position);
      const phase=(record.x*.93+record.z*.76)%7;
      f={record,position,scale,base,phase,target:new B.Vector3(),targetScale:new B.Vector3(),targetQ:new B.Quaternion(),
        display:new B.Vector3(),wiggle:new B.Quaternion(),turned:new B.Quaternion(),matrix:new B.Matrix(),age:0,beach:0};
      floating.set(record.id,f);
    }
    record.matrix.decompose(f.targetScale,f.targetQ,f.target);
    f.beach=beach?Math.max(f.beach,.001):0;
    // apply() replaces display matrices at authoritative relocation. Keep
    // the already shown transform until the next presentation sample.
    if(from)record.present(from);
  }
  // A short presentation-only impulse. Existing thin instances share their
  // original batches; only a moving lid needs a transient mesh pair.
  scene.onBeforeRenderObservable.add(()=>{
    if(!settling.size&&!floating.size&&!baskets.size)return;
    const dt=Math.min(.06,scene.getEngine().getDeltaTime()/1000);
    for(const [id,a] of baskets){
      if(!a.record.active){a.view.dispose();baskets.delete(id);continue;}
      a.time+=dt;const t=Math.min(1,a.time/a.duration),ease=1-(1-t)**3;
      a.amount=a.from+(a.to-a.from)*ease+Math.sin(Math.PI*t*2)*(1-t)*.09*(a.to-a.from);
      if(t>=1){a.record.present(a.record.matrix,false);a.view.dispose();baskets.delete(id);}
      else a.view.pose(a.amount,!!a.record.pool?.mesh?.isEnabled());
    }
    for(const [id,s] of settling){
      const r=s.record;
      if(!r.active){settling.delete(id);continue;}
      s.time+=dt;const t=Math.max(0,Math.min(1,(s.time-s.delay)/s.duration)),fling=s.mode?flingSample(t,r.kind,s.mode):null,craft=r.id.startsWith("craft:")&&s.start.y-s.end.y>.10,ease=craft?Math.min(1,(t/.59)**2):t*t*(3-2*t);
      if(t>=1){r.present(r.matrix,false);settling.delete(id);continue;}
      if(s.mode==="feather"){
        // Follow the reserved endpoint with a lazy rocking/tumbling fall,
        // easing out both sideways drift and pitch at contact.
        const fade=Math.sin(t*Math.PI),osc=2*Math.PI*t*(2+s.duration*.65);
        B.Vector3.LerpToRef(s.start,s.end,t,s.position);
        s.position.x+=Math.sin(osc)*.13*fade;s.position.z+=Math.cos(osc)*.095*fade;
        s.position.y+=.08*fade*(1+.5*Math.cos(osc));
        B.Quaternion.RotationYawPitchRollToRef(.55*Math.sin(osc*.53)*fade,.76*Math.sin(osc)*fade,1.0*Math.sin(osc*.64)*fade,s.wiggle);
        s.q1.multiplyToRef(s.wiggle,s.turned);
        B.Matrix.ComposeToRef(s.s1,s.turned,s.position,s.matrix);r.present(s.matrix);continue;
      }
      B.Vector3.LerpToRef(s.start,s.end,fling?.travel??ease,s.position);
      B.Vector3.LerpToRef(s.s0,s.s1,ease,s.scale);
      const first=Math.sin(Math.PI*Math.min(1,t/.77)),bounce=t>.77?Math.sin(Math.PI*(t-.77)/.23):0;
      s.position.y+=fling?fling.lift:craft?(t>.59?Math.sin(Math.PI*(t-.59)/.41)*.083:0):first*first*(r.kind==="stick"?.077:.105)+bounce*bounce*.022;
      const pop=fling?.pop??1+.065*first*(1-t);
      s.scale.scaleInPlace(pop);
      B.Quaternion.SlerpToRef(s.q0,s.q1,ease,s.rotation);
      const wobble=s.mode==="fish"?Math.sin(t*Math.PI*5)*.9*(1-t)**2:fling?fling.tumble*2:Math.sin(t*Math.PI*5)*(1-t)*(1-t);
      B.Quaternion.RotationYawPitchRollToRef(wobble*.21,wobble*.08,-wobble*.10,s.wiggle);
      s.rotation.multiplyToRef(s.wiggle,s.turned);
      B.Matrix.ComposeToRef(s.scale,s.turned,s.position,s.matrix);
      r.present(s.matrix);
    }
    for(const [id,f] of floating){
      const r=f.record;
      if(!r.active){floating.delete(id);continue;}
      f.age+=dt;
      if(f.beach)f.beach+=dt;
      const amount=1-Math.exp(-dt/(f.beach?.085:.064)),bob=f.beach?Math.max(0,1-f.beach/.34):1;
      B.Vector3.LerpToRef(f.position,f.target,amount,f.position);
      B.Quaternion.SlerpToRef(f.base,f.targetQ,amount,f.base);
      f.display.copyFrom(f.position);
      const t=f.age*3.8+f.phase;
      f.display.y+=bob*(.016*Math.sin(t)+.007*Math.sin(t*1.61+.8));
      B.Quaternion.RotationYawPitchRollToRef(.035*Math.sin(t*.81)*bob,.065*Math.sin(t*.73+.5)*bob,.085*Math.sin(t)*bob,f.wiggle);
      f.base.multiplyToRef(f.wiggle,f.turned);
      B.Matrix.ComposeToRef(f.targetScale,f.turned,f.display,f.matrix);
      if(f.beach>.45){r.present(r.matrix,false);floating.delete(id);}
      else if(r.pool?.mesh?.isEnabled())r.present(f.matrix);
      // Preserve the current display for regions that unload mid-drift.
      else r.displayMatrix=f.matrix;
    }
    flush();
  });
  return {start,float,basket,stop:id=>{settling.delete(id);floating.delete(id);}};
}
