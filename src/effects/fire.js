import { createLocalReceivers } from "../environment/local-light.js";
import { createFireShadows } from "../environment/fire-shadows.js";
import { lerp, smooth, clamp } from "../math.js";
import { fireColor } from "./particles.js";
import { retainedEmber } from "../game/campfire-state.js";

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
// The simulation still consumes actual fuel linearly. The visible flame
// follows art-directed stages: a small single-stick fire stays useful
// and readable, with a much more noticeable fade in the final few seconds.
const flamePhases=[[0,0],[.08,.19],[.25,.47],[.60,.63],[1,.72],[2,.92],[3,1.07],[4,1.25],[5,1.44]];
export function flameSizeForFuel(heat){
  const sticks=clamp(heat*3,0,5);
  for(let i=1;i<flamePhases.length;i++){
    const [end,size]=flamePhases[i];
    if(sticks<=end){
      const [start,previous]=flamePhases[i-1];
      return lerp(previous,size,smooth((sticks-start)/(end-start)));
    }
  }
  return flamePhases.at(-1)[1];
}
export const fireVisualProfiles={
  open:{flameRate:34,smokeRate:3.8,sparkRate:5,lightColor:"#FF7828",lightHeight:.48,intensity:1.48,glowHeight:.15,glowAlpha:.30},
  covered:{flameRate:12,smokeRate:2.4,sparkRate:3,lightColor:"#FF651E",lightHeight:.23,intensity:2.70,glowHeight:.15,glowAlpha:.26}
};
export const firePrepareDistance=12;
export function createFire(scene, composition, { circle, flameCircle, fireParticles,registerAmbient },wind=null,lighting=null,surfaceAt=null) {
  const campfire=composition.root,scale=composition.scale;
  const particles=(...args)=>{
    const s=fireParticles(...args,scale);
    s.emitter.set(campfire.position.x,campfire.position.y+args[2]*scale,campfire.position.z);
    return s;
  };
  const cookingInterior = composition.cooking.interior;
  const {open,covered}=fireVisualProfiles;
  let profile = open;
  const flame = particles("flame circles",64,.44,.17,open.flameRate,[.72,1.02],
    [[-.12,.83,-.12],[.12,1.16,.12]]);
  // Birth starts completely transparent and small; the warm core grows
  // in smoothly and shrinks/cools as it rises. No white flash per circle.
  flame.particleTexture=flameCircle??circle;
  flame.color1=fireColor("#FFCB65",0);flame.color2=fireColor("#FFB54C",0);
  flame.minSize=.17;flame.maxSize=.24;
  flame.addSizeGradient(0,.17,.24);
  flame.addSizeGradient(.13,.40,.51);
  flame.addSizeGradient(.43,.31,.41);
  flame.addSizeGradient(.76,.18,.26);
  flame.addSizeGradient(1,.065,.10);
  flame.addColorGradient(0,fireColor("#FFC561",0),fireColor("#FFB851",0));
  flame.addColorGradient(.12,fireColor("#FFF2AC",.97),fireColor("#FFE18B",.95));
  flame.addColorGradient(.34,fireColor("#FFD367",.96),fireColor("#FFB84F",.92));
  flame.addColorGradient(.66,fireColor("#FF9C3C",.80),fireColor("#FA802D",.72));
  flame.addColorGradient(.86,fireColor("#F36A2A",.39));
  flame.addColorGradient(1,fireColor("#E94C1B",0));

  const smoke = particles("drifting smoke circles",24,.88,.10,open.smokeRate,[3.0,4.1],
    [[-.065,.39,-.065],[.065,.60,.065]]);
  smoke.color1=fireColor("#282320",0);smoke.color2=fireColor("#282320",0);
  smoke.addSizeGradient(0,.13,.20);
  smoke.addSizeGradient(.40,.29,.42);
  smoke.addSizeGradient(1,.50,.68);
  // Cool, dark smoke near the fire becomes lighter and more diffuse as
  // it gradually rises and disperses with the shared breeze.
  smoke.addColorGradient(0,fireColor("#282320",0));
  smoke.addColorGradient(.11,fireColor("#2E2826",.56),fireColor("#3B3330",.50));
  smoke.addColorGradient(.36,fireColor("#615952",.46),fireColor("#6E655D",.42));
  smoke.addColorGradient(.73,fireColor("#9E948A",.31),fireColor("#ADA397",.28));
  smoke.addColorGradient(.90,fireColor("#B8ADA2",.17));
  smoke.addColorGradient(1,fireColor("#C3BCB2",0));

  registerAmbient?.(smoke);
  const sparks = particles("rising ember sparks",40,.83,.17,open.sparkRate,[2.2,3.6],
    [[-.14,.30,-.13],[.15,.51,.14]]);
  sparks.particleTexture=flameCircle??circle;
  sparks.color1=fireColor("#FFD16D",0);sparks.color2=fireColor("#FF9B39",0);
  sparks.addSizeGradient(0,.032,.065);
  sparks.addSizeGradient(1,.012,.026);
  sparks.addColorGradient(0,fireColor("#FFD16D",0),fireColor("#FF9B39",0));
  sparks.addColorGradient(.08,fireColor("#FFD16D",.94),fireColor("#FF9B39",.9));
  sparks.addColorGradient(.55,fireColor("#FF8A2B",.82));
  sparks.addColorGradient(.86,fireColor("#F96924",.48));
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
  // Seat the red glow on the ash bed, never facing into the camera.
  glow.rotation.x=Math.PI/2;
  glow.isPickable = false;
  glow.renderingGroupId=1;
  const glowMaterial = new BABYLON.StandardMaterial("base glow", scene);
  glowMaterial.disableLighting = true;
  glowMaterial.diffuseColor = BABYLON.Color3.Black();
  glowMaterial.emissiveColor = BABYLON.Color3.FromHexString("#FF8B32");
  glowMaterial.disableDepthWrite=true;
  glowMaterial.opacityTexture = circle;
  glowMaterial.alphaMode = BABYLON.Engine.ALPHA_ADD;
  glowMaterial.backFaceCulling = false;
  glowMaterial.alpha = open.glowAlpha;
  glow.material = glowMaterial;

  const firelight = new BABYLON.PointLight("firelight",
    new BABYLON.Vector3(campfire.position.x, campfire.position.y+open.lightHeight*scale, campfire.position.z), scene);
  // One explicit receiver list; the iron cavity receives only studio lighting.
  firelight.includedOnlyMeshes = [];
  const receivers=createLocalReceivers(scene,firelight,campfire,[cookingInterior,glow],()=>lighting?.isOutdoor()??true);
  firelight.diffuse = BABYLON.Color3.FromHexString(open.lightColor);
  firelight.specular = firelight.diffuse.scale(.18);
  firelight.range=5.0*scale;
  firelight.intensity = 0;
  glow.setEnabled(false);
  firelight.setEnabled(false);
  const shadows=surfaceAt?createFireShadows(scene,composition,surfaceAt,lighting):null;
  // Resolve one unlit shader at a time, before an ignition event. The
  // nearby zero-intensity light also lets actual scene materials prepare
  // their lit variants naturally; ignition only changes intensity.
  const warmup=[...fireSystems.map(system=>()=>system.isReady()),()=>glowMaterial.isReady(glow),()=>shadows?.warm()??true];
  let warmStage=0;
  function prepare(dt,enabled){
    receivers.update(dt,enabled);
    if(enabled!==firelight.isEnabled()){
      firelight.intensity=0;firelight.setEnabled(enabled);
    }
    if(enabled&&warmStage<warmup.length&&warmup[warmStage]())warmStage++;
  }

  let potOn=false,fireActive=false,wasLit=false,fireTime=0,burstTime=0,visualStrength=0,wasVisible=false,sparkRunning=false,smokeRunning=false,coalVisual=0,smokeScale=1;
  const openColor=BABYLON.Color3.FromHexString(open.lightColor),coveredColor=BABYLON.Color3.FromHexString(covered.lightColor),coalColor=BABYLON.Color3.FromHexString("#FF8732");
  // Keep the same emitters; redirect births around the pot when present.
  const openEmission = fireSystems.map(system => ({ position: system.startPositionFunction, direction: system.startDirectionFunction }));
  const openFlameUpdate = flame.updateFunction;
  const smokeUpdate=smoke.updateFunction;
  smoke.updateFunction=function(particles){
    smokeUpdate.call(smoke,particles);
    for(const p of particles)p.scale.set(smokeScale,smokeScale);
  };
  const openFlameLifetime = [flame.minLifeTime, flame.maxLifeTime];
  const flamePaths = new WeakMap();
  flame.updateFunction = function(particles) {
    openFlameUpdate.call(flame, particles);
    if(!potOn){for(const p of particles)p.scale.set(visualStrength,visualStrength);return;}
    for (const p of particles) {
      let path = flamePaths.get(p);
      if (!path || p.age < path.age) {
        path = { angle: Math.atan2(p.position.z-campfire.position.z, p.position.x-campfire.position.x), age: p.age };
        flamePaths.set(p, path);
      }
      path.age = p.age;
      const t = Math.min(1, p.age / p.lifeTime);
      const outward = Math.min(1, t / 0.60);
      const rise = Math.max(0, (t - 0.50) / 0.50);
      const r = 0.10 + 0.64 * Math.sin(outward * Math.PI / 2);
      const base=composition.cooking.mesh.position.y-.28*composition.cooking.mesh.scaling.y;
      p.position.set(campfire.position.x+Math.cos(path.angle)*r*scale,campfire.position.y+(0.17+base*.34+.12*outward+.78*rise*visualStrength)*scale,campfire.position.z+Math.sin(path.angle)*r*scale);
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
        const height=campfire.position.y+(index===0?.24:index===1?Math.max(.75,base+.45):.80+base*.25)*scale;
        result.set(campfire.position.x+Math.cos(angle)*radius*scale,height,campfire.position.z+Math.sin(angle)*radius*scale);
      } : openEmission[index].position;
      system.startDirectionFunction = potOn ? (world, result, particle, local) => {
        const x = particle.position.x-campfire.position.x, z = particle.position.z-campfire.position.z;
        const radius = Math.hypot(x, z) || 1;
        const outward = index === 0 ? 0.14 : index === 1 ? 0.28 : 0.20;
        result.set(x/radius*outward*scale,(index===0?.85:index===1?.56:.43)*scale,z/radius*outward*scale);
      } : openEmission[index].direction;
    });
    // Keep the glow below the vessel, rather than projecting through its opening.
    flame.minLifeTime = potOn ? .95 : openFlameLifetime[0];
    flame.maxLifeTime = potOn ? 1.36 : openFlameLifetime[1];
    smoke.emitRate = profile.smokeRate;
    sparks.emitRate = profile.sparkRate;
    firelight.diffuse.copyFrom(potOn?coveredColor:openColor);
    firelight.specular.copyFrom(firelight.diffuse).scaleInPlace(.18);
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
      if(!igniting){fireTime=Math.max(1.3,fireTime);visualStrength=flameSizeForFuel(composition.strength);}
      flame.emitRate=0;flame.start();
    }else{
      flame.emitRate=0;flame.stop();
      burstTime=0;
    }
  }
  const smokeWind={};
  function runSparks(on){
    if(sparkRunning===on)return;
    sparkRunning=on;sparks.emitRate=0;
    if(on)sparks.start();else sparks.stop();
  }
  function runSmoke(on){
    if(smokeRunning===on)return;
    smokeRunning=on;smoke.emitRate=0;
    if(on)smoke.start();else smoke.stop();
  }
  function updateFire(dt,actors=[]){
    const visible=campfire.isEnabled(),ember=visible?composition.ember:0;
    if(!visible){
      if(wasVisible){runSparks(false);runSmoke(false);for(const system of fireSystems)system.reset();wasVisible=false;}
      if(glow.isEnabled())glow.setEnabled(false);
      shadows?.hide();prepare(dt,false);return;
    }
    if(!wasVisible){coalVisual=composition.coalStrength;}
    wasVisible=true;
    const heat=fireActive?composition.strength:0,flameSize=flameSizeForFuel(heat),glowOn=fireActive||ember>0;
    runSparks(glowOn);runSmoke(glowOn);
    if(glow.isEnabled()!==glowOn)glow.setEnabled(glowOn);
    const nearby=actors.some(p=>Math.hypot(p.x-campfire.position.x,p.z-campfire.position.z)<firePrepareDistance);
    prepare(dt,glowOn||nearby||!(lighting?.isOutdoor()??true));
    // Continue fading existing flame circles and smoke after extinction.
    fireTime+=dt;
    const pulse=steadyFirePulse(fireTime);
    const ignition=fireActive?ignitionEnvelope(fireTime):0;
    visualStrength=lerp(visualStrength,flameSize*ignition,1-Math.exp(-dt*9));
    coalVisual=lerp(coalVisual,composition.coalStrength,1-Math.exp(-dt*5));
    smokeScale=lerp(smokeScale,fireActive?1:.54,1-Math.exp(-dt*2.8));
    if(!glowOn){firelight.intensity=0;shadows?.hide();return;}
    if(wind){
      const flow=wind.sample(campfire.position.x,campfire.position.z,smokeWind);
      smoke.gravity.set(flow.x*.24,0,flow.z*.24);
      sparks.gravity.set(flow.x*.13,0,flow.z*.13);
    }
    // Fuel changes scale both the circles and their rise, rather than
    // leaving tiny late-stage flames floating at full-fire height.
    const strength=clamp(visualStrength,0,2.15),spread=.17*strength;
    if(!potOn){
      flame.emitter.y=campfire.position.y+(.10+.34*strength)*scale;
      flame.direction1.set(-.12*scale*strength,.83*scale*strength,-.12*scale*strength);
      flame.direction2.set(.12*scale*strength,1.16*scale*strength,.12*scale*strength);
      flame.minEmitBox.set(-spread*scale,-.025*scale,-spread*scale);
      flame.maxEmitBox.set(spread*scale,.025*scale,spread*scale);
      smoke.emitter.y=campfire.position.y+(.35+.66*strength)*scale;
      sparks.emitter.y=campfire.position.y+(.64+.38*strength)*scale;
    }
    // The coals contribute the same light just before and just after
    // the last bit of fuel disappears. No brightness jump on extinction.
    const brightness=flameSize*ignition*pulse+.34*coalVisual;
    BABYLON.Color3.LerpToRef(coalColor,potOn?coveredColor:openColor,clamp(flameSize*1.5,0,1),firelight.diffuse);
    firelight.specular.copyFrom(firelight.diffuse).scaleInPlace(.18);
    firelight.intensity=profile.intensity*brightness;
    shadows?.update(firelight,brightness,actors);
    glowMaterial.alpha=profile.glowAlpha*coalVisual;
    glow.scaling.setAll(.84+.20*coalVisual);
    if(fireActive){
      flame.emitRate=profile.flameRate*flameSize*Math.min(1.18,ignition)*pulse;
      smoke.emitRate=profile.smokeRate*Math.min(flameSize,heat+.25)*smooth((fireTime-.28)/1.9);
      sparks.emitRate=profile.sparkRate*heat+(burstTime>0?95:0);
      burstTime=Math.max(0,burstTime-dt);
    }else{
      // The same emitter sheds a few slow embers from the cooling bed.
      // There are no separate post-fire emitters or new physics objects.
      sparks.emitRate=2.2*ember;
      smoke.emitRate=.85*retainedEmber(ember);
    }
  }
  return {configureCookingFire:configure,setFireActive,update:updateFire};
}
