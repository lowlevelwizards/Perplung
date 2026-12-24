import { clamp, smooth } from "../math.js";

// One cosmetic contact solver for grass, bushes and future soft plants.
// Spatial buckets are built once. Only nearby plants and recovering plants
// are visited each frame; no collider bodies, server state or bone animation.
export function plantContacts(plants){
  const cell=2,buckets=new Map(),active=new Set(),dirty=new Set();
  const key=(x,z)=>x+":"+z;
  for(const p of plants){
    const radius=p.contactRadius;if(!radius)continue;
    p.pushX=p.pushZ=p.velocityX=p.velocityZ=0;
    for(let x=Math.floor((p.x-radius)/cell);x<=Math.floor((p.x+radius)/cell);x++)
      for(let z=Math.floor((p.z-radius)/cell);z<=Math.floor((p.z+radius)/cell);z++){
        const k=key(x,z);let list=buckets.get(k);if(!list)buckets.set(k,list=[]);list.push(p);
      }
  }
  return function update(dt,actors){
    dirty.clear();
    for(const p of active){p.targetX=p.targetZ=p.strength=0;}
    for(const actor of actors){
      for(const p of buckets.get(key(Math.floor(actor.x/cell),Math.floor(actor.z/cell)))??[]){
        const dx=p.x-actor.x,dz=p.z-actor.z,d=Math.hypot(dx,dz);
        if(d>=p.contactRadius)continue;
        if(!active.has(p)){active.add(p);p.targetX=p.targetZ=p.strength=0;}
        const strength=smooth(1-d/p.contactRadius);
        if(strength<=p.strength)continue;
        p.strength=strength;
        // Keep a stable direction even at the exact center.
        const x=d>.025?dx/d:p.directionX??1,z=d>.025?dz/d:p.directionZ??0;
        p.directionX=x;p.directionZ=z;p.targetX=x*strength;p.targetZ=z*strength;
      }
    }
    // Stable spring integration with a capped timestep; a tiny overshoot
    // reads as rustle rather than rigid rotation. Roots never move.
    const steps=Math.max(1,Math.ceil(dt/.016)),h=dt/steps;
    for(const p of active){
      const oldX=p.pushX,oldZ=p.pushZ,frequency=p.contactFrequency??14,damping=p.contactDamping??.83;
      for(let i=0;i<steps;i++){
        p.velocityX+=(frequency*frequency*(p.targetX-p.pushX)-2*damping*frequency*p.velocityX)*h;
        p.velocityZ+=(frequency*frequency*(p.targetZ-p.pushZ)-2*damping*frequency*p.velocityZ)*h;
        p.pushX=clamp(p.pushX+p.velocityX*h,-1.1,1.1);
        p.pushZ=clamp(p.pushZ+p.velocityZ*h,-1.1,1.1);
      }
      if(!p.strength&&Math.hypot(p.pushX,p.pushZ,p.velocityX*.15,p.velocityZ*.15)<.002){
        p.pushX=p.pushZ=p.velocityX=p.velocityZ=0;active.delete(p);
      }
      if(Math.abs(oldX-p.pushX)+Math.abs(oldZ-p.pushZ)>1e-6)dirty.add(p);
    }
    return dirty;
  };
}
