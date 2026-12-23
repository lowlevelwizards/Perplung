import { fireColor } from "./particles.js";

export function createFire(scene, composition, { circle, fireParticles }) {
  const campfire = composition.root;
  const cookingInterior = composition.cooking.interior;
  const flame = fireParticles("flame circles", 96, 0.36, 0.17, 58, [0.55, 0.90],
    [[-0.12, 0.75, -0.12], [0.12, 1.04, 0.12]]);
  flame.addSizeGradient(0, 0.38, 0.52);
  flame.addSizeGradient(0.55, 0.21, 0.32);
  flame.addSizeGradient(1, 0.06, 0.10);
  flame.addColorGradient(0, fireColor("#FFF2A3", 0.95), fireColor("#FFD46A", 0.92));
  flame.addColorGradient(0.5, fireColor("#FFAB39", 0.92), fireColor("#FF8427", 0.85));
  flame.addColorGradient(0.85, fireColor("#F66B26", 0.5));
  flame.addColorGradient(1, fireColor("#E94C1B", 0));

  const smoke = fireParticles("drifting smoke circles", 32, 0.88, 0.10, 9, [1.5, 2.4],
    [[0.12, 0.43, -0.12], [0.31, 0.68, 0.12]]);
  smoke.addSizeGradient(0, 0.15, 0.26);
  smoke.addSizeGradient(0.48, 0.26, 0.43);
  smoke.addSizeGradient(1, 0.42, 0.61);
  smoke.addColorGradient(0, fireColor("#494440", 0));
  smoke.addColorGradient(0.18, fireColor("#494440", 0.48), fireColor("#77706A", 0.34));
  smoke.addColorGradient(0.6, fireColor("#928B83", 0.26), fireColor("#595651", 0.32));
  smoke.addColorGradient(1, fireColor("#A49C94", 0));

  const sparks = fireParticles("rising ember sparks", 24, 0.43, 0.14, 8, [1.0, 1.8],
    [[-0.21, 0.95, -0.19], [0.25, 1.4, 0.19]]);
  sparks.addSizeGradient(0, 0.032, 0.065);
  sparks.addSizeGradient(1, 0.012, 0.026);
  sparks.addColorGradient(0, fireColor("#FFD16D", 1), fireColor("#FF9B39", 1));
  sparks.addColorGradient(0.55, fireColor("#FF7B25", 0.85));
  sparks.addColorGradient(1, fireColor("#E95A21", 0));
  const fireSystems = [flame, smoke, sparks];
  const glow = BABYLON.MeshBuilder.CreatePlane("base glow", { size: 0.92 }, scene);
  glow.parent = campfire;
  glow.position.y = 0.30;
  glow.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
  glow.isPickable = false;
  const glowMaterial = new BABYLON.StandardMaterial("base glow", scene);
  glowMaterial.disableLighting = true;
  glowMaterial.diffuseColor = BABYLON.Color3.Black();
  glowMaterial.emissiveColor = BABYLON.Color3.FromHexString("#FF9B39");
  glowMaterial.opacityTexture = circle;
  glowMaterial.alphaMode = BABYLON.Engine.ALPHA_ADD;
  glowMaterial.backFaceCulling = false;
  glowMaterial.alpha = 0.12;
  glow.material = glowMaterial;

  const firelight = new BABYLON.PointLight("firelight",
    new BABYLON.Vector3(0, campfire.position.y + 0.48, 0), scene);
  // One explicit receiver list; the iron cavity receives only studio lighting.
  firelight.includedOnlyMeshes = campfire.getChildMeshes().filter(mesh => mesh !== cookingInterior && mesh !== glow);
  firelight.diffuse = BABYLON.Color3.FromHexString("#FFAA53");
  firelight.specular = BABYLON.Color3.FromHexString("#FFAA53");
  firelight.range = 2.1;
  firelight.intensity = 0.85;
  glow.setEnabled(false);
  firelight.setEnabled(false);

  let potOn = false, fireActive = false, fireTime = 0;
  // Keep the same emitters; redirect births around the pot when present.
  const openEmission = fireSystems.map(system => ({ position: system.startPositionFunction, direction: system.startDirectionFunction }));
  const openFlameUpdate = flame.updateFunction;
  const openFlameLifetime = [flame.minLifeTime, flame.maxLifeTime];
  const flamePaths = new WeakMap();
  flame.updateFunction = function(particles) {
    openFlameUpdate.call(flame, particles);
    if (!potOn) { for (const p of particles) p.scale.set(1, 1); return; }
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
      p.position.set(Math.cos(path.angle) * r, campfire.position.y + 0.24 + 0.12 * outward + 0.64 * rise, Math.sin(path.angle) * r);
      p.scale.set(0.65, 0.65);
    }
  };
  function configureCookingFire(enabled) {
    potOn = enabled;
    fireSystems.forEach((system, index) => {
      system.reset();
      system.startPositionFunction = potOn ? (world, result, particle, local) => {
        const angle = Math.random() * Math.PI * 2;
        const radius = (index === 0 ? 0.10 : 0.78) + Math.random() * 0.09;
        const height = campfire.position.y + (index === 0 ? 0.24 : index === 1 ? 0.94 : 0.55);
        result.set(Math.cos(angle) * radius, height, Math.sin(angle) * radius);
      } : openEmission[index].position;
      system.startDirectionFunction = potOn ? (world, result, particle, local) => {
        const x = particle.position.x, z = particle.position.z;
        const radius = Math.hypot(x, z) || 1;
        const outward = index === 0 ? 0.14 : index === 1 ? 0.28 : 0.38;
        result.set(x / radius * outward, index === 0 ? 0.85 : index === 1 ? 0.56 : 1.22, z / radius * outward);
      } : openEmission[index].direction;
    });
    // Keep the glow below the vessel, rather than projecting through its opening.
    composition.setCookingWood(potOn);
    flame.minLifeTime = potOn ? 0.85 : openFlameLifetime[0];
    flame.maxLifeTime = potOn ? 1.25 : openFlameLifetime[1];
    smoke.emitRate = potOn ? 5 : 9;
    sparks.emitRate = potOn ? 4 : 8;
    firelight.diffuse = BABYLON.Color3.FromHexString(potOn ? "#FF862F" : "#FFAA53");
    firelight.specular = firelight.diffuse.clone();
    firelight.position.y = campfire.position.y + (potOn ? 0.23 : 0.48);
    glow.position.y = potOn ? 0.18 : 0.30;
    glowMaterial.alpha = potOn ? 0.07 : 0.12;
  }
  function setFireActive(active) {
    if (active === fireActive) return;
    fireActive = active;
    glow.setEnabled(active);
    firelight.setEnabled(active);
    for (const system of fireSystems) {
      if (active) system.start();
      else {
        system.stop();
        system.reset();
      }
    }
  }
  function updateFire(dt) {
    if (!fireActive) return;
    fireTime += dt;
    const pulse = 1 + 0.14 * Math.sin(fireTime * 9) + 0.08 * Math.sin(fireTime * 23);
    firelight.intensity = (potOn ? 2.4 : 0.85) * pulse;
    glowMaterial.alpha = (potOn ? 0.07 : 0.12) * pulse;
    glow.scaling.set(pulse, pulse, pulse);
    flame.emitRate = (potOn ? 19 : 58) * pulse;
  }
  return { configureCookingFire, setFireActive, update: updateFire };
}
