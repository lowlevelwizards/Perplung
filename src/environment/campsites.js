// Permanent, discoverable destinations. Select valid courtyard clearings
// first, then a well-separated woodland gap; never stamp rings on demand.
import { randomStream } from "./generation.js";
import { terrainHeight,terrainSlope,clearOfTrails,clearOfWater,trailSegments,playableExtent,campsiteCoverage } from "./terrain.js";
import { bushRadius } from "./ecology.js";
import { hullContains,sweepContact } from "../game/collision.js";

export const ringSlots=8;
export const campsiteSpacing=26;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),home={x:0,z:0};
const countLimit=3;
export function addCampsites(layout){
  const random=randomStream((layout.seed^0x8ca515e)>>>0),sites=[],candidates=[];
  const separated=p=>distance(p,home)>=campsiteSpacing&&sites.every(s=>distance(p,s)>=campsiteSpacing);
  const dryLevel=(p,r,slope)=>clearOfWater(p.x,p.z,r)&&Math.hypot(...terrainSlope(p.x,p.z))<=slope&&
    [-1,1].every(i=>Math.abs(terrainHeight(p.x+i*.8,p.z)-p.y)<=.12&&Math.abs(terrainHeight(p.x,p.z+i*.8)-p.y)<=.12);
  function clear(p,r,bushGap,itemGap){
    return !layout.solidHulls.some(h=>hullContains(h,p.x,p.z,r))&&
      !layout.bushes.some(b=>distance(p,b)<bushRadius(b)+bushGap)&&
      !layout.items.some(i=>distance(p,i)<itemGap);
  }
  // Fieldstone and hewn sites have genuine enclosed courtyards and an
  // entrance. Preserve space for the cache and a standing interaction.
  for(const ruin of layout.landmarks.filter(r=>r.kind!=="megalithic")){
    const dx=ruin.entry.x-ruin.interior.x,dz=ruin.entry.z-ruin.interior.z,len=Math.hypot(dx,dz)||1;
    for(const [along,side] of [[0,0],[-.25,0],[.25,0],[0,.3],[0,-.3],[-.25,.35],[-.25,-.35]]){
      const x=ruin.interior.x+(dx*along+dz*side)/len,z=ruin.interior.z+(dz*along-dx*side)/len,y=terrainHeight(x,z),p={x,z,y};
      if(!separated(p)||!dryLevel(p,1.65,.19)||!clear(p,.88,.88,.90))continue;
      const approach={x:x+dx/len*1.12,z:z+dz/len*1.12};approach.y=terrainHeight(approach.x,approach.z);
      const entry={...ruin.entry,y:terrainHeight(ruin.entry.x,ruin.entry.z)};
      if(sweepContact(layout.solidHulls,entry,approach))continue;
      sites.push({...p,ruinId:ruin.id,clearing:{rx:2.55,rz:2.30,yaw:ruin.yaw}});break;
    }
  }
  // Prefer actual gaps near paths, with enough room for the entire dirt
  // clearing. The path itself stays continuous and remains a fast route.
  for(const {a,b,width} of trailSegments){
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
    for(const t of [.18,.48,.78])for(const side of [-1,1])for(const gap of [2.8,3.9,5.2,6.4]){
      const d=width+gap,x=a[0]+dx*t+dz/len*d*side,z=a[1]+dz*t-dx/len*d*side,y=terrainHeight(x,z),p={x,z,y};
      if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-3.4||!separated(p)||!clearOfTrails(x,z,1.05)||
        !dryLevel(p,3.1,.14)||!clear(p,2.22,2.15,1.05)||layout.landmarks.some(q=>distance(p,q)<q.radius+2.35))continue;
      candidates.push({...p,rank:random(),clearing:{rx:3.15,rz:2.75,yaw:Math.atan2(dx,dz)}});
    }
  }
  candidates.sort((a,b)=>Math.abs(distance(a,home)-28)-Math.abs(distance(b,home)-28)+a.rank-b.rank);
  for(const p of candidates){
    if(sites.length>=countLimit)break;
    if(separated(p))sites.push(p);
  }
  sites.sort((a,b)=>distance(a,home)-distance(b,home));
  const bands=[[0,2],[3,5],[5,8]];
  layout.campsites=sites.map((site,i)=>{
    const [lo,hi]=bands[i],missing=lo+Math.floor(random()*(hi-lo+1)),stones=Array(ringSlots).fill(true),order=Array.from({length:ringSlots},(_,j)=>j);
    for(let j=order.length-1;j>0;j--){const k=Math.floor(random()*(j+1));[order[j],order[k]]=[order[k],order[j]];}
    for(let j=0;j<missing;j++)stones[order[j]]=null;
    const {rank,...p}=site;return {...p,id:"campfire-"+(i+1),y:p.y+.005,stones};
  });
  // Reuse the same organic paint coverage for the visual mask and grass
  // exclusion. Leave a broken fringe of grass inside the soft border.
  const removed=new Set();
  layout.grass.tufts=layout.grass.tufts.filter(g=>{
    if(g.rootY!=null||!layout.campsites.some(s=>campsiteCoverage(g.x,g.z,s)>.24))return true;
    removed.add(g.x+":"+g.z);return false;
  });
  layout.grass.contacts=layout.grass.contacts.filter(([x,z])=>!removed.has(x+":"+z));
  return layout;
}
