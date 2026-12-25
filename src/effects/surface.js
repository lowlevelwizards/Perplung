import { fireColor } from "./particles.js";

// Three lazy, bounded emitters shared by running foot contacts and heavy drops.
// Nothing allocates or emits while the character stands still.
export function createSurfaceEffects(scene,{fireParticles,registerAmbient},surfaceAt){
  const B=BABYLON;
  let active=false,dust=null,grass=null,water=null;
  function bladeTexture(){
    const w=16,h=28,pixels=new Uint8Array(w*h*4);
    for(let y=0;y<h;y++){
      const t=(y+.5)/h,center=5.0+t*t*4.0;
      // A broad, curved blade with a rounded shoulder and blunt tip.
      const round=Math.sqrt(Math.max(0,1-Math.pow((t-.5)/.5,6)));
      const half=(3.8-1.3*t)*round;
      for(let x=0;x<w;x++){
        const alpha=Math.max(0,Math.min(1,half-Math.abs(x+.5-center)+.45));
        pixels.set([255,255,255,Math.round(alpha*255)],(y*w+x)*4);
      }
    }
    const texture=B.RawTexture.CreateRGBATexture(pixels,w,h,scene,false,false,B.Texture.BILINEAR_SAMPLINGMODE);
    texture.name="kicked grass blade";texture.hasAlpha=true;
    texture.wrapU=texture.wrapV=B.Texture.CLAMP_ADDRESSMODE;
    return texture;
  }
  function make(kind){
    const dirt=kind==="dirt",wet=kind==="water",system=fireParticles(wet?"wading droplets":dirt?"dirt contact poofs":"kicked grass blades",wet?40:dirt?72:64,0,.06,0,
      wet?[.25,.47]:dirt?[.32,.58]:[.27,.51],[[-.25,.20,-.25],[.25,.5,.25]]);
    system.renderingGroupId=1;
    if(wet){
      system.addSizeGradient(0,.022,.052);system.addSizeGradient(.55,.025,.045);system.addSizeGradient(1,.012,.025);
      system.addColorGradient(0,fireColor("#D7FFF2",.90),fireColor("#7DDDD6",.88));
      system.addColorGradient(1,fireColor("#B0EFE7",0));system.gravity.set(0,-3.5,0);
    }else if(dirt){
      system.addSizeGradient(0,.065,.12);system.addSizeGradient(.45,.14,.23);system.addSizeGradient(1,.20,.29);
      system.addColorGradient(0,fireColor("#EBBF88",.76),fireColor("#F7D9AB",.70));
      system.addColorGradient(.45,fireColor("#EFC99A",.46));system.addColorGradient(1,fireColor("#F4D6AD",0));
      system.gravity.set(0,-.20,0);
    }else{
      system.particleTexture=bladeTexture();
      system.minScaleX=.57;system.maxScaleX=.81;system.minScaleY=1.05;system.maxScaleY=1.30;
      system.minInitialRotation=-.85;system.maxInitialRotation=.85;
      system.minAngularSpeed=-1.6;system.maxAngularSpeed=1.6;
      system.addSizeGradient(0,.16,.24);system.addSizeGradient(1,.12,.19);
      system.addColorGradient(0,fireColor("#58A965",.98),fireColor("#85C879",.94));
      system.addColorGradient(.68,fireColor("#69B36F",.88));system.addColorGradient(1,fireColor("#65A96E",0));
      system.gravity.set(0,-2.2,0);
    }
    registerAmbient?.(system);
    // Multiple players can plant their feet during one render. Each particle
    // consumes the queued contact that produced it, not the last emitter position.
    const queue=[];let current=null;
    const random=(min,max)=>min+Math.random()*(max-min);
    system.startPositionFunction=(_world,result)=>{
      current=queue[0];if(!current){result.setAll(0);return;}
      const q=current;
      if(q.heavy){const angle=random(0,Math.PI*2),r=random(.32,.46);result.set(q.x+Math.cos(angle)*r,q.y,q.z+Math.sin(angle)*r);}
      else result.set(q.x+random(-.055,.055),q.y+random(0,.015),q.z+random(-.055,.055));
      if(--q.remaining===0)queue.shift();
    };
    system.startDirectionFunction=(_world,result,particle)=>{
      const q=current;if(!q){result.setAll(0);return;}
      if(q.heavy){const x=particle.position.x-q.x,z=particle.position.z-q.z,length=Math.hypot(x,z)||1,speed=random(.22,.52);
        result.set(x/length*speed,random(.14,.46),z/length*speed);}
      else{const side=dirt?.24:.29;result.set(q.bx+random(-side,side),dirt?random(.17,.43):random(.50,.96),q.bz+random(-side,side));}
    };
    // Drop excess cosmetics at capacity rather than emitting them late.
    scene.onAfterRenderObservable.add(()=>{if(system.manualEmitCount<=0){queue.length=0;current=null;}});
    return {system,started:false,queue};
  }
  function burst(point,heading,count,heavy=false,supportId="ground"){
    if(!active)return;
    const surface=surfaceAt(point.x,point.z),kind=supportId==="ground"?surface.kind:"dirt";
    if(heavy&&kind!=="dirt")return;
    let emitter=kind==="water"?water:kind==="dirt"?dust:grass;
    if(!emitter){emitter=make(kind);if(kind==="water")water=emitter;else if(kind==="dirt")dust=emitter;else grass=emitter;}
    const s=emitter.system,dirt=kind==="dirt";
    count=Math.min(count,s.getCapacity()-Math.max(0,s.manualEmitCount));if(count<=0)return;
    emitter.queue.push({x:point.x,y:(supportId==="ground"?surface.waterY??surface.y:point.y)+.035,z:point.z,heavy,remaining:count,bx:heading?-heading.x*(dirt?.25:.56):0,bz:heading?-heading.z*(dirt?.25:.56):0});
    if(!emitter.started){s.start();emitter.started=true;}
    s.manualEmitCount=Math.max(0,s.manualEmitCount)+count;
  }
  return {
    setActive(on){
      if(active===on)return;active=on;
      if(!on)for(const e of [dust,grass,water])if(e){e.system.stop();e.system.reset();e.system.manualEmitCount=0;e.queue.length=0;e.started=false;}
    },
    footfall(point,heading,speed,supportId="ground"){
      if(!active)return;
      burst(point,heading,supportId==="ground"?(speed>2.1?6:4):3,false,supportId);
    },
    potImpact(x,z){burst(new B.Vector3(x,0,z),null,13,true);}
  };
}
