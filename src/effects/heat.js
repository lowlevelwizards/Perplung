import { fireColor } from "./particles.js";

export function createHeat(scene, fireParticles, water, registerAmbient) {
  // Heat is a visual preview parameter, independent of fuel and liquid quantity.
  let heat = 0, steamActive = false, bubbleClock = 0, wasVisible = false;
  const steam = fireParticles("water steam", 24, 0, 0.10, 0, [0.8, 1.6],
    [[-0.08, 0.32, -0.08], [0.08, 0.58, 0.08]]);
  steam.addSizeGradient(0, 0.08, 0.13);
  steam.addSizeGradient(1, 0.24, 0.38);
  steam.addColorGradient(0, fireColor("#E8F1F2", 0));
  steam.addColorGradient(0.2, fireColor("#E8F1F2", 0.28));
  steam.addColorGradient(1, fireColor("#DDE8EA", 0));

  registerAmbient?.(steam);
  // A small reusable pool: a rising bubble becomes a surface ripple.
  let bubblePool=[];
  function ensureBubblePool(){
    if(bubblePool.length)return;
    const firstBubble = BABYLON.MeshBuilder.CreateSphere("water bubble 0", {diameter: 1, segments: 6}, scene);
    const firstRipple = BABYLON.MeshBuilder.CreateTorus("water ripple 0", {diameter: 1, thickness: 0.045, tessellation: 16}, scene);
    bubblePool = Array.from({length: 12}, (_, i) => {
      // Share geometry; each pair retains independent transforms and opacity.
      const bubble = i === 0 ? firstBubble : firstBubble.clone("water bubble " + i, null, true);
      const ripple = i === 0 ? firstRipple : firstRipple.clone("water ripple " + i, null, true);
      const mat = new BABYLON.StandardMaterial("bubble sheen " + i, scene);
      mat.disableLighting = true;
      mat.emissiveColor = BABYLON.Color3.FromHexString("#C7E0E4");
      mat.alpha = 0.35;
      bubble.material = ripple.material = mat;
      bubble.setEnabled(false);
      ripple.setEnabled(false);
      return {bubble, ripple, mat, age: 2, x: 0, z: 0, size: 0.05};
    });

  }
  function update({ dt, target: heatTarget, visible }) {
    heat += (heatTarget - heat) * (1 - Math.exp(-dt * 3));
    const active = visible && heat > 0.03;
    if (active !== steamActive) {
      steamActive = active;
      if (active) steam.start();
      else { steam.stop(); steam.reset(); }
    }
    if (!visible) {
      // Clear the pool once on exit, then do no mesh work while the pot is hidden.
      if (wasVisible) {
        for (const b of bubblePool) {
          b.age = 2;
          b.bubble.setEnabled(false);
          b.ripple.setEnabled(false);
        }
        bubbleClock = 0;
      }
      wasVisible = false;
      return;
    }
    wasVisible = true;
    if (active) {
      water.computeWorldMatrix(true);
      steam.emitter.copyFrom(water.getAbsolutePosition());
      steam.emitRate = Math.max(0, heat - 0.25) * 3;
    }
    const radius = water.scaling.x;
    const rate = Math.max(0, heat - 1) * 4;
    if (visible && rate > 0.05) {
      bubbleClock += dt * rate;
      if (bubbleClock >= 1) {
        bubbleClock -= 1;
        ensureBubblePool();
        const b = bubblePool.find(b => b.age >= 1);
        if (b) {
          const angle = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * Math.max(0, radius - 0.12);
          b.x = Math.cos(angle) * r; b.z = Math.sin(angle) * r;
          b.size = 0.035 + Math.random() * 0.035;
          b.age = 0;
        }
      }
    } else bubbleClock = 0;
    for (const b of bubblePool) {
      if (b.age >= 1 && !b.bubble.isEnabled() && !b.ripple.isEnabled()) continue;
      b.age += dt * (0.8 + heat * 0.25);
      const rising = b.age < 0.45, rippling = b.age >= 0.45 && b.age < 1;
      if (rising !== b.bubble.isEnabled()) b.bubble.setEnabled(rising);
      if (rippling !== b.ripple.isEnabled()) b.ripple.setEnabled(rippling);
      if (b.age >= 1) continue;
      b.bubble.parent = b.ripple.parent = water.parent;
      if (rising) {
        b.bubble.position.set(b.x, water.position.y - 0.025 + b.age * 0.10, b.z);
        b.bubble.scaling.setAll(b.size);
        b.mat.alpha = 0.42;
      } else {
        const t = (b.age - 0.45) / 0.55;
        b.ripple.position.set(b.x, water.position.y + 0.003, b.z);
        b.ripple.scaling.setAll(b.size * (1 + t * 1.8));
        b.mat.alpha = 0.35 * (1 - t);
      }
    }
  }
  return { update };
}
