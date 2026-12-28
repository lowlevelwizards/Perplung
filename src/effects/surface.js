import {generatedRGBA} from "../environment/procedural-textures.js";
import { fireColor,createParticleQueue } from "./particles.js";
import { clamp } from "../math.js";
import { waterAt,terrainHeight,terrainSlope } from "../environment/terrain.js";
import { throwArc } from "../game/actions.js";

// One bounded authored response: visible size, number, arc height and
// lifetime all follow the contact strength, including unusually large falls.
export function splashProfile(strength){
  const force=clamp(strength,.15,4.8),root=Math.sqrt(force);
  return {count:Math.round(2+force*5.6),radius:.045+.045*root,
    lift:.26+.78*root,spread:.34+.65*root,
    size:clamp(.47+.43*root+.09*force,.65,1.85),life:.58+.46*root};
}
export function actorSplashStrength(verticalSpeed,drop=0){
  return clamp(.55+Math.max(0,verticalSpeed)*.36+.45*Math.sqrt(Math.max(0,drop)),.55,4.8);
}
// Match the accepted throw's authored hand elevation and arc; the visual
// impact derives from the actual landing rather than a fixed per-item kick.
const splashWeight={pot:2.1,stone:1.18,stick:.72,mushroom:.58,berry:.38};
const splashScale={pot:.73,stone:.38,stick:.49,mushroom:.32,berry:.27};
export function itemSplashStrength(item,style,originY,waterY){
  const ref=splashScale[item.kind]??.35;
  const volume=(item.scale??[ref,ref,ref]).reduce((a,b)=>a*b,1);
  const size=clamp((volume/ref**3)**.38,.55,1.75);
  const hand=style==="place"?.40:style==="underhand"?.76:1.02;
  const height=Math.max(.04,originY+hand-waterY)+(throwArc[style]??.30)*1.65;
  return clamp((splashWeight[item.kind]??.6)*size*(.62+.50*Math.sqrt(height/.6)),.15,4.8);
}

// Detect water contact against the actual surface, not just the terrain below.
// Distances and vertical velocity are per actor and survive interpolation;
// teleports/reappearing players never produce a bogus burst.
export function waterContact(previous,point,water,dt,out={}){
  const wet=!!water&&point.y<=water.y+.065;
  if(!previous)return Object.assign(out,{x:point.x,y:point.y,z:point.z,wet,travel:0,cooldown:0,impact:0,fallStart:point.y,falling:false});
  const dx=point.x-previous.x,dz=point.z-previous.z,dy=point.y-previous.y,d=Math.hypot(dx,dz),speed=d/Math.max(dt,.001);
  const downward=-dy/Math.max(dt,.001),falling=!wet&&downward>.9;
  let fallStart=falling?(previous.falling?previous.fallStart:previous.y):point.y;
  let travel=previous.travel,cooldown=Math.max(0,previous.cooldown-dt),impact=0,exit=false,kind=null;
  if(d>1.2||Math.abs(dy)>Math.max(.65,13*dt)){travel=0;cooldown=0;fallStart=point.y;}
  else if(wet&&!previous.wet){
    const drop=Math.max(0,(previous.falling?previous.fallStart:previous.y)-water.y);
    impact=actorSplashStrength(downward,drop);kind="entry";travel=0;
  }else if(!wet&&previous.wet&&dy>.008&&water){impact=.6;kind="takeoff";exit=true;travel=0;}
  else if(wet){
    travel+=d;
    if(travel>.145&&cooldown<=0&&speed>.12){impact=clamp(.28+speed*.32,.3,.95);kind="step";travel=0;}
  }else travel=0;
  if(impact>0)cooldown=.12;
  return Object.assign(out,{x:point.x,y:point.y,z:point.z,wet,travel,cooldown,impact,kind,fallStart,falling,
    impactX:exit?previous.x:point.x,impactZ:exit?previous.z:point.z,dx,dz});
}

