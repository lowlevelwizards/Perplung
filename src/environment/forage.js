// Deterministic fruit grows on the actual bush cards. Its authoritative
// support is a non-walkable plant attachment until the ordinary pickup
// transaction moves the item into inventory. Nothing grows on bare ground.
import { randomStream } from "./generation.js";
import { surfaceAt,playableExtent } from "./terrain.js";
import { foliageLayers,foliageSurface,isBlackberryBush } from "./foliage-shape.js";
import { berryShape } from "../game/catalog.js";
import { pickupReachable } from "../game/item-surfaces.js";
import { indexHulls,nearbyHulls,around } from "../game/spatial.js";
import { hullContains,bodyRadius } from "../game/collision.js";

export function addForage(layout){
  const berries=[],unripe=[],hulls=indexHulls(layout.solidHulls);
  for(const [i,bush] of layout.bushes.entries()){
    const random=randomStream((bush.seed^layout.seed^0xaa3207)>>>0);
    // The entire visible crop (including an occasional red accent) is
    // capped at three. Most bushes have no fruit or a single cluster.
    const roll=random(),count=roll<.65?0:roll<.91?1:roll<.985?2:3;
    const supportId="bush:"+ (bush.id??"camp-"+i);
    bush.supportId=supportId;
    if(!isBlackberryBush(bush)||!count)continue;
    const crop=fruitSockets(bush,count,random,hulls);
    berries.push(...crop.berries);unripe.push(...crop.unripe);
  }
  layout.placements.berry=berries;layout.placements.unripeBerry=unripe;
  layout.items.push(...berries.map(({habitat,...b})=>b));return layout;
}

// Empty brambles have the same physical socket rules as their initial crop.
function fruitSockets(bush,count,random,hulls){
  const supportId=bush.supportId;
  const berries=[],unripe=[];
  const red=count>=2&&random()<.36;
  const layers=foliageLayers(bush),phase=random()*Math.PI*2,sockets=[];
  for(let j=0;j<count;j++){
    const isRed=red&&j===count-1,angle=phase+j*2.399963,
      size=Math.min(.40,Math.max(.28,bush.width*(.16+random()*.035)))*.85*(isRed?.72:1);
    // A straight upright stalk needs a little more space below its
    // attachment. Favor the perimeter of the top card, then move
    // inward/up only where necessary to avoid a berry in the soil.
    const radial=.86+random()*.10;
    let anchor=null,best=-Infinity;
    for(const layer of layers.slice(-2))for(const offset of [0,.36,-.36,.75,-.75])for(const r of [radial,.79,.65,.52]){
      const a=angle+offset+bush.yaw-layer.t*.7,p=foliageSurface(layer,.5+Math.cos(a)*r*.5,.5+Math.sin(a)*r*.5);
      const room=p.y-size*(berryShape.stemY-berryShape.bottom)-.012-surfaceAt(p.x,p.z).y;
      if(room<.045||sockets.some(s=>Math.hypot(s.x-p.x,s.z-p.z)<size*.88))continue;
      // Find the most exposed viable tip, not a fruit lost inside the
      // foliage. Leave the seeded azimuth as the preferred direction.
      const score=Math.hypot(p.x-bush.x,p.z-bush.z)/Math.max(bush.width,bush.depth)*2+.28*room/bush.height-.09*Math.abs(offset);
      if(score>best){best=score;anchor=p;}
    }
    if(!anchor)continue;
    const x=anchor.x,z=anchor.z,nx=x-bush.x,nz=z-bush.z,
      surfaceY=anchor.y-size*(berryShape.stemY-berryShape.bottom)-.012;
    if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-.2)continue;
    const p={id:"berry:"+supportId.slice(5)+":"+j,kind:"berry",x,z,surfaceY,supportId,scale:[size,size,size],
      rotation:[0,Math.atan2(-nx,-nz),0],burial:0,habitat:"bushFruit",color:"#ffffff"};
    // The plant is passable but adjacent solid props are not. Require a
    // reachable outside stance and leave unreachable branches bare.
    const reachable=[.35,.52,.67].some(d=>Array.from({length:8},(_,k)=>angle+k*Math.PI/4).some(a=>{
      const sx=x+Math.cos(a)*d,sz=z+Math.sin(a)*d;
      if(nearbyHulls(hulls,around(sx,sz,bodyRadius)).some(h=>hullContains(h,sx,sz,bodyRadius)))return false;
      return pickupReachable({x:sx,z:sz,y:surfaceAt(sx,sz).y},p,hulls);
    }));
    if(!reachable)continue;
    sockets.push(anchor);(isRed?unripe:berries).push(p);
  }
  return {berries,unripe};
}
export function dormantBerryTemplates(layout){
  const occupied=new Set([...layout.placements.berry,...layout.placements.unripeBerry].map(p=>p.supportId)),hulls=indexHulls(layout.solidHulls),rows=[];
  for(const bush of layout.bushes){
    if(!isBlackberryBush(bush)||occupied.has(bush.supportId))continue;
    const random=randomStream((bush.seed^layout.seed^0x754ea7)>>>0);
    const crop=fruitSockets(bush,1,random,hulls);
    for(const {habitat,...p} of crop.berries)rows.push(p);
  }
  return rows;
}
