import { clamp, lerp, smooth } from "../math.js";
import { fireColor } from "./particles.js";

export function createFire(scene, composition, { circle, fireParticles },wind=null) {
  const campfire=composition.root,scale=composition.scale;
  const particles=(...args)=>fireParticles(...args,scale);
  const cookingInterior = composition.cooking.interior;
  const open = { flameRate: 58, smokeRate: 9, sparkRate: 8, lightColor: "#FFAA53", lightHeight: 0.48,
    intensity: 0.85, glowHeight: 0.30, glowAlpha: 0.12 };
  const covered = { flameRate: 19, smokeRate: 5, sparkRate: 4, lightColor: "#FF862F", lightHeight: 0.23,
    intensity: 2.4, glowHeight: 0.18, glowAlpha: 0.07 };
  let profile = open;
  const flame = particles("flame circles", 96, 0.44, 0.17, open.flameRate, [0.55, 0.90],
    [[-0.12, 0.75, -0.12], [0.12, 1.04, 0.12]]);
  flame.addSizeGradient(0, 0.38, 0.52);
  flame.addSizeGradient(0.55, 0.21, 0.32);
  flame.addSizeGradient(1, 0.06, 0.10);
  flame.addColorGradient(0, fireColor("#FFF2A3", 0.95), fireColor("#FFD46A", 0.92));
  flame.addColorGradient(0.5, fireColor("#FFAB39", 0.92), fireColor("#FF8427", 0.85));
  flame.addColorGradient(0.85, fireColor("#F66B26", 0.5));
  flame.addColorGradient(1, fireColor("#E94C1B", 0));

  const smoke = particles("drifting smoke circles", 32, 0.88, 0.10, open.smokeRate, [1.5, 2.4],
    [[-0.065, 0.43, -0.065], [0.065, 0.68, 0.065]]);
  smoke.addSizeGradient(0, 0.15, 0.26);
  smoke.addSizeGradient(0.48, 0.26, 0.43);
  smoke.addSizeGradient(1, 0.42, 0.61);
  smoke.addColorGradient(0, fireColor("#494440", 0));
  smoke.addColorGradient(0.18, fireColor("#494440", 0.48), fireColor("#77706A", 0.34));
  smoke.addColorGradient(0.6, fireColor("#928B83", 0.26), fireColor("#595651", 0.32));
  smoke.addColorGradient(1, fireColor("#A49C94", 0));

  const sparks = particles("rising ember sparks", 48, 0.43, 0.14, open.sparkRate, [1.0, 1.8],
    [[-0.21, 0.95, -0.19], [0.25, 1.4, 0.19]]);
  sparks.addSizeGradient(0, 0.032, 0.065);
  sparks.addSizeGradient(1, 0.012, 0.026);
  sparks.addColorGradient(0, fireColor("#FFD16D", 1), fireColor("#FF9B39", 1));
  sparks.addColorGradient(0.55, fireColor("#FF7B25", 0.85));
  sparks.addColorGradient(1, fireColor("#E95A21", 0));
  const fireSystems = [flame, smoke, sparks];
  // Draw after the blended ground, retaining the opaque scene depth.
  for(const system of fireSystems)system.renderingGroupId=1;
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

  let potOn=false,fireActive=false,fireTime=0,burstTime=0,visualStrength=0,wasVisible=false;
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
  function setFireActive(active){
    if(active===fireActive)return;
    fireActive=active;
    if(active){
      fireTime=0;visualStrength=.15;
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
      smoke.gravity.set(flow.x*.48,0,flow.z*.48);
    }
    fireTime+=dt;
    const pulse=1+.14*Math.sin(fireTime*9)+.08*Math.sin(fireTime*23);
    const ignition=fireActive?smooth(fireTime/.15)*(1+.78*Math.exp(-fireTime/.26)):0;
    const target=fireActive?Math.max(.14,Math.sqrt(heat)*ignition):.12;
    visualStrength=lerp(visualStrength,target,1-Math.exp(-dt*14));
    const brightness=fireActive?heat*ignition*pulse:.28*ember*ember;
    firelight.intensity=profile.intensity*brightness;
    glowMaterial.alpha=fireActive?profile.glowAlpha*brightness:.15*ember*ember;
    const size=fireActive?(.55+.45*visualStrength)*pulse:.66+.18*ember;
    glow.scaling.setAll(size);
    if(fireActive){
      flame.emitRate=profile.flameRate*heat*ignition*pulse;
      smoke.emitRate=profile.smokeRate*heat*smooth((fireTime-.28)/1.9);
      sparks.emitRate=profile.sparkRate*heat+(burstTime>0?95:0);
      burstTime=Math.max(0,burstTime-dt);
    }
  }
  return {configureCookingFire:configure,setFireActive,update:updateFire};
}