// Three lazy, bounded emitters shared by running foot contacts and heavy drops.
// Nothing allocates or emits while the character stands still.
export function createSurfaceEffects(scene,{fireParticles,registerAmbient,flameCircle},surfaceAt,onWaterEntry=null){
  const B=BABYLON;
  let active=false,dust=null,craftDust=null,grass=null,water=null,contacts=new WeakMap(),elapsed=0;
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
    const texture=generatedRGBA(pixels,w,h,scene,false,false,B.Texture.BILINEAR_SAMPLINGMODE);
    texture.name="kicked grass blade";texture.hasAlpha=true;
    texture.wrapU=texture.wrapV=B.Texture.CLAMP_ADDRESSMODE;
    return texture;
  }
  function make(kind){
    const dirt=kind==="dirt",wet=kind==="water",system=fireParticles(wet?"wading droplets":dirt?"dirt contact poofs":"kicked grass blades",wet?96:dirt?72:64,0,.06,0,
      wet?[.25,.47]:dirt?[.32,.58]:[.27,.51],[[-.25,.20,-.25],[.25,.5,.25]]);
    system.renderingGroupId=1;
    let birthModifiers=wet?new WeakMap():null;
    // Shared per-birth sizing for water impacts and stronger dry skids.
    // The same particle systems, textures, gradients and limits remain.
    const oldUpdate=system.updateFunction;
    system.updateFunction=function(particles){
      oldUpdate.call(system,particles);
      if(!birthModifiers)return;
      for(const p of particles){
        const profile=birthModifiers.get(p);
        if(profile){p.lifeTime*=profile.life;p.scale.x*=profile.size;p.scale.y*=profile.size;birthModifiers.delete(p);}
        if(wet&&p.direction.y<0&&p.position.y<(waterAt(p.position.x,p.position.z)?.y??terrainHeight(p.position.x,p.position.z))){p.age=p.lifeTime;p.color.a=0;}
      }
      if(!wet)birthModifiers=null; // no extra scan for ordinary dry stepping
    };
    const skidModifier=dirt?{size:1.40,life:1.18}:{size:1.24,life:1.15};
    if(wet){
      system.particleTexture=flameCircle??system.particleTexture;
      system.minScaleY=1.10;system.maxScaleY=1.65;
      system.minInitialRotation=-.5;system.maxInitialRotation=.5;
      system.addSizeGradient(0,.034,.075);system.addSizeGradient(.55,.036,.060);system.addSizeGradient(1,.012,.025);
      system.addColorGradient(0,fireColor("#F7FFFD",.98),fireColor("#A9F7EA",.91));
      system.addColorGradient(.64,fireColor("#BFF9F1",.92),fireColor("#D7FFFA",.95));
      system.addColorGradient(1,fireColor("#B0EFE7",0));system.gravity.set(0,-4.35,0);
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
    const random=(min,max)=>min+Math.random()*(max-min);
    const position=(q,result)=>{
      if(wet){
        const angle=random(0,Math.PI*2),r=random(.025,q.profile.radius);
        result.set(q.x+Math.cos(angle)*r,q.y+random(0,.015),q.z+Math.sin(angle)*r);
      }else if(q.heavy){const angle=random(0,Math.PI*2),r=random(.32,.46);result.set(q.x+Math.cos(angle)*r,q.y,q.z+Math.sin(angle)*r);}
      else if(q.slide){
        const radius=q.slide==="pivot"?.10:.045,x=q.x+random(-radius,radius),z=q.z+random(-radius,radius);
        result.set(x,surfaceAt(x,z).y+.045+random(0,.025),z);
      }else result.set(q.x+random(-.055,.055),q.y+random(0,.015),q.z+random(-.055,.055));
    };
    const direction=(q,result,particle)=>{
      if(wet){
        const x=particle.position.x-q.x,z=particle.position.z-q.z,length=Math.hypot(x,z)||1;
        const speed=random(.30,.80)*q.profile.spread;
        result.set(x/length*speed+q.bx*.3,random(.53,1.38)*q.profile.lift,z/length*speed+q.bz*.3);
        birthModifiers.set(particle,q.profile);
      }else if(q.heavy){birthModifiers?.delete(particle);const x=particle.position.x-q.x,z=particle.position.z-q.z,length=Math.hypot(x,z)||1,speed=random(.22,.52);
        result.set(x/length*speed,random(.14,.46),z/length*speed);}
      else{
        const pivot=q.slide==="pivot",side=(dirt?.24:.29)*(pivot?1.65:1),vx=q.bx+random(-side,side),vz=q.bz+random(-side,side);
        if(pivot){birthModifiers??=new WeakMap();birthModifiers.set(particle,skidModifier);}
        else birthModifiers?.delete(particle);
        // Lift the spray above the actual incline, not into the uphill
        // face. The ordinary dust/grass lifetimes and gravity still apply.
        const rise=q.slide?Math.max(0,q.sx*vx+q.sz*vz):0;
        result.set(vx,rise+(dirt?random(.17,.43)*(pivot?1.7:1):random(.50,.96)*(pivot?1.45:1)),vz);
      }
    };
    return createParticleQueue(scene,system,position,direction);
  }
  function burst(point,heading,count,heavy=false,supportId="ground",profile=null,slide=false){
    if(!active)return;
    const surface=surfaceAt(point.x,point.z),kind=supportId==="ground"?surface.kind:"dirt";
    if(heavy&&kind!=="dirt")return;
    let emitter=kind==="water"?water:kind==="dirt"?dust:grass;
    if(!emitter){emitter=make(kind);if(kind==="water")water=emitter;else if(kind==="dirt")dust=emitter;else grass=emitter;}
    const dirt=kind==="dirt";
    const [sx,sz]=slide?terrainSlope(point.x,point.z):[0,0];
    const trail=slide==="pivot"?(dirt?.72:.85):slide?(dirt?.50:.65):(dirt?.25:.56);
    emitter.emit({x:point.x,y:(supportId==="ground"?surface.waterY??surface.y:point.y)+.035,z:point.z,heavy,profile,slide,sx,sz,bx:heading?-heading.x*trail:0,bz:heading?-heading.z*trail:0},count);
  }
  function waterImpact(x,z,strength=1,heading=null){
    if(!active||!waterAt(x,z))return false;
    const profile=splashProfile(strength);
    burst({x,z},heading,profile.count,false,"ground",profile);return true;
  }
  function actorImpact(x,z,strength,heading,kind="step"){
    // A fall into knee-deep water strikes its surface, then its bed.
    // Merge that landing notification with the surface entry (even when
    // they are several fixed ticks apart); item impacts remain independent.
    if(recent.some(r=>{
      const landingPair=(r.kind==="entry"&&kind==="landing")||(r.kind==="landing"&&kind==="entry");
      return elapsed-r.t<(landingPair?.30:.085)&&Math.hypot(x-r.x,z-r.z)<(landingPair?.42:.24);
    }))return;
    if(waterImpact(x,z,strength,heading)){if((kind==="entry"||kind==="landing")&&strength>1.1)onWaterEntry?.(x,z,strength);recent.push({x,z,t:elapsed,kind});if(recent.length>12)recent.shift();}
  }
  function update(dt,actors){
    if(!active)return;
    elapsed+=dt;
    for(const a of actors){
      const previous=contacts.get(a);
      if(previous&&previous.x===a.x&&previous.y===a.y&&previous.z===a.z){
        // The terrain/water plane is static; a stationary actor cannot
        // enter or leave it. Retain the cooldown for the next movement.
        previous.cooldown=Math.max(0,previous.cooldown-dt);previous.fallStart=a.y;previous.falling=false;continue;
      }
      const state=waterContact(previous,a,waterAt(a.x,a.z),dt,previous??{});
      if(!previous)contacts.set(a,state);
      if(!state.impact)continue;
      const mag=Math.hypot(state.dx,state.dz)||1;
      const heading={x:state.dx/mag,z:state.dz/mag};
      actorImpact(state.impactX,state.impactZ,state.impact,heading,state.kind);
    }
  }
  return {
    update,waterImpact,
    wildlifeLanding(point,heading){
      if(active&&!waterAt(point.x,point.z))burst(point,heading,2,false,"ground");
    },
    craftPoof(point,count=10){
      if(!active)return;
      if(!craftDust){
        const s=fireParticles("crafting dust puffs",42,0,0,0,[.46,.76],[[-.25,.18,-.25],[.25,.42,.25]]);
        s.renderingGroupId=1;s.addSizeGradient(0,.10,.16);s.addSizeGradient(.28,.22,.33);s.addSizeGradient(1,.25,.37);
        s.addColorGradient(0,fireColor("#EED8AF",.14));s.addColorGradient(.18,fireColor("#F8E6CA",.68));s.addColorGradient(.58,fireColor("#E9D2AF",.38));s.addColorGradient(1,fireColor("#E9D2AF",0));
        registerAmbient?.(s);craftDust=createParticleQueue(scene,s,(q,v)=>{const a=Math.random()*Math.PI*2,r=Math.random()*.12;v.set(q.x+Math.cos(a)*r,q.y+.07+Math.random()*.11,q.z+Math.sin(a)*r);},
          (_q,v)=>v.set((Math.random()-.5)*.50,.18+Math.random()*.30,(Math.random()-.5)*.50));
      }
      craftDust.emit({x:point.x,y:point.y,z:point.z},count);
    },
    setActive(on){
      if(active===on)return;active=on;
      if(!on){contacts=new WeakMap();recent.length=0;for(const e of [dust,craftDust,grass,water])e?.clear();}
    },
    footfall(point,heading,speed,supportId="ground",landing=null){
      if(!active)return;
      if(supportId==="ground"&&waterAt(point.x,point.z)){
        actorImpact(point.x,point.z,landing?actorSplashStrength(speed,landing.drop):clamp(speed*.45,.35,1.1),heading,landing?"landing":"step");return;
      }
      burst(point,heading,supportId==="ground"?(speed>2.1?6:4):3,false,supportId);
    },
    slopeContact(point,heading,speed,profile="slope"){
      if(!active||waterAt(point.x,point.z))return;
      const pivot=profile==="pivot";
      burst(point,heading,pivot?Math.round(8+4*clamp(speed/2.6,0,1)):speed>1.75?4:3,false,"ground",null,pivot?"pivot":true);
    },
    potImpact(x,z){burst(new B.Vector3(x,0,z),null,13,true);}
  };
}
