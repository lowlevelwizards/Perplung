// Select an ordinary reachable feeding opportunity from the resident's
// actual habitat, rather than assuming the first bird lives at camp.
import {createMotion} from "../src/game/motor.js";
import {planItemDrop} from "../src/game/items.js";
import {resolveItemSurface} from "../src/game/item-surfaces.js";
import {distance} from "../src/game/wildlife/common.js";
import {layoutForWorld} from "../src/game/world.js";
export function feedingFixture(w,p,f,berry){
  const hulls=layoutForWorld(w).solidHulls,here=f.nodes[f.node];
  const ground=f.groundNodes.slice().sort((a,b)=>distance(f.nodes[a],here)-distance(f.nodes[b],here));
  for(const n of ground){
    const g=f.nodes[n];if(!f.links[n].length)continue;
    for(let k=0;k<8;k++){
      const a=k*Math.PI/4,req={x:g.x+Math.cos(a)*.45,z:g.z+Math.sin(a)*.45,supportId:"ground"};
      for(const r of [1.8,2.2,2.6])for(const turn of [0,.65,-.65]){
        const x=req.x+Math.cos(a+turn)*r,z=req.z+Math.sin(a+turn)*r;
        const stand=resolveItemSurface(hulls,{x,z,supportId:"ground"},"rod");
        if(stand?.supportId!=="ground")continue;
        const motion=createMotion(x,z,Math.atan2(x-req.x,z-req.z));
        const plan=planItemDrop(w,[berry.id],motion.position,motion.yaw,req,hulls);
        if(!plan||plan.point.supportId!=="ground"||distance(plan.point,g)>.85||distance(plan.point,motion.position)<1.15)continue;
        f.node=n;f.serial++;f.action={kind:"peck",from:n,to:n,startTick:w.tick,endTick:w.tick+180};f.roamTarget=null;
        p.motion=motion;return req;
      }
    }
  }
  throw Error("No physically reachable food offering");
}
