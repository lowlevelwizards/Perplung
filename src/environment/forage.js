// Deterministic fruit grows on the actual bush cards. Its authoritative
// support is a non-walkable plant attachment until the ordinary pickup
// transaction moves the item into inventory. Nothing grows on bare ground.
import { randomStream } from "./generation.js";
import { surfaceAt,playableExtent } from "./terrain.js";
import { foliageLayers,foliageSurface } from "./foliage-shape.js";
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
    if(!count)continue;
    const red=count>=2&&random()<.36;
    const supportId="bush:"+ (bush.id??"camp-"+i),layers=foliageLayers(bush),phase=random()*Math.PI*2;
    for(let j=0;j<count;j++){
      const isRed=red&&j===count-1,angle=phase+j*2.399963,layer=layers[j%2?Math.max(1,layers.length-2):layers.length-1];
      const a=angle+bush.yaw-layer.t*.7,radial=.81+random()*.10,
        anchor=foliageSurface(layer,.5+Math.cos(a)*radial*.5,.5+Math.sin(a)*radial*.5);
      const dx=anchor.x-bush.x,dz=anchor.z-bush.z,length=Math.hypot(dx,dz)||1,nx=dx/length,nz=dz/length;
      const size=Math.min(.40,Math.max(.28,bush.width*(.16+random()*.035)))*.85*(isRed?.72:1);
      const x=anchor.x+nx*size*berryShape.stemZ,z=anchor.z+nz*size*berryShape.stemZ,
        surfaceY=anchor.y-size*(berryShape.stemY-berryShape.bottom)-.025;
      if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-.2||surfaceY<surfaceAt(x,z).y+.08)continue;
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
      (isRed?unripe:berries).push(p);
    }
  }
  layout.placements.berry=berries;layout.placements.unripeBerry=unripe;
  layout.items.push(...berries.map(({habitat,...b})=>b));return layout;
}
