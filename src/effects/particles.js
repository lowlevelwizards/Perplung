import {generatedRGBA} from "../environment/procedural-textures.js";
export function fireColor(hex, alpha) {
  const color = BABYLON.Color3.FromHexString(hex);
  return new BABYLON.Color4(color.r, color.g, color.b, alpha);
}

export function createParticleFactory(scene, originY, lighting=null) {
  // Shared circular coverage textures: soft smoke/dust and a crisp,
  // antialiased disc for the denser flame and bright ember sparks.
  function disc(feather,name){
    const size=32,pixels=new Uint8Array(size*size*4);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const distance=Math.hypot(x+.5-size/2,y+.5-size/2)/(size/2);
      const alpha=Math.max(0,Math.min(1,(1-distance)/feather));
      pixels.set([255,255,255,Math.round(alpha*255)],(y*size+x)*4);
    }
    const texture=generatedRGBA(pixels,size,size,scene,false,false,BABYLON.Texture.BILINEAR_SAMPLINGMODE);
    texture.name=name;texture.hasAlpha=true;texture.wrapU=texture.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
    return texture;
  }
  const circle=disc(.18,"fire particle circle"),flameCircle=disc(.065,"crisp flame circle");

  function fireParticles(name, capacity, height, spread, rate, lifetime, direction, scale=1) {
    const system = new BABYLON.ParticleSystem(name, capacity, scene);
    system.particleTexture = circle;
    system.emitter = new BABYLON.Vector3(0, originY + height*scale, 0);
    system.minEmitBox = new BABYLON.Vector3(-spread*scale,-0.025*scale,-spread*scale);
    system.maxEmitBox = new BABYLON.Vector3(spread*scale,0.025*scale,spread*scale);
    system.direction1 = new BABYLON.Vector3(...direction[0]).scale(scale);
    system.direction2 = new BABYLON.Vector3(...direction[1]).scale(scale);
    system.minLifeTime = lifetime[0];
    system.maxLifeTime = lifetime[1];
    system.minEmitPower = 0.85;
    system.maxEmitPower = 1.1;
    system.updateSpeed = 1 / 60;
    system.emitRate = rate;
    system.blendMode = BABYLON.ParticleSystem.BLENDMODE_STANDARD;
    system.isBillboardBased = true;
    system.billboardMode = BABYLON.ParticleSystem.BILLBOARDMODE_ALL;
    return system;
  }

  // Preserve authored gradients and tint the non-emissive pools together.
  // Only touch these small palettes when the shared ambient changes.
  const ambient=new Map(),previous=[-1,-1,-1];
  function apply(rows,tint){
    for(const [color,r,g,b] of rows){color.r=r*tint.r;color.g=g*tint.g;color.b=b*tint.b;}
  }
  function registerAmbient(system){
    if(!lighting||ambient.has(system))return;
    const rows=[];
    for(const gradient of system.getColorGradients()??[])for(const color of [gradient.color1,gradient.color2])if(color)rows.push([color,color.r,color.g,color.b]);
    ambient.set(system,rows);apply(rows,lighting.effectTint);
  }
  function updateAmbient(){
    if(!lighting)return;const t=lighting.effectTint;
    if(Math.max(Math.abs(t.r-previous[0]),Math.abs(t.g-previous[1]),Math.abs(t.b-previous[2]))<.004)return;
    previous[0]=t.r;previous[1]=t.g;previous[2]=t.b;for(const rows of ambient.values())apply(rows,t);
  }
  return { circle, flameCircle, fireParticles,registerAmbient,updateAmbient };
}

// Shared lifecycle for finite, manually queued bursts. Each birth consumes
// its own accepted event. Idle pools stop and detach their render observer;
// the next burst reuses the original system, texture and authored gradients.
export function createParticleQueue(scene,system,position,direction){
  const queue=[];
  let head=0,current=null,observer=null,running=false;
  system.manualEmitCount=0;
  function discard(){
    queue.length=0;head=0;current=null;
  }
  function clear(){
    if(observer!==null){scene.onAfterRenderObservable.remove(observer);observer=null;}
    if(running){system.stop();system.reset();running=false;}
    system.manualEmitCount=0;discard();
  }
  function afterFrame(){
    if(system.manualEmitCount>0)return; // Shader/texture may still be loading.
    discard();
    if(system.getActiveCount()===0)clear();
  }
  system.startPositionFunction=(_world,result,particle,local)=>{
    const entry=queue[head];current=entry?.row??null;
    if(!current){result.setAll(0);return;}
    position(current,result,particle,local);
    if(--entry.count===0)head++;
  };
  system.startDirectionFunction=(_world,result,particle,local)=>{
    if(!current){result.setAll(0);return;}
    direction(current,result,particle,local);
  };
  return {
    system,clear,
    emit(row,wanted){
      const pending=Math.max(0,system.manualEmitCount),n=Math.min(wanted,system.getCapacity()-system.getActiveCount()-pending);
      if(n<=0)return 0;
      queue.push({row,count:n});
      if(!running){system.start();running=true;observer=scene.onAfterRenderObservable.add(afterFrame);}
      system.manualEmitCount=pending+n;
      return n;
    }
  };
}
