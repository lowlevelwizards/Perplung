import { createSpatialIndex,around } from "../game/spatial.js";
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

// One shared spatial reservation grid for authored and habitat scatter.
export function footprintIndex(occupied){
  const index=createSpatialIndex(3);
  function add(p){index.set(p,p,around(p[0],p[1],p[2]));}
  for(const p of occupied)add(p);
  return {near:(x,z,r)=>index.query(around(x,z,r)),reserve(p){occupied.push(p);add(p);}};
}
export function createAnchorSampler(random, occupied, allowed = ()=>true,separation=0) {
  const footprints=footprintIndex(occupied);
  return (min, max, radius, near = null,gap=[.13,1.20]) => {
    if (max < min) return null;
    for (let attempt = 0; attempt < (near?90:60); attempt++) {
      const [dx,dz] = sampleAnnulus(random, near ? near.radius+radius+gap[0] : min,
        near ? near.radius+radius+gap[1] : max);
      const x=dx+(near?.x??0),z=dz+(near?.z??0);
      if(near&&(Math.hypot(x,z)<min||Math.hypot(x,z)>max))continue;
      if (!allowed(x,z,radius)||footprints.near(x,z,radius+separation).some(([px,pz,r]) => (x-px)**2 + (z-pz)**2 < (r+radius+separation)**2)) continue;
      footprints.reserve([x,z,radius]);
      return [x,z];
    }
    return null;
  };
}
