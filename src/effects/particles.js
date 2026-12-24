export function fireColor(hex, alpha) {
  const color = BABYLON.Color3.FromHexString(hex);
  return new BABYLON.Color4(color.r, color.g, color.b, alpha);
}

export function createParticleFactory(scene, originY) {
  // One soft-edged circular billboard texture shared by every fire effect.
  const circleSize = 32;
  const circlePixels = new Uint8Array(circleSize * circleSize * 4);
  for (let y = 0; y < circleSize; y++) {
    for (let x = 0; x < circleSize; x++) {
      const distance = Math.hypot(x + 0.5 - circleSize / 2, y + 0.5 - circleSize / 2) / (circleSize / 2);
      const alpha = Math.max(0, Math.min(1, (1 - distance) / 0.18));
      circlePixels.set([255, 255, 255, Math.round(alpha * 255)], (y * circleSize + x) * 4);
    }
  }
  const circle = BABYLON.RawTexture.CreateRGBATexture(
    circlePixels, circleSize, circleSize, scene, false, false, BABYLON.Texture.BILINEAR_SAMPLINGMODE
  );
  circle.name = "fire particle circle";
  circle.hasAlpha = true;
  circle.wrapU = circle.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;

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

  return { circle, fireParticles };
}
