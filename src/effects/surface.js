import { fireColor } from "./particles.js";

// Two lazy, bounded emitters shared by running foot contacts and heavy drops.
// Nothing allocates or emits while the character stands still.
export function createSurfaceEffects(scene,{fireParticles},surfaceAt){
  const B=BABYLON;
  let active=false,dust=null,grass=null;
  function bladeTexture(){
    const w=12,h=24,pixels=new Uint8Array(w*h*4);
    for(let y=0;y<h;y++){
      const t=y/(h-1),center=3.4+t*t*3.2,half=.45+2.8*(1-t);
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
    const dirt=kind==="dirt",system=fireParticles(dirt?"dirt contact poofs":"kicked grass blades",dirt?72:64,0,.06,0,
      dirt?[.32,.58]:[.27,.51],[[-.25,.20,-.25],[.25,.5,.25]]);
    system.renderingGroupId=1;
    if(dirt){
      system.addSizeGradient(0,.065,.12);system.addSizeGradient(.45,.14,.23);system.addSizeGradient(1,.20,.29);
      system.addColorGradient(0,fireColor("#D5AC79",.76),fireColor("#E9C192",.70));
      system.addColorGradient(.45,fireColor("#D9B084",.46));system.addColorGradient(1,fireColor("#E5C39C",0));
      system.gravity.set(0,-.20,0);
    }else{
      system.particleTexture=bladeTexture();
      system.minScaleX=.30;system.maxScaleX=.55;system.minScaleY=.85;system.maxScaleY=1.15;
      system.minAngularSpeed=-3;system.maxAngularSpeed=3;
      system.addSizeGradient(0,.11,.18);system.addSizeGradient(1,.07,.13);
      system.addColorGradient(0,fireColor("#6EAC37",.98),fireColor("#94CA4C",.94));
      system.addColorGradient(.68,fireColor("#82B843",.88));system.addColorGradient(1,fireColor("#7FAF40",0));
      system.gravity.set(0,-2.2,0);
    }
    return {system,started:false};
  }
  function burst(point,heading,count,heavy=false){
    if(!active)return;
    const surface=surfaceAt(point.x,point.z),kind=surface.kind;
    if(heavy&&kind!=="dirt")return;
    let emitter=kind==="dirt"?dust:grass;
    if(!emitter){emitter=make(kind);if(kind==="dirt")dust=emitter;else grass=emitter;}
    const s=emitter.system,dirt=kind==="dirt",spread=heavy?.19:.055,side=heavy?.40:dirt?.24:.29;
    s.emitter.set(point.x,surface.y+.035,point.z);
    s.minEmitBox.set(-spread,0,-spread);s.maxEmitBox.set(spread,.015,spread);
    const bx=heading?-heading.x*(dirt?.25:.37):0,bz=heading?-heading.z*(dirt?.25:.37):0;
    s.direction1.set(bx-side,dirt?.17:.42,bz-side);s.direction2.set(bx+side,dirt?.43:.80,bz+side);
    // Heavy impacts vent around the vessel footprint, not up through its cavity.
    s.startPositionFunction=heavy?(world,result)=>{
      const angle=Math.random()*Math.PI*2,r=.32+Math.random()*.14;
      result.set(s.emitter.x+Math.cos(angle)*r,s.emitter.y,s.emitter.z+Math.sin(angle)*r);
    }:null;
    s.startDirectionFunction=heavy?(world,result,particle)=>{
      const x=particle.position.x-s.emitter.x,z=particle.position.z-s.emitter.z,length=Math.hypot(x,z)||1,speed=.22+Math.random()*.30;
      result.set(x/length*speed,.14+Math.random()*.32,z/length*speed);
    }:null;
    if(!emitter.started){s.start();emitter.started=true;}
    s.manualEmitCount=Math.max(0,s.manualEmitCount)+count;
  }
  return {
    setActive(on){
      if(active===on)return;active=on;
      if(!on)for(const e of [dust,grass])if(e){e.system.stop();e.system.reset();e.system.manualEmitCount=0;e.started=false;}
    },
    footfall(point,heading,speed){
      if(!active)return;
      burst(point,heading,speed>2.1?6:4);
    },
    potImpact(x,z){burst(new B.Vector3(x,0,z),null,13,true);}
  };
}
