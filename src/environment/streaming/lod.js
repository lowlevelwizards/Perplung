import {around,createSpatialIndex} from "../../game/spatial.js";
import { sceneMeshBounds } from "./mesh-bounds.js";
import { qualityProfiles } from "./render-quality.js";
// Shared art-aware LOD policy. Distance uses the actual batch bounds rather
// than a chunk center; screen size uses the current camera and viewport.
export const detailDistances=[12,30,72],detailPixels=[6,2.5,.9];
export function chooseDetail(distance,pixels,nearActor,current=0,profile=qualityProfiles.balanced){
  if(nearActor)return 0;
  let level=0;
  for(let i=0;i<3;i++){
    const dropping=current<=i;
    if(distance>detailDistances[i]*profile.distance*(dropping?1.12:.88)&&pixels<detailPixels[i]*profile.pixels*(dropping?.88:1.12))level=i+1;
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

export function createDetailManager(scene,camera,start={x:0,z:0,y:0},quality=()=>qualityProfiles.balanced,presentation={}){
  const B=BABYLON,entries=[],sources=[],sourceIndex=createSpatialIndex(),residentSources=new Set(),materials=new WeakSet(),transitions=new Set();let enabled=false,elapsed=0,queue=[],waitingEviction=false;
  const pending=[];let clock=0,builds=0,readyChecks=0,evictions=0,revisits=0,deferred=0;
  let previousView=null,scans=0,skippedScans=0,sourceLoads=0,sourceEvictions=0,maxSourceSize=0,maxSourceProtect=0;
  const duration=.18,boundsIndex=sceneMeshBounds(scene);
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
  const show=(mesh,value)=>{if(mesh&&mesh.isEnabled()!==value){mesh.setEnabled(value);presentation.changed?.(mesh);}};
  const fade=(mesh,t,sign)=>{if(mesh){mesh.metadata??={};const value=mesh.metadata.detailFade??(mesh.metadata.detailFade=[1,0]);value[0]=t;value[1]=sign;}};
  const dispose=mesh=>{if(mesh&&!mesh.isDisposed())mesh.dispose(false,false);};
  function finish(entry){
    const old=entry.from;entry.from=null;entry.transition=false;transitions.delete(entry);fade(entry.mesh,1,0);
    if(old&&old!==entry.mesh){if(old===entry.fallback){show(old,false);fade(old,1,0);}else dispose(old);}
  }
  function cancel(entry){
    const work=entry.pending;if(!work)return;
    entry.pending=null;const i=pending.indexOf(work);if(i>=0)pending.splice(i,1);
    if(work.mesh!==entry.fallback)dispose(work.mesh);
  }
  function unload(entry){
    cancel(entry);evictions++;
    if(entry.from&&entry.from!==entry.mesh&&entry.from!==entry.fallback)dispose(entry.from);
    if(entry.mesh!==entry.fallback)dispose(entry.mesh);
    entry.mesh=entry.fallback??null;entry.from=null;entry.transition=false;transitions.delete(entry);entry.level=entry.fallback?3:-1;
    fade(entry.mesh,1,0);show(entry.mesh,enabled);
  }
  function build(entry,level){
    const mesh=level===3&&entry.fallback?entry.fallback:entry.build(level);
    if(mesh&&mesh!==entry.fallback){
      builds++;materialPlugin(mesh.material);mesh.metadata??={};mesh.metadata.detailLevel=level;
      entry.onBuild?.(mesh,level);boundsIndex.register(mesh);
    }
    return mesh;
  }
  function activate(entry,level,mesh,instant=false){
    if(entry.transition)finish(entry);
    const old=entry.mesh;
    entry.level=level;entry.mesh=mesh;entry.from=old;entry.time=0;entry.transition=old!==mesh&&!!(old||mesh);
    if(instant||!enabled||!entry.transition){finish(entry);show(mesh,enabled);return;}
    transitions.add(entry);show(old,true);show(mesh,true);fade(old,0,-1);fade(mesh,0,1);
  }
  function switchTo(entry,level,instant=false){
    if(entry.level===level)return;
    let mesh;
    if(entry.pending?.level===level){
      const work=entry.pending;entry.pending=null;pending.splice(pending.indexOf(work),1);mesh=work.mesh;
    }else{cancel(entry);mesh=build(entry,level);}
    activate(entry,level,mesh,instant);
  }
  function prepare(entry,level){
    const mesh=build(entry,level);
    // Empty/detail-fallback levels have no cold shader or geometry.
    if(!presentation.ready||!mesh||mesh===entry.fallback){activate(entry,level,mesh);return;}
    show(mesh,false);
    const work={entry,level,mesh,started:clock};entry.pending=work;pending.push(work);
  }
  function registerDescriptor(bounds,build,{size=.10,protect=8,max=3,onBuild=null,initial=null,key=null,fallback=null,deferInitial=false}={}){
    const info=bounds instanceof B.BoundingInfo?bounds:new B.BoundingInfo(new B.Vector3(...bounds.min),new B.Vector3(...bounds.max));
    const entry={build,size,protect,max,info,bounds:info.boundingBox,onBuild,key,fallback,mesh:initial??fallback,level:initial?0:fallback?3:-1,target:0,transition:false,from:null,time:0,idle:0};
    entries.push(entry);previousView=null;
    if(fallback){fallback.metadata??={};fallback.metadata.detailLevel=3;materialPlugin(fallback.material);boundsIndex.register(fallback);show(fallback,enabled);}
    if(initial){initial.metadata??={};initial.metadata.detailLevel=0;materialPlugin(initial.material);onBuild?.(initial,0);boundsIndex.register(initial);show(initial,enabled);}
    const distance=distanceToBounds(start,entry.bounds,true);
    if(!deferInitial&&distance<=protect+3&&entry.level!==0)switchTo(entry,0,true);
    else if(distance>24&&initial)unload(entry);
    return entry;
  }
  // Region recipes share the normal visibility scan and build budget.
  // A recipe yields between logical chunks; only its resident children
  // retain row arrays. Unloading removes both descriptors and meshes.
  function advanceSource(source){
    if(!source.children){
      source.children=[];residentSources.add(source);sourceLoads++;
      source.work=source.expand((bounds,make,options)=>source.children.push(registerDescriptor(bounds,make,{...options,deferInitial:true})));
    }
    const step=source.work?.next();
    if(!step||step.done)source.work=null;
    previousView=null;elapsed=0;
  }
  function releaseSource(source){
    source.work?.return?.();source.work=null;
    for(const e of source.children??[]){unload(e);const i=entries.indexOf(e);if(i>=0)entries.splice(i,1);}
    source.children=null;residentSources.delete(source);source.idle=0;sourceEvictions++;
  }
  function registerSource(bounds,expand,{size=.06,protect=10,key=null}={}){
    const info=new B.BoundingInfo(new B.Vector3(...bounds.min),new B.Vector3(...bounds.max)),source={info,bounds:info.boundingBox,size,protect,key,expand,children:null,work:null,idle:0};
    sources.push(source);sourceIndex.set(source,source,{minX:bounds.min[0],minZ:bounds.min[2],maxX:bounds.max[0],maxZ:bounds.max[2]});
    maxSourceSize=Math.max(maxSourceSize,size);maxSourceProtect=Math.max(maxSourceProtect,protect+3);previousView=null;
    return source;
  }
  function setEnabled(value){
    enabled=value;queue=[];elapsed=0;previousView=null;waitingEviction=false;
    for(const e of entries){cancel(e);if(e.transition)finish(e);show(e.mesh,value);if(e.fallback&&e.fallback!==e.mesh)show(e.fallback,false);}
  }
  function update(dt,actors){
    if(!enabled)return;
    clock+=dt;
    const eye=camera.globalPosition,profile=quality();
    elapsed-=dt;
    if(elapsed<=0){
      const span=profile.scanSeconds;elapsed=span;
      const engine=scene.getEngine(),canvas=engine.getRenderingCanvas();
      // CSS pixels, not internal render pixels. The gameplay camera uses
      // horizontal FOV; studio uses vertical. Read layout only on a scan.
      const spanPixels=camera.fovMode===B.Camera.FOVMODE_HORIZONTAL_FIXED?canvas.clientWidth:canvas.clientHeight;
      const focal=(spanPixels||engine.getRenderHeight()*engine.getHardwareScalingLevel())/(2*Math.tan(camera.fov/2));
      const matrix=scene.getTransformMatrix();
      // Only nearby remote actors need visual detail. Their authority and
      // full collision surfaces remain independent of this camera.
      const relevant=actors.filter((p,i)=>i===0||Math.hypot(p.x-eye.x,p.z-eye.z)<28);
      // Once all resident/queued work settles, the same camera, actors,
      // projection and quality yield exactly the same desired detail.
      const inputs=[...matrix.m,eye.x,eye.y,eye.z,focal,...relevant.flatMap(p=>[p.x,p.z])];
      const same=previousView?.profile===profile&&inputs.length===previousView.inputs.length&&inputs.every((v,i)=>v===previousView.inputs[i]);
      if(same&&!queue.length&&!pending.length&&!waitingEviction&&!transitions.size)skippedScans++;
      else{
        previousView={profile,inputs};scans++;waitingEviction=false;queue=[];
        const planes=B.Frustum.GetPlanes(matrix),retained=[];
        // A larger map does not make every camera scan visit every cold
        // recipe. Beyond both final LOD thresholds no grass is requested.
        const sourceRange=Math.max(12,detailDistances[2]*profile.distance*1.12,maxSourceSize*focal/(detailPixels[2]*profile.pixels*.88));
        const candidates=new Set([...residentSources,...sourceIndex.query(around(eye.x,eye.z,sourceRange))]);
        for(const p of relevant)for(const source of sourceIndex.query(around(p.x,p.z,maxSourceProtect)))candidates.add(source);
        for(const source of candidates){
          let actorDistance=Infinity;
          for(const p of relevant)actorDistance=Math.min(actorDistance,distanceToBounds(p,source.bounds,true));
          const prewarm=actorDistance<=source.protect+3,distance=prewarm?0:distanceToBounds(eye,source.bounds),
            projected=source.size*focal/Math.max(.1,distance);
          const wanted=prewarm||((distance<12||source.info.isInFrustum(planes))&&chooseDetail(distance,projected,false,source.children?2:0,profile)<3);
          if(wanted){
            source.idle=0;
            if(!source.children||source.work)queue.push({source,distance:prewarm?actorDistance-105:distance});
          }else if(source.children){
            source.idle+=span;
            if(source.idle<4||source.children.some(e=>e.mesh&&presentation.keepShadow?.(e.mesh)))waitingEviction=true;
            else releaseSource(source);
          }
        }
        for(const e of entries){
          let actorDistance=Infinity;
          for(const p of relevant)actorDistance=Math.min(actorDistance,distanceToBounds(p,e.bounds,true));
          const near=actorDistance<=e.protect,prewarm=actorDistance<=e.protect+3;
          // Protected detail needs no projection or frustum test.
          const distance=prewarm?0:distanceToBounds(eye,e.bounds);
          const wanted=prewarm||distance<12||e.info.isInFrustum(planes);
          if(!wanted){
            cancel(e);
            // Off-camera casters still contribute to a visible shadow.
            // Do not let camera orbit remove nearby canopy silhouette.
            if(e.mesh&&presentation.keepShadow?.(e.mesh)){e.idle=0;continue;}
            e.idle+=span;
            if(e.level>=0&&e.mesh!==e.fallback){
              if(e.idle<=1.1)waitingEviction=true;
              else if(e.mesh&&distance<42&&actorDistance<32&&e.idle<4)retained.push({e,distance});
              else unload(e);
            }
            continue;
          }
          if(e.idle>1.1&&e.mesh&&e.mesh!==e.fallback)revisits++;
          e.idle=0;
          const projected=e.size*focal/Math.max(.1,distance);
          e.target=prewarm?0:Math.min(e.max,chooseDetail(distance,projected,near,Math.max(0,e.level),profile));
          if(e.pending&&e.pending.level!==e.target)cancel(e);
          if(e.target===e.level)continue;
          // A sudden teleport or a remote join inside interaction range
          // must never leave collision or an interactable visually absent.
          if(near&&actorDistance<=5){switchTo(e,0,true);continue;}
          if(!e.pending){
            if((e.retryAt??0)>clock)waitingEviction=true;
            else queue.push({e,distance:prewarm?actorDistance-100:distance});
          }
        }
        // Keep only a small, nearest set for quick camera reversals.
        // The warm set remains frustum culled, never a second active LOD.
        retained.sort((a,b)=>a.distance-b.distance);
        for(let i=0;i<retained.length;i++){
          if(i<profile.warmCount)waitingEviction=true;else unload(retained[i].e);
        }
        queue.sort((a,b)=>a.distance-b.distance);
      }
    }
    // Bounded visible-region generation, prioritized ahead of the player.
    // Cold geometry is rebuilt directly at its desired detail, never
    // through a full-resolution intermediate.
    const started=performance.now();let worked=0;
    // Compile the actual staged mesh using the actual render passes,
    // while its old LOD remains enabled. Count readiness in the same
    // time budget as construction; never launch a burst of cold shaders.
    if(pending.length){
      const work=pending.shift();readyChecks++;worked++;
      if(presentation.ready(work.mesh)){
        work.entry.pending=null;activate(work.entry,work.level,work.mesh);
      }else if(clock-work.started>2){
        // A failed/lost texture must not monopolize both staging slots.
        // Preserve the current LOD, yield to other batches, then retry.
        cancel(work.entry);work.entry.retryAt=clock+.6;waitingEviction=true;deferred++;
      }else pending.push(work);
    }
    while(queue.length&&pending.length<2&&worked<profile.buildCount&&
      (worked===0||performance.now()-started<profile.buildMs)){
      const {e,source}=queue.shift();
      if(source){advanceSource(source);worked++;continue;}
      if(e.target!==e.level&&!e.pending&&(e.retryAt??0)<=clock){prepare(e,e.target);worked++;}
    }
    // Steady frames need only active fades, never every registered region.
    for(const e of transitions){
      e.time+=dt;const t=Math.min(1,e.time/duration);fade(e.from,t,-1);fade(e.mesh,t,1);
      if(t>=1)finish(e);
    }
  }
  function metrics(){
    const byLevel=[0,0,0,0],active=scene.getActiveMeshes();
    let resident=0,warm=0;const regions=new Set();
    for(const e of entries)if(e.mesh){
      resident++;if(e.idle>1.1&&e.mesh!==e.fallback)warm++;if(e.key!=null)regions.add(e.key);
      if(active.contains(e.mesh))byLevel[e.level]++;
    }
    return {byLevel,scans,skippedScans,fading:transitions.size,queued:queue.length,preparing:pending.length,builds,readyChecks,evictions,revisits,deferred,warm,resident,total:entries.length,regions:[...regions],sourceRegions:sources.length,residentSources:residentSources.size,sourceLoads,sourceEvictions};
  }
  return {registerDescriptor,registerSource,setEnabled,update,metrics};

}


export function descriptorBounds(rows,extent){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const row of rows){const {x,y,z,rx,ry,rz}=extent(row);min[0]=Math.min(min[0],x-rx);max[0]=Math.max(max[0],x+rx);min[1]=Math.min(min[1],y-ry);max[1]=Math.max(max[1],y+ry);min[2]=Math.min(min[2],z-rz);max[2]=Math.max(max[2],z+rz);}
  return {min,max};
}
