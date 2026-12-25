// Independent seeded forage decorations never reroll the established
// landscape. Every berry is an ordinary collectible with a stable ID.
import { randomStream,footprintIndex } from "./generation.js";
import { surfaceAt,playableExtent,campExtent } from "./terrain.js";
import { bushRadius } from "./ecology.js";
export function addForage(layout){
  const random=randomStream((layout.seed^0xaa3207)>>>0),berries=[],brambles=[];
  const occupied=footprintIndex([...layout.solidHulls.map(h=>[h.x,h.z,h.radius]),...layout.bushes.map(b=>[b.x,b.z,bushRadius(b)]),...layout.items.map(i=>[i.x,i.z,.20]),[0,0,3]]);
  const free=(x,z,r)=>Math.max(Math.abs(x),Math.abs(z))<playableExtent-r&&surfaceAt(x,z).kind==="grass"&&occupied.near(x,z,r).every(([px,pz,pr])=>Math.hypot(x-px,z-pz)>=pr+r);
  for(const [i,b] of layout.bushes.entries()){
    if(random()>(Math.hypot(b.x,b.z)<campExtent?.37:.22))continue;
    const a=random()*Math.PI*2,d=bushRadius(b)+.19,kind="berry";
    for(let j=0;j<8;j++){
      const angle=a+j*.79,x=b.x+Math.cos(angle)*d,z=b.z+Math.sin(angle)*d;
      if(!free(x,z,.10))continue;
      const size=.18+random()*.045,p={id:"berry-"+i,kind,x,z,scale:[size,size,size],rotation:[0,random()*6.28,0],burial:.04,habitat:"bush",supportId:"ground",surfaceY:surfaceAt(x,z).y};
      berries.push(p);occupied.reserve([x,z,.13]);break;
    }
  }
  const count=14;
  for(let i=0;i<count;i++){
    for(let attempt=0;attempt<50;attempt++){
      const angle=random()*6.28,d=(i<4?4.5:12)+random()*(i<4?6:30),x=Math.cos(angle)*d,z=Math.sin(angle)*d,radius=.52+random()*.36;
      if(!free(x,z,radius+.09))continue;
      brambles.push({id:"bramble-"+i,x,z,radius,scale:[radius*2,.68+radius*.25,radius*2],rotation:[0,random()*6.28,0],burial:.015,color:"#ffffff",supportId:"ground"});
      occupied.reserve([x,z,radius+.22]);break;
    }
  }
  layout.placements.berry=berries;layout.placements.brambles=brambles;
  layout.items.push(...berries.map(({habitat,...b})=>b));
  layout.brambles=brambles;return layout;
}
