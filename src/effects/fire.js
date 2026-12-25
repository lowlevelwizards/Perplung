import { lerp, smooth } from "../math.js";
import { fireColor } from "./particles.js";

// One whole-fire ignition envelope, not a repeated effect on each birth.
// The steady flame has soft movement and an unlit, authored color ramp.
export function ignitionEnvelope(elapsed){
  const rise=smooth(elapsed/.24);
  const whoosh=.46*Math.exp(-(((elapsed-.34)/.25)**2));
  return rise*(1+whoosh);
}
export function steadyFirePulse(elapsed){
  return 1+.045*Math.sin(elapsed*3.8)+.025*Math.sin(elapsed*6.15+.7);
}
export const fireVisualProfiles={
  open:{flameRate:34,smokeRate:3.8,sparkRate:5,lightColor:"#FFAA53",lightHeight:.48,intensity:.85,glowHeight:.30,glowAlpha:.12},
  covered:{flameRate:12,smokeRate:2.4,sparkRate:3,lightColor:"#FF862F",lightHeight:.23,intensity:2.4,glowHeight:.18,glowAlpha:.07}
};
export function createFire(scene, composition, { circle, fireParticles },wind=null) {
  const campfire=composition.root,scale=composition.scale;
  const particles=(...args)=>fireParticles(...args,scale);
  const cookingInterior = composition.cooking.interior;
  const {open,covered}=fireVisualProfiles;
  let profile = open;
  const flame = particles("flame circles",64,.44,.17,open.flameRate,[.60,.85],
    [[-.12,.75,-.12],[.12,1.04,.12]]);
  // Birth starts completely transparent and small; the warm core grows
  // in smoothly and shrinks/cools as it rises. No white flash per circle.
  flame.color1=fireColor("#FFCB65",0);flame.color2=fireColor("#FFB54C",0);
  flame.minSize=.17;flame.maxSize=.24;
  flame.addSizeGradient(0,.17,.24);
  flame.addSizeGradient(.15,.38,.49);
  flame.addSizeGradient(.43,.31,.41);
  flame.addSizeGradient(.76,.18,.26);
  flame.addSizeGradient(1,.065,.10);
  flame.addColorGradient(0,fireColor("#FFC561",0),fireColor("#FFB851",0));
  flame.addColorGradient(.13,fireColor("#FFE293",.78),fireColor("#FFC46B",.73));
  flame.addColorGradient(.34,fireColor("#FFCC62",.82),fireColor("#FFAF46",.77));
  flame.addColorGradient(.66,fireColor("#FF963D",.63),fireColor("#F77A31",.58));
  flame.addColorGradient(.86,fireColor("#F36A2A",.26));
  flame.addColorGradient(1,fireColor("#E94C1B",0));

  const smoke = particles("drifting smoke circles",24,.88,.10,open.smokeRate,[2.8,3.8],
    [[-.065,.39,-.065],[.065,.60,.065]]);
  smoke.color1=fireColor("#403A37",0);smoke.color2=fireColor("#403A37",0);
  smoke.addSizeGradient(0,.13,.20);
  smoke.addSizeGradient(.40,.29,.42);
  smoke.addSizeGradient(1,.50,.68);
  // Cool, dark smoke near the fire becomes lighter and more diffuse as
  // it gradually rises and disperses with the shared breeze.
  smoke.addColorGradient(0,fireColor("#403A37",0));
  smoke.addColorGradient(.11,fireColor("#4D4742",.45),fireColor("#5D554F",.39));
  smoke.addColorGradient(.36,fireColor("#776F67",.34),fireColor("#847B72",.30));
  smoke.addColorGradient(.73,fireColor("#A59C92",.22),fireColor("#B0A69B",.18));
  smoke.addColorGradient(1,fireColor("#C3BCB2",0));

  const sparks = particles("rising ember sparks",32,.43,.14,open.sparkRate,[1.0,1.8],
    [[-.21,.95,-.19],[.25,1.4,.19]]);
  sparks.color1=fireColor("#FFD16D",0);sparks.color2=fireColor("#FF9B39",0);
  sparks.addSizeGradient(0,.032,.065);
  sparks.addSizeGradient(1,.012,.026);
  sparks.addColorGradient(0,fireColor("#FFD16D",0),fireColor("#FF9B39",0));
  sparks.addColorGradient(.08,fireColor("#FFD16D",.94),fireColor("#FF9B39",.9));
  sparks.addColorGradient(.55,fireColor("#FF7B25",.75));
  sparks.addColorGradient(1,fireColor("#E95A21",0));
  const fireSystems = [flame, smoke, sparks];
  // Draw after the blended ground, retaining the opaque scene depth.
  // Babylon's colored billboard shader is unlit. Give the fire its
  // own disabled image processing configuration too, so future scene
  // exposure/tone mapping can't alter the authored glowing palette.
  const unlit=new BABYLON.ImageProcessingConfiguration();unlit.isEnabled=false;
  for(const system of fireSystems){
    system.renderingGroupId=1;system.imageProcessingConfiguration=unlit;
    system.blendMode=BABYLON.ParticleSystem.BLENDMODE_STANDARD;
  }
  scene.setRenderingAutoClearDepthStencil(1,false);
  const glow = BABYLON.MeshBuilder.CreatePlane("base glow", { size: 0.92 }, scene);
  glow.parent = campfire;
  glow.position.y = open.glowHeight;
  glow.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
  glow.isPickable = false;
  glow.renderingGroupId=1;
  const glowMaterial = new BABYLON.StandardMaterial("base glow", scene);
  glowMaterial.disableLighting = true;
  glowMaterial.diffuseColor = BABYLON.Color3.Black();
  glowMaterial.emissiveColor = BABYLON.Color3.FromHexString("#FF9B39");
  glowMaterial.opacityTexture = circle;
  glowMaterial.alphaMode = BABYLON.Engine.ALPHA_ADD;
  glowMaterial.backFaceCulling = false;
  glowMaterial.alpha = open.glowAlpha;
  glow.material = glowMaterial;

  const firelight = new BABYLON.PointLight("firelight",
    new BABYLON.Vector3(0, campfire.position.y+open.lightHeight*scale, 0), scene);
  // One explicit receiver list; the iron cavity receives only studio lighting.
  firelight.includedOnlyMeshes = campfire.getChildMeshes().filter(mesh => mesh !== cookingInterior && mesh !== glow);
  firelight.diffuse = BABYLON.Color3.FromHexString(open.lightColor);
  firelight.specular = firelight.diffuse.clone();
  firelight.range=2.1*scale;
  firelight.intensity = open.intensity;
  glow.setEnabled(false);
  firelight.setEnabled(false);

  let potOn=false,fireActive=false,wasLit=false,fireTime=0,burstTime=0,visualStrength=0,wasVisible=false;
  // Keep the same emitters; redirect births around the pot when present.
  const openEmission = fireSystems.map(system => ({ position: system.startPositionFunction, direction: system.startDirectionFunction }));
  const openFlameUpdate = flame.updateFunction;
  const openFlameLifetime = [flame.minLifeTime, flame.maxLifeTime];
  const flamePaths = new WeakMap();
  flame.updateFunction = function(particles) {
    openFlameUpdate.call(flame, particles);
    if(!potOn){for(const p of particles)p.scale.set(visualStrength,visualStrength);return;}
    for (const p of particles) {
      let path = flamePaths.get(p);
      if (!path || p.age < path.age) {
        path = { angle: Math.atan2(p.position.z, p.position.x), age: p.age };
        flamePaths.set(p, path);
      }
      path.age = p.age;
      const t = Math.min(1, p.age / p.lifeTime);
      const outward = Math.min(1, t / 0.60);
      const rise = Math.max(0, (t - 0.50) / 0.50);
      const r = 0.10 + 0.64 * Math.sin(outward * Math.PI / 2);
      const base=composition.cooking.mesh.position.y-.28*composition.cooking.mesh.scaling.y;
      p.position.set(Math.cos(path.angle)*r*scale,campfire.position.y+(0.17+base*.34+.12*outward+.64*rise)*scale,Math.sin(path.angle)*r*scale);
      p.scale.set(.72*visualStrength,.72*visualStrength);
    }
  };
  function configureCookingFire(enabled) {
    if(potOn===enabled)return;
    potOn = enabled;
    if(potOn&&composition.lit)burstTime=.13;
    profile = potOn ? covered : open;
    fireSystems.forEach((system, index) => {
      if(index===0)system.reset();
      system.startPositionFunction = potOn ? (world, result, particle, local) => {
        const angle = Math.random() * Math.PI * 2;
        const radius = (index === 0 ? 0.10 : 0.78) + Math.random() * 0.09;
        const base=composition.cooking.mesh.position.y-.28*composition.cooking.mesh.scaling.y;
        const height=campfire.position.y+(index===0?.24:index===1?Math.max(.75,base+.45):.38+base*.25)*scale;
        result.set(Math.cos(angle)*radius*scale,height,Math.sin(angle)*radius*scale);
      } : openEmission[index].position;
      system.startDirectionFunction = potOn ? (world, result, particle, local) => {
        const x = particle.position.x, z = particle.position.z;
        const radius = Math.hypot(x, z) || 1;
        const outward = index === 0 ? 0.14 : index === 1 ? 0.28 : 0.38;
        result.set(x/radius*outward*scale,(index===0?.85:index===1?.56:1.22)*scale,z/radius*outward*scale);
      } : openEmission[index].direction;
    });
    // Keep the glow below the vessel, rather than projecting through its opening.
    flame.minLifeTime = potOn ? 0.85 : openFlameLifetime[0];
    flame.maxLifeTime = potOn ? 1.25 : openFlameLifetime[1];
    smoke.emitRate = profile.smokeRate;
    sparks.emitRate = profile.sparkRate;
    firelight.diffuse = BABYLON.Color3.FromHexString(profile.lightColor);
    firelight.specular = firelight.diffuse.clone();
    firelight.position.y = campfire.position.y+profile.lightHeight*scale;
    glow.position.y = profile.glowHeight;
    glowMaterial.alpha = profile.glowAlpha;
  }
  // One existing ember emitter does the impulse; no extra system.
  const kicked=new WeakSet(),sparkUpdate=sparks.updateFunction;
  sparks.updateFunction=function(particles){
    sparkUpdate.call(sparks,particles);
    for(const p of particles)if(kicked.has(p)){
      p.direction.y-=3.8*(sparks._scaledUpdateSpeed??sparks.updateSpeed);
      if(p.age>.15&&p.position.y<campfire.position.y+.02)p.age=p.lifeTime;
    }
  };
  const sparkDirection=()=>sparks.startDirectionFunction;
  let normalSparkDirection=sparkDirection();
  function installSparkBurst(){
    normalSparkDirection=sparkDirection();
    sparks.startDirectionFunction=(world,result,particle,local)=>{
      if(burstTime>0){
        kicked.add(particle);particle.lifeTime=.38+Math.random()*.28;
        const a=Math.random()*Math.PI*2,speed=.23+Math.random()*.43;
        result.set(Math.cos(a)*speed,.42+Math.random()*.48,Math.sin(a)*speed);
      }else{
        kicked.delete(particle);
        if(normalSparkDirection)normalSparkDirection(world,result,particle,local);
        else sparks.particleEmitterType.startDirectionFunction(world,result,particle,local);
      }
    };
  }
  // configureCookingFire replaces the normal emitter function; reinstall the
  // bounded burst wrapper only after such a transition.
  installSparkBurst();
  const configure=enabled=>{if(enabled===potOn)return;configureCookingFire(enabled);installSparkBurst();};
  function setFireActive(active,lit=active){
    const igniting=lit&&!wasLit;
    wasLit=lit;
    if(igniting){fireTime=0;visualStrength=.05;}
    if(active===fireActive)return;
    fireActive=active;
    if(active){
      // Returning to view an existing lit fire isn't a fresh ignition.
      if(!igniting){fireTime=Math.max(1.3,fireTime);visualStrength=Math.sqrt(composition.strength);}
      for(const system of fireSystems){system.emitRate=0;system.start();}
    }else{
      for(const system of fireSystems){system.emitRate=0;system.stop();}
      burstTime=0;
    }
  }
  const smokeWind={};
  function updateFire(dt){
    const visible=campfire.isEnabled(),ember=visible?composition.ember:0;
    if(!visible){
      if(wasVisible){for(const system of fireSystems)system.reset();wasVisible=false;}
      if(glow.isEnabled())glow.setEnabled(false);
      if(firelight.isEnabled())firelight.setEnabled(false);
      return;
    }
    wasVisible=true;
    const heat=fireActive?composition.strength:0;
    const glowOn=fireActive||ember>0;
    if(glow.isEnabled()!==glowOn)glow.setEnabled(glowOn);
    if(firelight.isEnabled()!==glowOn)firelight.setEnabled(glowOn);
    if(!glowOn)return;
    if(wind&&fireActive){
      const flow=wind.sample(campfire.position.x,campfire.position.z,smokeWind);
      smoke.gravity.set(flow.x*.28,0,flow.z*.28);
    }
    fireTime+=dt;
    const pulse=steadyFirePulse(fireTime);
    const ignition=fireActive?ignitionEnvelope(fireTime):0;
    const target=fireActive?Math.max(.14,Math.sqrt(heat)*ignition):.12;
    visualStrength=lerp(visualStrength,target,1-Math.exp(-dt*9));
    const brightness=fireActive?heat*ignition*pulse:.28*ember*ember;
    firelight.intensity=profile.intensity*brightness;
    glowMaterial.alpha=fireActive?profile.glowAlpha*brightness:.15*ember*ember;
    const size=fireActive?(.55+.45*visualStrength)*pulse:.66+.18*ember;
    glow.scaling.setAll(size);
    if(fireActive){
      flame.emitRate=profile.flameRate*heat*Math.min(1.18,ignition)*pulse;
      smoke.emitRate=profile.smokeRate*heat*smooth((fireTime-.28)/1.9);
      sparks.emitRate=profile.sparkRate*heat+(burstTime>0?95:0);
      burstTime=Math.max(0,burstTime-dt);
    }
  }
  return {configureCookingFire:configure,setFireActive,update:updateFire};
}
