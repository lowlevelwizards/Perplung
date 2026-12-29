import { enableBufferMetrics,drainBufferUploads } from "../performance-metrics.js";
import { enableSpatialMetrics,drainSpatialMetrics } from "../game/spatial.js";

// Opt-in only, bounded 60-second ring, no gameplay HUD. CPU phase times are
// not GPU times; RAF includes scheduling, throttling and rendering waits.
const capacity=7200,fields=["raf","simulation","presentation","environment","render","draws","triangles","queries","candidates","visited","uploads","itemSync","shaderRequests","newEffects","shaderMs"];
export function createPerformanceCapture(scene,initial){
  if(!new URLSearchParams(location.search).has("perf"))return null;
  enableBufferMetrics(true);enableSpatialMetrics(true);
  const instrument=new BABYLON.SceneInstrumentation(scene),engine=scene.getEngine(),originalCreate=engine.createEffect;
  const effects=new WeakSet();let shaderRequests=0,newEffects=0,shaderMs=0;
  // Record CPU-side shader requests, not GPU timing. Babylon may reuse
  // an already compiled Effect or finish a compile asynchronously.
  engine.createEffect=function(...args){
    const started=performance.now(),effect=originalCreate.apply(this,args);
    shaderMs+=performance.now()-started;shaderRequests++;
    if(effect&&!effects.has(effect)){effects.add(effect);newEffects++;}
    return effect;
  };
  scene.onDisposeObservable.addOnce(()=>{engine.createEffect=originalCreate;instrument.dispose();});
  const columns=Object.fromEntries(fields.map(k=>[k,new Float32Array(capacity)]));
  let count=0,cursor=0,last=0,start=0,lastRefresh=0,peakMeshes=0,peakVertices=0;
  const button=document.createElement("button");
  button.textContent="PERF";button.setAttribute("aria-label","Copy performance report");
  Object.assign(button.style,{position:"fixed",top:"max(8px, env(safe-area-inset-top))",left:"8px",right:"auto",width:"auto",minWidth:"0",maxWidth:"none",zIndex:9999,padding:"8px 12px",borderRadius:"12px",background:"#18252c",color:"white",border:"1px solid #8aa1a9",font:"600 12px system-ui",touchAction:"manipulation"});
  document.body.append(button);
  function summarize(){
    const n=Math.min(count,capacity),latest=(cursor+capacity-1)%capacity;
    let elapsed=0,spikes33=0,spikes67=0,frames=0;
    const spikes=[];
    for(let i=0;i<n;i++){const j=(latest-i+capacity)%capacity;elapsed+=columns.raf[j];if(elapsed>60000)break;frames++;
      if(columns.raf[j]>=33)spikes33++;if(columns.raf[j]>=67)spikes67++;
      if(columns.raf[j]>=33)spikes.push({j,age:(elapsed-columns.raf[j])/1000});
    }
    spikes.sort((a,b)=>columns.raf[b.j]-columns.raf[a.j]);
    const duration=Math.min(60,(last-start)/1000),stats=k=>{
      const a=[],c=columns[k];let elapsed=0;
      for(let i=0;i<n;i++){const j=(latest-i+capacity)%capacity;elapsed+=columns.raf[j];if(elapsed>60000)break;a.push(c[j]);}
      if(!a.length)return "—";
      const mean=a.reduce((s,v)=>s+v,0)/a.length;a.sort((x,y)=>x-y);
      return `avg ${mean.toFixed(1)} / p95 ${a[Math.floor((a.length-1)*.95)].toFixed(1)} / p99 ${a[Math.floor((a.length-1)*.99)].toFixed(1)} / max ${a.at(-1).toFixed(1)}`;
    };
    const rows=fields.map(k=>`${k}: ${stats(k)}`),terrain=initial.terrain?.metrics(),scenery=initial.scenery?.();
    const engine=scene.getEngine(),heap=performance.memory?.usedJSHeapSize;
    return [`PERPLUNG PERF · seed ${initial.seed} · ${duration.toFixed(1)}s · ${initial.layoutMs.toFixed(1)}ms generation / ${initial.setupMs.toFixed(1)}ms setup`,
      `Graphics: ${initial.quality?.name()??"—"} · ${engine.getRenderWidth()}×${engine.getRenderHeight()} render · ${scene.meshes.length}/${peakMeshes} current/peak meshes · ${scene.getTotalVertices()}/${peakVertices} current/peak vertices · ${scene.textures.length} textures${heap?` · JS heap ${(heap/1048576).toFixed(1)} MiB`:""}`,
      `Time: ${initial.lighting?.hour().toFixed(2)??"—"} · ${scene.lights.filter(l=>l.isEnabled()).length} active lights · ${scene.getLightByName("firelight")?.includedOnlyMeshes.length??0} local receivers`,
      `World: ${initial.solids} solids · ${initial.items} items · terrain tiles ${terrain?.visible??0} visible / ${terrain?.resident??0} detailed resident / ${terrain?.baseline??0} coarse baseline`,
      `Scenery regions: ${scenery?.visible??0} visible / ${scenery?.resident??0} resident · ${scenery?.batches??0} regional batches`,
      `Detail batches (near/mid/low/far): ${scenery?.detail?.byLevel?.join("/")??"—"} · ${scenery?.detail?.queued??0} queued · ${scenery?.detail?.resident??0}/${scenery?.detail?.total??0} resident · scans ${scenery?.detail?.scans??0} / ${scenery?.detail?.skippedScans??0} skipped`,
      `Streaming: ${scenery?.detail?.preparing??0} preparing / ${scenery?.detail?.warm??0} warm · ${scenery?.detail?.builds??0} builds / ${scenery?.detail?.readyChecks??0} readiness checks · ${scenery?.detail?.evictions??0} evictions / ${scenery?.detail?.revisits??0} warm revisits · ${scenery?.detail?.deferred??0} deferred`,
      `Source regions: ${scenery?.detail?.residentSources??0}/${scenery?.detail?.sourceRegions??0} resident · ${scenery?.detail?.sourceLoads??0} loads / ${scenery?.detail?.sourceEvictions??0} evictions · grass cache ${scenery?.grass?.resident??0} / ${Math.max(0,(scenery?.grass?.sources??1)-1)} outer chunks · ${scenery?.grass?.builds??0} generated`,
      `Frames: ${frames} · RAF >=33ms: ${spikes33} · >=67ms: ${spikes67}`,
      ...rows,...spikes.slice(0,5).map(({j,age})=>`-${age.toFixed(1)}s RAF ${columns.raf[j].toFixed(1)}ms | prior CPU ${["simulation","presentation","environment","render"].map(k=>columns[k][(j+capacity-1)%capacity].toFixed(1)).join("/")}ms`),
      "CPU phases: simulation / presentation / environment / render. Uploads = authored dynamic buffer updates. newEffects = first-observed effect objects, shaderMs = CPU request time. GPU time not inferred."].join("\n");
  }
  button.onclick=async()=>{
    const report=summarize();
    try{await navigator.clipboard.writeText(report);button.textContent="COPIED";}
    catch{
      const area=document.createElement("textarea");
      area.value=report;Object.assign(area.style,{position:"fixed",inset:"12% 5% auto",width:"90%",height:"58%",zIndex:10000});
      document.body.append(area);area.focus();area.select();area.onclick=()=>area.select();
      button.textContent="CLOSE";button.onclick=()=>{area.remove();button.textContent="PERF";button.onclick=copy;};
      return;
    }
  };
  const copy=button.onclick;
  return {frame(now,sim,present,environment,render,itemSync){
    if(!last){last=start=now;drainSpatialMetrics();drainBufferUploads();shaderRequests=newEffects=shaderMs=0;return;}
    const spatial=drainSpatialMetrics(),values=[now-last,sim,present,environment,render,instrument.drawCallsCounter.current,scene.getActiveIndices()/3,spatial.queries,spatial.candidates,spatial.visited,drainBufferUploads(),itemSync,shaderRequests,newEffects,shaderMs];
    shaderRequests=newEffects=shaderMs=0;
    last=now;
    for(let i=0;i<fields.length;i++)columns[fields[i]][cursor]=values[i];
    cursor=(cursor+1)%capacity;count++;
    if(now-lastRefresh>1000){peakMeshes=Math.max(peakMeshes,scene.meshes.length);peakVertices=Math.max(peakVertices,scene.getTotalVertices());if(button.textContent!=="CLOSE")button.textContent="PERF";lastRefresh=now;}
  },report:summarize};
}
