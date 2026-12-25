// Independent deterministic streams let placement and appearance evolve without rerolling a scene.
export function randomStream(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function sampleAnnulus(random, min, max) {
  const angle = random() * Math.PI * 2;
  const distance = Math.sqrt(min * min + random() * (max * max - min * min));
  return [Math.cos(angle) * distance, Math.sin(angle) * distance];
}

// The study is small: bounded startup-only rejection beats maintaining a spatial index.
export function createAnchorSampler(random, occupied, allowed = ()=>true) {
  return (min, max, radius, near = null) => {
    if (max < min) return null;
    for (let attempt = 0; attempt < (near?90:60); attempt++) {
      const [dx,dz] = sampleAnnulus(random, near ? near.radius+radius+.13 : min,
        near ? near.radius+radius+1.20 : max);
      const x=dx+(near?.x??0),z=dz+(near?.z??0);
      if(near&&(Math.hypot(x,z)<min||Math.hypot(x,z)>max))continue;
      if (!allowed(x,z,radius)||occupied.some(([px,pz,r]) => (x-px)**2 + (z-pz)**2 < (r+radius)**2)) continue;
      occupied.push([x,z,radius]);
      return [x,z];
    }
    return null;
  };
}
