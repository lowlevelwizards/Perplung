import { fireColor } from "./particles.js";
import { clamp } from "../math.js";
import { waterAt } from "../environment/terrain.js";

// Detect water contact against the actual surface, not just the terrain below.
// Distances and vertical velocity are per actor and survive interpolation;
// teleports/reappearing players can never produce a bogus burst.
export function waterContact(previous,point,water,dt,out={}){
  const wet=!!water&&point.y<=water.y+.065;
  if(!previous)return Object.assign(out,{x:point.x,y:point.y,z:point.z,wet,travel:0,cooldown:0,impact:0});
  const dx=point.x-previous.x,dz=point.z-previous.z,dy=point.y-previous.y,d=Math.hypot(dx,dz),speed=d/Math.max(dt,.001);
  let travel=previous.travel,cooldown=Math.max(0,previous.cooldown-dt),impact=0,exit=false;
  if(d>1.2||Math.abs(dy)>.65){travel=0;cooldown=0;}
  else if(wet&&!previous.wet){impact=clamp(.75+Math.max(0,-dy/Math.max(dt,.001))*.24,.75,2.2);travel=0;}
  else if(!wet&&previous.wet&&dy>.008&&water){impact=.6;exit=true;travel=0;}
  else if(wet){
    travel+=d;
    if(travel>.145&&cooldown<=0&&speed>.12){impact=clamp(.28+speed*.32,.3,.95);travel=0;}
  }else travel=0;
  if(impact>0)cooldown=.12;
  return Object.assign(out,{x:point.x,y:point.y,z:point.z,wet,travel,cooldown,impact,impactX:exit?previous.x:point.x,impactZ:exit?previous.z:point.z,dx,dz});
}

