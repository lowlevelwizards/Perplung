// Seeded fixed sites. Repair is a shared state change, never a new prop
// placement; no free-building command or growing population of firepits.
import { randomStream } from "./generation.js";
import { terrainHeight,terrainSlope,clearOfTrails,clearOfWater,trailSegments,playableExtent } from "./terrain.js";
import { bushRadius } from "./ecology.js";
import { hullContains } from "../game/collision.js";

export const ringSlots=8;
export const campsiteSpacing=12;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const bands=[[10,19,0,2],[16,27,1,4],[23,35,2,5],[29,43,4,7],[35,53,5,8]];
export function addCampsites(layout){
  const random=randomStream((layout.seed^0x8ca515e)>>>0),sites=[];
  const candidates=[];
  for(const {a,b,width} of trailSegments){
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
    for(const t of [.22,.48,.74])for(const side of [-1,1])for(const gap of [2.1,3.5,5]){
      const d=width+gap,x=a[0]+dx*t+dz/len*d*side,z=a[1]+dz*t-dx/len*d*side;
      if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-2||!clearOfTrails(x,z,1.18)||!clearOfWater(x,z,1.65)||Math.hypot(...terrainSlope(x,z))>.12)continue;
      const y=terrainHeight(x,z);
      if([-1,1].some(i=>Math.abs(terrainHeight(x+i*.8,z)-y)>.10||Math.abs(terrainHeight(x,z+i*.8)-y)>.10))continue;
      const p={x,z,y,rank:random()};
      if(layout.solidHulls.some(h=>hullContains(h,x,z,1.48))||layout.bushes.some(q=>distance(p,q)<bushRadius(q)+1.22)||
        layout.items.some(q=>distance(p,q)<1.1)||layout.landmarks.some(q=>distance(p,q)<q.radius+1.5))continue;
      candidates.push(p);
    }
  }
  for(let i=0;i<bands.length;i++){
    const [min,max,lo,hi]=bands[i],middle=(min+max)*.5;
    const p=candidates.filter(p=>Math.hypot(p.x,p.z)>=min&&Math.hypot(p.x,p.z)<=max&&
      sites.every(s=>distance(p,s)>=campsiteSpacing)&&Math.hypot(p.x,p.z)>=campsiteSpacing)
      .sort((a,b)=>Math.abs(Math.hypot(a.x,a.z)-middle)-Math.abs(Math.hypot(b.x,b.z)-middle)+a.rank-b.rank)[0];
    if(!p)continue;
    const missing=lo+Math.floor(random()*(hi-lo+1)),slots=Array(ringSlots).fill(true);
    const order=Array.from({length:ringSlots},(_,j)=>j);
    for(let j=order.length-1;j>0;j--){const k=Math.floor(random()*(j+1));[order[j],order[k]]=[order[k],order[j]];}
    for(let j=0;j<missing;j++)slots[order[j]]=null;
    sites.push({id:"campfire-"+(i+1),x:p.x,z:p.z,y:p.y+.005,stones:slots});
  }
  // Keep the pit itself bare, without changing any terrain or resource IDs.
  layout.campsites=sites;
  layout.grass.tufts=layout.grass.tufts.filter(g=>g.rootY!=null||sites.every(s=>distance(g,s)>1.02));
  layout.grass.contacts=layout.grass.contacts.filter(([x,z])=>sites.every(s=>distance({x,z},s)>1.02));
  return layout;
}
