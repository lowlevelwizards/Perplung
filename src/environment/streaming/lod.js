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

export function createDetailManager(scene,camera,start={x:0,z:0,y:0},quality=()=>qualityProfiles.balanced){
  const B=BABYLON,entries=[],materials=new WeakSet(),transitions=new Set();let enabled=false,elapsed=0,queue=[],waitingEviction=false;
  let previousView=null,scans=0,skippedScans=0;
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
  const show=(mesh,value)=>{if(mesh)mesh.setEnabled(value);};
  const fade=(mesh,t,sign)=>{if(mesh){mesh.metadata??={};const value=mesh.metadata.detailFade??(mesh.metadata.detailFade=[1,0]);value[0]=t;value[1]=sign;}};
  const dispose=mesh=>{if(mesh&&!mesh.isDisposed())mesh.dispose(false,false);};
  function finish(entry){
    const old=entry.from;entry.from=null;entry.transition=false;transitions.delete(entry);fade(entry.mesh,1,0);
    if(old&&old!==entry.mesh){if(old===entry.fallback){show(old,false);fade(old,1,0);}else dispose(old);}
  }
  function unload(entry){
    if(entry.from&&entry.from!==entry.mesh&&entry.from!==entry.fallback)dispose(entry.from);
    if(entry.mesh!==entry.fallback)dispose(entry.mesh);
    entry.mesh=entry.fallback??null;entry.from=null;entry.transition=false;transitions.delete(entry);entry.level=entry.fallback?3:-1;
    fade(entry.mesh,1,0);show(entry.mesh,enabled);
  }
  function switchTo(entry,level,instant=false){
    if(entry.level===level)return;
    if(entry.transition)finish(entry);
    const old=entry.mesh,mesh=level===3&&entry.fallback?entry.fallback:entry.build(level);
    if(mesh){materialPlugin(mesh.material);mesh.metadata??={};mesh.metadata.detailLevel=level;entry.onBuild?.(mesh,level);boundsIndex.register(mesh);}
    entry.level=level;entry.mesh=mesh;entry.from=old;entry.time=0;entry.transition=old!==mesh&&!!(old||mesh);
    if(instant||!enabled||!entry.transition){finish(entry);show(mesh,enabled);return;}
    transitions.add(entry);show(old,true);show(mesh,true);fade(old,0,-1);fade(mesh,0,1);
  }
  function registerDescriptor(bounds,build,{size=.10,protect=8,max=3,onBuild=null,initial=null,key=null,fallback=null}={}){
    const info=bounds instanceof B.BoundingInfo?bounds:new B.BoundingInfo(new B.Vector3(...bounds.min),new B.Vector3(...bounds.max));
    const entry={build,size,protect,max,info,bounds:info.boundingBox,onBuild,key,fallback,mesh:initial??fallback,level:initial?0:fallback?3:-1,target:0,transition:false,from:null,time:0,idle:0};
    entries.push(entry);previousView=null;
    if(fallback){fallback.metadata??={};fallback.metadata.detailLevel=3;materialPlugin(fallback.material);boundsIndex.register(fallback);show(fallback,enabled);}
    if(initial){initial.metadata??={};initial.metadata.detailLevel=0;materialPlugin(initial.material);onBuild?.(initial,0);boundsIndex.register(initial);show(initial,enabled);}
    const distance=distanceToBounds(start,entry.bounds,true);
    if(distance<=protect+3&&entry.level!==0)switchTo(entry,0,true);
    else if(distance>24&&initial)unload(entry);
    return entry;
  }
  function setEnabled(value){
    enabled=value;queue=[];elapsed=0;previousView=null;waitingEviction=false;
    for(const e of entries){if(e.transition)finish(e);show(e.mesh,value);if(e.fallback&&e.fallback!==e.mesh)show(e.fallback,false);}
  }
  function update(dt,actors){
    if(!enabled)return;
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
      if(same&&!queue.length&&!waitingEviction&&!transitions.size)skippedScans++;
      else{
        previousView={profile,inputs};scans++;waitingEviction=false;queue=[];
        const planes=B.Frustum.GetPlanes(matrix);
        for(const e of entries){
          let actorDistance=Infinity;
          for(const p of relevant)actorDistance=Math.min(actorDistance,distanceToBounds(p,e.bounds,true));
          const near=actorDistance<=e.protect,prewarm=actorDistance<=e.protect+3;
          // Protected detail needs no projection or frustum test.
          const distance=prewarm?0:distanceToBounds(eye,e.bounds);
          const wanted=prewarm||distance<12||e.info.isInFrustum(planes);
          if(!wanted){
            e.idle+=span;if(e.level>=0&&e.mesh!==e.fallback){if(e.idle>1.1)unload(e);else waitingEviction=true;}continue;
          }
          e.idle=0;
          const projected=e.size*focal/Math.max(.1,distance);
          e.target=prewarm?0:Math.min(e.max,chooseDetail(distance,projected,near,Math.max(0,e.level),profile));
          if(e.target===e.level)continue;
          // A sudden teleport or a remote join inside interaction range
          // must never leave collision or an interactable visually absent.
          if(near&&actorDistance<=5){switchTo(e,0,true);continue;}
          queue.push({e,distance:prewarm?actorDistance-100:distance});
        }
        queue.sort((a,b)=>a.distance-b.distance);
      }
    }
    // Bounded visible-region generation, prioritized ahead of the player.
    // Cold geometry is rebuilt directly at its desired detail, never
    // through a full-resolution intermediate.
    const started=performance.now();let built=0;
    while(queue.length&&built<profile.buildCount&&(built===0||performance.now()-started<profile.buildMs)){
      const {e}=queue.shift();if(e.target!==e.level){switchTo(e,e.target);built++;}
    }
    // Steady frames need only active fades, never every registered region.
    for(const e of transitions){
      e.time+=dt;const t=Math.min(1,e.time/duration);fade(e.from,t,-1);fade(e.mesh,t,1);
      if(t>=1)finish(e);
    }
  }
  function metrics(){
    const byLevel=[0,0,0,0],active=scene.getActiveMeshes();
    let resident=0;const regions=new Set();
    for(const e of entries)if(e.mesh){
      resident++;if(e.key!=null)regions.add(e.key);
      if(active.contains(e.mesh))byLevel[e.level]++;
    }
    return {byLevel,scans,skippedScans,fading:transitions.size,queued:queue.length,resident,total:entries.length,regions:[...regions]};
  }
  return {registerDescriptor,setEnabled,update,metrics};

}


export function descriptorBounds(rows,extent){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const row of rows){const {x,y,z,rx,ry,rz}=extent(row);min[0]=Math.min(min[0],x-rx);max[0]=Math.max(max[0],x+rx);min[1]=Math.min(min[1],y-ry);max[1]=Math.max(max[1],y+ry);min[2]=Math.min(min[2],z-rz);max[2]=Math.max(max[2],z+rz);}
  return {min,max};
}
