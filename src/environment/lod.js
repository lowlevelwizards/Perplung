// Shared art-aware LOD policy. Distance uses the actual batch bounds rather
// than a chunk center; screen size uses the current camera and viewport.
export const detailDistances=[12,30,72],detailPixels=[6,2.5,.9];
export function chooseDetail(distance,pixels,nearActor,current=0){
  if(nearActor)return 0;
  let level=0;
  for(let i=0;i<3;i++){
    const dropping=current<=i;
    if(distance>detailDistances[i]*(dropping?1.12:.88)&&pixels<detailPixels[i]*(dropping?.88:1.12))level=i+1;
    else break;
  }
  return level;
}
export function distanceToBounds(point,bounds,flat=false){
  const min=bounds.minimumWorld??bounds.minimum,max=bounds.maximumWorld??bounds.maximum;
  const dx=Math.max(min.x-point.x,0,point.x-max.x),dz=Math.max(min.z-point.z,0,point.z-max.z);
  const dy=flat?0:Math.max(min.y-point.y,0,point.y-max.y);
  return Math.hypot(dx,dy,dz);
}
export function sampleIndices(count,wanted){
  if(wanted>=count)return Array.from({length:count},(_,i)=>i);
  return Array.from({length:wanted},(_,i)=>Math.round(i*(count-1)/(wanted-1)));
}
export function ringIndices(count,wanted){
  return Array.from({length:Math.min(count,wanted)},(_,i)=>Math.floor(i*count/Math.min(count,wanted)));
}
export function densityKeep(x,z,level){
  if(!level)return true;if(level>=3)return false;
  const h=(Math.imul(Math.round(x*1000),0x45d9f3b)^Math.imul(Math.round(z*1000),0x27d4eb2d))>>>0;
  return (h%100)<(level===1?72:34);
}

