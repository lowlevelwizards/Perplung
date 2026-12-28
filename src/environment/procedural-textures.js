// Shared recovery for generated textures. Unlike URL-backed textures,
// there is no file for the browser to fetch again if its GPU copy is lost.
// The retained typed array is the original upload, not a second copy.
const registries=new WeakMap();

export function restoreGeneratedTextures(entries,engine){
  engine.resetTextureCache?.();
  let restored=0;
  for(const [texture,data] of entries){
    if(!texture.getInternalTexture?.())continue;
    try{texture.update(data);restored++;}
    catch(error){console.warn("Generated texture recovery:",texture.name,error);}
  }
  engine.resetTextureCache?.();
  return restored;
}
function probe(data,width,height,channels){
  // Pick a nontransparent, nonblack sample, even in a partly empty atlas.
  // Limit inspection to this one initialization probe, not a render loop.
  const stride=Math.max(1,Math.floor(width*height/192));
  for(let i=0;i<width*height;i+=stride){
    const p=i*channels;
    if((channels===2||data[p+3]>192)&&data[p]+data[p+1]+(channels===4?data[p+2]:0)>100)
      return {x:i%width,y:Math.floor(i/width)};
  }
  return null;
}
export async function generatedTextureHealthy(texture,data,width,height,channels=4){
  const sample=probe(data,width,height,channels);if(!sample)return true;
  try{
    const pixels=await texture.readPixels(0,0,null,false,false,sample.x,sample.y,1,1);
    if(!pixels)return false;
    return pixels[0]+pixels[1]+(channels===4?pixels[2]:0)>12;
  }catch{return false;}
}
export function createGeneratedTextureRegistry(scene,{document=globalThis.document,window=globalThis.window,schedule=globalThis.requestAnimationFrame?.bind(globalThis)??(cb=>queueMicrotask(cb))}={}){
  const engine=scene.getEngine(),entries=new Map(),probes=new Map();
  let disposed=false,lost=false,pending=false,backgrounded=false,queued=false,epoch=0;
  function requestRepair(){
    pending=true;if(disposed||queued||lost||document?.hidden)return;
    queued=true;
    // Wait for the foreground graphics context to be current. Context
    // restoration and visibility/focus may arrive together; repair once.
    schedule(()=>{
      queued=false;if(disposed||lost||document?.hidden||!pending)return;
      pending=false;epoch++;
      restoreGeneratedTextures(entries,engine);
    });
  }
  const onLost=()=>{lost=true;pending=true;epoch++;};
  const onRestored=()=>{lost=false;requestRepair();};
  const lostObserver=engine.onContextLostObservable?.add(onLost),restoredObserver=engine.onContextRestoredObservable?.add(onRestored);
  function visibility(){if(document.hidden){backgrounded=true;return;}if(backgrounded){backgrounded=false;requestRepair();}}
  function blur(){backgrounded=true;}
  function focus(){if(backgrounded&&!document?.hidden){backgrounded=false;requestRepair();}}
  function pageshow(e){if(e.persisted)requestRepair();}
  document?.addEventListener?.("visibilitychange",visibility);
  window?.addEventListener?.("blur",blur);
  window?.addEventListener?.("focus",focus);
  window?.addEventListener?.("pageshow",pageshow);
  // Cold starts normally need no second upload. On touch devices only,
  // check three representative raw textures after the first draw so a
  // silent initial upload failure is also repaired. No per-frame probes.
  const mobile=globalThis.matchMedia?.("(pointer: coarse)")?.matches??false;
  if(mobile)scene.onAfterRenderObservable?.addOnce(async()=>{
    const atEpoch=epoch,rows=[...probes.entries()].filter(([t])=>t.isReady());
    for(const [texture,{data,width,height,channels}] of rows){
      if(disposed||lost||document?.hidden||epoch!==atEpoch)return;
      if(!await generatedTextureHealthy(texture,data,width,height,channels)){requestRepair();break;}
    }
  });
  scene.onDisposeObservable?.addOnce(()=>{
    disposed=true;entries.clear();probes.clear();
    engine.onContextLostObservable?.remove(lostObserver);engine.onContextRestoredObservable?.remove(restoredObserver);
    document?.removeEventListener?.("visibilitychange",visibility);
    window?.removeEventListener?.("blur",blur);window?.removeEventListener?.("focus",focus);window?.removeEventListener?.("pageshow",pageshow);
  });
  function track(texture,data,width,height,channels,check=false){
    entries.set(texture,data);
    if(check)probes.set(texture,{data,width,height,channels});
    texture.onDisposeObservable?.addOnce(()=>{entries.delete(texture);probes.delete(texture);});
    return texture;
  }
  return {track,requestRepair,size:()=>entries.size};
}
function registration(scene){
  let registry=registries.get(scene);
  if(!registry){registry=createGeneratedTextureRegistry(scene);registries.set(scene,registry);}
  return registry;
}
export function generatedRGBA(data,width,height,scene,mips=true,invertY=false,sampling=BABYLON.Texture.TRILINEAR_SAMPLINGMODE,check=false){
  const texture=BABYLON.RawTexture.CreateRGBATexture(data,width,height,scene,mips,invertY,sampling);
  return registration(scene).track(texture,data,width,height,4,check);
}
export function generatedRG(data,width,height,scene,mips=true,invertY=false,sampling=BABYLON.Texture.BILINEAR_SAMPLINGMODE,check=false){
  const B=BABYLON,texture=new B.RawTexture(data,width,height,B.Constants.TEXTUREFORMAT_RG,scene,mips,invertY,sampling,B.Constants.TEXTURETYPE_UNSIGNED_BYTE);
  return registration(scene).track(texture,data,width,height,2,check);
}
