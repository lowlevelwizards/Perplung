import { clamp, smooth } from "../math.js";

// One cosmetic contact solver for grass, bushes and future soft plants.
// Spatial buckets are built once. Only nearby plants and recovering plants
// are visited each frame; no collider bodies, server state or bone animation.
export function plantContacts(plants){
  const cell=2,buckets=new Map(),active=new Set(),contacted=new Set(),dirty=new Set(),previous=[],membership=new WeakMap();
  const key=(x,z)=>x+":"+z;
  function add(rows){for(const p of rows){
    const radius=p.contactRadius;if(!radius||membership.has(p))continue;
    const keys=[];membership.set(p,keys);
    p.pushX=p.pushZ=p.velocityX=p.velocityZ=p.targetX=p.targetZ=p.strength=0;
    for(let x=Math.floor((p.x-radius)/cell);x<=Math.floor((p.x+radius)/cell);x++)
      for(let z=Math.floor((p.z-radius)/cell);z<=Math.floor((p.z+radius)/cell);z++){
        const k=key(x,z);let list=buckets.get(k);if(!list)buckets.set(k,list=[]);list.push(p);keys.push(k);
      }
  }previous.length=0;}
  function remove(rows){for(const p of rows){
    for(const k of membership.get(p)??[]){const list=buckets.get(k),i=list.indexOf(p);if(i>=0)list.splice(i,1);if(!list.length)buckets.delete(k);}
    membership.delete(p);active.delete(p);contacted.delete(p);dirty.delete(p);
  }previous.length=0;}
  add(plants);
  function update(dt,actors){
    dirty.clear();
    let moved=previous.length!==actors.length*5;
    for(let i=0;!moved&&i<actors.length;i++)moved=previous[i*5]!==actors[i].x||previous[i*5+1]!==actors[i].z||previous[i*5+2]!==actors[i].y||previous[i*5+3]!==actors[i].strength||previous[i*5+4]!==actors[i].radiusScale;
    if(moved){
      previous.length=actors.length*5;
      for(const p of contacted){p.targetX=p.targetZ=p.strength=0;active.add(p);}
      contacted.clear();
      for(let i=0;i<actors.length;i++){
        const actor=actors[i];previous[i*5]=actor.x;previous[i*5+1]=actor.z;previous[i*5+2]=actor.y;previous[i*5+3]=actor.strength;previous[i*5+4]=actor.radiusScale;
        for(const p of buckets.get(key(Math.floor(actor.x/cell),Math.floor(actor.z/cell)))??[]){
          const dx=p.x-actor.x,dz=p.z-actor.z,squared=dx*dx+dz*dz;
          const radius=p.contactRadius*(actor.radiusScale??1);
          if(squared>=radius*radius)continue;
          const dy=actor.y==null||p.displayY==null?0:actor.y-p.displayY;
          // Feet must intersect the foliage's vertical extent; a player
          // on a rock no longer bends unrelated grass several feet below.
          const vertical=1-smooth((dy-(p.height??.32)+.04)/.18);
          if(dy<-.65||vertical<=0)continue;
          const d=Math.sqrt(squared),strength=smooth(1-d/radius)*vertical*(actor.strength??1);
          if(strength<=p.strength)continue;
          contacted.add(p);active.add(p);p.strength=strength;
          // Keep a stable direction even at the exact center.
          const x=d>.025?dx/d:p.directionX??1,z=d>.025?dz/d:p.directionZ??0;
          p.directionX=x;p.directionZ=z;p.targetX=x*strength;p.targetZ=z*strength;
        }
      }
    }
    if(!active.size)return dirty;
    // Stable spring integration with a capped timestep; a tiny overshoot
    // reads as rustle rather than rigid rotation. Roots never move.
    const steps=Math.max(1,Math.ceil(dt/.016)),h=dt/steps;
    for(const p of active){
      const oldX=p.pushX,oldZ=p.pushZ,frequency=(!p.strength?p.contactRecoveryFrequency:null)??p.contactFrequency??14,damping=p.contactDamping??.83;
      for(let i=0;i<steps;i++){
        p.velocityX+=(frequency*frequency*(p.targetX-p.pushX)-2*damping*frequency*p.velocityX)*h;
        p.velocityZ+=(frequency*frequency*(p.targetZ-p.pushZ)-2*damping*frequency*p.velocityZ)*h;
        p.pushX=clamp(p.pushX+p.velocityX*h,-1.1,1.1);
        p.pushZ=clamp(p.pushZ+p.velocityZ*h,-1.1,1.1);
      }
      if(Math.hypot(p.pushX-p.targetX,p.pushZ-p.targetZ,p.velocityX*.15,p.velocityZ*.15)<.002){
        p.pushX=p.targetX;p.pushZ=p.targetZ;p.velocityX=p.velocityZ=0;active.delete(p);
      }
      if(Math.abs(oldX-p.pushX)+Math.abs(oldZ-p.pushZ)>1e-6)dirty.add(p);
    }
    return dirty;
  };
  update.add=add;update.remove=remove;return update;
}