export function createDetailManager(scene,camera){
  const B=BABYLON,entries=[],materials=new WeakSet();let enabled=false,elapsed=0,queue=[],fading=0;
  const duration=.18;
  function materialPlugin(material){
    if(!material||materials.has(material))return;materials.add(material);
    class DetailFade extends B.MaterialPluginBase{
      constructor(){super(material,"detail coverage",240,{},true,false);this.registerForExtraEvents=true;this._enable(true);}
      getClassName(){return "DetailFade";}
      getUniforms(){return {externalUniforms:["detailCoverage"]};}
      getCustomCode(stage){
        if(stage!=="fragment")return null;
        return {CUSTOM_FRAGMENT_DEFINITIONS:"uniform vec2 detailCoverage;",
          CUSTOM_FRAGMENT_MAIN_BEGIN:`
            if(detailCoverage.y!=0.0){
              vec2 d=mod(floor(gl_FragCoord.xy),4.0),a=mod(d,2.0),b=floor(d*.5);
              float threshold=(4.*(mod(a.x+a.y,2.)*2.+a.y)+mod(b.x+b.y,2.)*2.+b.y+.5)/16.;
              if(detailCoverage.y>0.0?threshold>=detailCoverage.x:threshold<detailCoverage.x)discard;
            }`};
      }
      hardBindForSubMesh(ubo,scene,engine,subMesh){
        const fade=subMesh.getRenderingMesh().metadata?.detailFade;
        subMesh.effect?.setFloat2("detailCoverage",fade?.[0]??1,fade?.[1]??0);
      }
    }
    new DetailFade();
  }
  const show=(mesh,value)=>{if(mesh)mesh.setEnabled(value);};
  const fade=(mesh,t,sign)=>{if(mesh){mesh.metadata??={};mesh.metadata.detailFade=[t,sign];}};
  function finish(entry){
    const old=entry.from;entry.from=null;entry.transition=false;fade(entry.mesh,1,0);
    if(old&&old!==entry.mesh){show(old,false);fade(old,1,0);}
    // Keep only the detailed mesh and the selected alternate. No pile-up
    // of obsolete variants across a long walk or repeated zoom.
    for(const [level,mesh] of entry.variants)if(level!==entry.level&&level!==0){
      entry.variants.delete(level);if(mesh&&mesh!==entry.full&&mesh!==entry.mesh)mesh.dispose(false,false);
    }
  }
  function switchTo(entry,level,instant=false){
    if(entry.level===level)return;
    if(entry.transition)finish(entry);
    let mesh=entry.variants.get(level);
    if(!entry.variants.has(level)){
      mesh=entry.build(level);
      if(mesh){materialPlugin(mesh.material);mesh.metadata??={};mesh.metadata.detailLevel=level;}
      entry.variants.set(level,mesh);
    }
    const old=entry.mesh;entry.level=level;entry.mesh=mesh;if(mesh)mesh.metadata.detailLevel=level;entry.from=old;entry.time=0;entry.transition=old!==mesh;
    if(instant||!enabled||old===mesh){finish(entry);show(mesh,enabled);return;}
    show(old,true);show(mesh,true);fade(old,0,-1);fade(mesh,0,1);
  }
  function register(full,build,{size=.10,protect=8,max=3}={}){
    full.metadata??={};full.metadata.detailLevel=0;materialPlugin(full.material);
    const bounds=full.getBoundingInfo().boundingBox;
    const entry={full,build,size,protect,max,bounds,mesh:full,level:0,target:0,variants:new Map([[0,full]]),transition:false,from:null,time:0};
    entries.push(entry);show(full,enabled);
    full.onDisposeObservable.addOnce(()=>{
      const at=entries.indexOf(entry);if(at>=0)entries.splice(at,1);
      queue=queue.filter(job=>job.e!==entry);
      for(const mesh of new Set(entry.variants.values()))if(mesh&&mesh!==full&&!mesh.isDisposed())mesh.dispose(false,false);
    });
    return entry;
  }
  function setEnabled(value){
    enabled=value;queue=[];elapsed=0;
    for(const e of entries){if(e.transition)finish(e);show(e.mesh,value);if(e.mesh!==e.full)show(e.full,false);}
  }
  function update(dt,actors){
    if(!enabled)return;
    const eye=camera.globalPosition,focal=scene.getEngine().getRenderHeight()/(2*Math.tan(camera.fov/2));
    elapsed-=dt;
    if(elapsed<=0){
      elapsed=.10;queue=[];
      const planes=B.Frustum.GetPlanes(scene.getTransformMatrix());
      for(const e of entries){
        const distance=distanceToBounds(eye,e.bounds),near=actors.some(p=>distanceToBounds(p,e.bounds,true)<=e.protect);
        const projected=e.size*focal/Math.max(.1,distance);
        e.target=Math.min(e.max,chooseDetail(distance,projected,near,e.level));
        if(e.target===e.level)continue;
        if(e.variants.has(e.target)){switchTo(e,e.target,near);continue;}
        if(e.full.getBoundingInfo().isInFrustum(planes))queue.push({e,distance});
      }
      queue.sort((a,b)=>a.distance-b.distance);
    }
    // Only one newly authored batch per frame. Near upgrades are already
    // resident and immediate; distant work never stalls gameplay authority.
    if(queue.length){const {e}=queue.shift();if(e.target!==e.level)switchTo(e,e.target);}
    fading=0;
    for(const e of entries)if(e.transition){
      e.time+=dt;const t=Math.min(1,e.time/duration);fade(e.from,t,-1);fade(e.mesh,t,1);
      if(t>=1)finish(e);else fading++;
    }
  }
  function metrics(){
    const byLevel=[0,0,0,0],active=scene.getActiveMeshes();
    for(const e of entries)if(e.mesh&&active.contains(e.mesh))byLevel[e.level]++;
    return {byLevel,fading,queued:queue.length};
  }
  return {register,setEnabled,update,metrics};
}


// Tiny interactive props keep exact meshes inside interaction range. Far
// batches become invisible only in presentation; all item IDs still exist.
export function smallBatchVisible(mesh,eye,actors,viewDistance=15,interactionDistance=8){
  const bounds=mesh.getBoundingInfo().boundingBox;
  if(actors.some(p=>distanceToBounds(p,bounds,true)<=interactionDistance))return true;
  return distanceToBounds(eye,bounds)<=viewDistance*(mesh.isEnabled()?1.14:.90);
}