// Three lazy, bounded emitters shared by running foot contacts and heavy drops.
// Nothing allocates or emits while the character stands still.
export function createSurfaceEffects(scene,{fireParticles,registerAmbient,flameCircle},surfaceAt){
  const B=BABYLON;
  let active=false,dust=null,grass=null,water=null,contacts=new WeakMap(),elapsed=0;
  const recent=[];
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
    const dirt=kind==="dirt",wet=kind==="water",system=fireParticles(wet?"wading droplets":dirt?"dirt contact poofs":"kicked grass blades",wet?96:dirt?72:64,0,.06,0,
      wet?[.25,.47]:dirt?[.32,.58]:[.27,.51],[[-.25,.20,-.25],[.25,.5,.25]]);
    system.renderingGroupId=1;
    if(wet){
      system.particleTexture=flameCircle??system.particleTexture;
      system.minScaleY=1.10;system.maxScaleY=1.65;
      system.minInitialRotation=-.5;system.maxInitialRotation=.5;
      system.addSizeGradient(0,.034,.075);system.addSizeGradient(.55,.036,.060);system.addSizeGradient(1,.012,.025);
      system.addColorGradient(0,fireColor("#F7FFFD",.98),fireColor("#A9F7EA",.91));
      system.addColorGradient(.64,fireColor("#BFF9F1",.92),fireColor("#D7FFFA",.95));
      system.addColorGradient(1,fireColor("#B0EFE7",0));system.gravity.set(0,-4.35,0);
      // At the real water plane, droplets stop rather than falling through
      // the transparent riverbed while still composited above the water.
      const old=system.updateFunction;
      system.updateFunction=function(particles){
        old.call(system,particles);
        for(const p of particles)if(p.direction.y<0&&p.position.y<(waterAt(p.position.x,p.position.z)?.y??-Infinity)){p.age=p.lifeTime;p.color.a=0;}
      };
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
      if(wet){
        const angle=random(0,Math.PI*2),r=random(.025,.075+q.strength*.035);
        result.set(q.x+Math.cos(angle)*r,q.y+random(0,.015),q.z+Math.sin(angle)*r);
      }else if(q.heavy){const angle=random(0,Math.PI*2),r=random(.32,.46);result.set(q.x+Math.cos(angle)*r,q.y,q.z+Math.sin(angle)*r);}
      else result.set(q.x+random(-.055,.055),q.y+random(0,.015),q.z+random(-.055,.055));
      if(--q.remaining===0)queue.shift();
    };
    system.startDirectionFunction=(_world,result,particle)=>{
      const q=current;if(!q){result.setAll(0);return;}
      if(wet){
        const x=particle.position.x-q.x,z=particle.position.z-q.z,length=Math.hypot(x,z)||1;
        const lift=Math.sqrt(q.strength),speed=random(.30,.80)*lift;
        result.set(x/length*speed+q.bx*.3,random(.53,1.38)*lift,z/length*speed+q.bz*.3);
      }else if(q.heavy){const x=particle.position.x-q.x,z=particle.position.z-q.z,length=Math.hypot(x,z)||1,speed=random(.22,.52);
        result.set(x/length*speed,random(.14,.46),z/length*speed);}
      else{const side=dirt?.24:.29;result.set(q.bx+random(-side,side),dirt?random(.17,.43):random(.50,.96),q.bz+random(-side,side));}
    };
    // Drop excess cosmetics at capacity rather than emitting them late.
    scene.onAfterRenderObservable.add(()=>{if(system.manualEmitCount<=0){queue.length=0;current=null;}});
    return {system,started:false,queue};
  }
  function burst(point,heading,count,heavy=false,supportId="ground",strength=1){
    if(!active)return;
    const surface=surfaceAt(point.x,point.z),kind=supportId==="ground"?surface.kind:"dirt";
    if(heavy&&kind!=="dirt")return;
    let emitter=kind==="water"?water:kind==="dirt"?dust:grass;
    if(!emitter){emitter=make(kind);if(kind==="water")water=emitter;else if(kind==="dirt")dust=emitter;else grass=emitter;}
    const s=emitter.system,dirt=kind==="dirt";
    count=Math.min(count,s.getCapacity()-s.getActiveCount()-Math.max(0,s.manualEmitCount));if(count<=0)return;
    emitter.queue.push({x:point.x,y:(supportId==="ground"?surface.waterY??surface.y:point.y)+.035,z:point.z,heavy,strength,remaining:count,bx:heading?-heading.x*(dirt?.25:.56):0,bz:heading?-heading.z*(dirt?.25:.56):0});
    if(!emitter.started){s.start();emitter.started=true;}
    s.manualEmitCount=Math.max(0,s.manualEmitCount)+count;
  }
  function waterImpact(x,z,strength=1,heading=null){
    if(!active||!waterAt(x,z))return false;
    strength=clamp(strength,.25,2.2);
    burst({x,z},heading,Math.round(3+strength*6),false,"ground",strength);return true;
  }
  function actorImpact(x,z,strength,heading){
    // Landing notification and interpolated visual contact can arrive in
    // the same frame. Only deduplicate actor (not item) impacts.
    if(recent.some(r=>elapsed-r.t<.09&&Math.hypot(x-r.x,z-r.z)<.24))return;
    if(waterImpact(x,z,strength,heading)){recent.push({x,z,t:elapsed});if(recent.length>12)recent.shift();}
  }
  function update(dt,actors){
    if(!active)return;
    elapsed+=dt;
    for(const a of actors){
      const previous=contacts.get(a),state=waterContact(previous,a,waterAt(a.x,a.z),dt,previous??{});
      if(!previous)contacts.set(a,state);
      if(!state.impact)continue;
      const mag=Math.hypot(state.dx,state.dz)||1;
      const heading={x:state.dx/mag,z:state.dz/mag};
      actorImpact(state.impactX,state.impactZ,state.impact,heading);
    }
  }
  return {
    update,waterImpact,
    setActive(on){
      if(active===on)return;active=on;
      if(!on){contacts=new WeakMap();recent.length=0;for(const e of [dust,grass,water])if(e){e.system.stop();e.system.reset();e.system.manualEmitCount=0;e.queue.length=0;e.started=false;}}
    },
    footfall(point,heading,speed,supportId="ground"){
      if(!active)return;
      if(supportId==="ground"&&waterAt(point.x,point.z)){
        actorImpact(point.x,point.z,clamp(speed*.62,.45,2.2),heading);return;
      }
      burst(point,heading,supportId==="ground"?(speed>2.1?6:4):3,false,supportId);
    },
    potImpact(x,z){burst(new B.Vector3(x,0,z),null,13,true);}
  };
}
