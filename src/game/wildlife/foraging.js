// The frog targets a real insect and reserves one short snap. A moving
// insect can escape before the bite; it never grants fabricated prey.
import {dragonflySample,consumeDragonfly,insectHabitat} from "./dragonfly.js";
import {distance,solidAt,begin} from "./common.js";
import {tickRate} from "../day-clock.js";
const reach=.66;
function clear(h,from,to){
  if(!h)return true;
  for(let i=1;i<5;i++){
    const t=i/5,p={x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t,z:from.z+(to.z-from.z)*t,supportId:from.supportId};
    if(solidAt(h.hulls,p,.035,.035))return false;
  }
  return true;
}
function reachable(f,p,h){
  const here=f.nodes[f.node],from={...here,y:here.y+f.size*.70*.29},d=distance(here,p);
  return d>=.19&&d<=reach&&p.y>=here.y+.025&&p.y<=here.y+.44&&clear(h,from,p);
}
export function startInsectHunt(state,f,layout){
  if((f.huntUntil??0)>state.tick||f.nodes[f.node].wet)return false;
  const h=layout?insectHabitat(layout):null;
  let best=null,d=Infinity;
  for(const insect of Object.values(state.wildlife??{})){
    if(insect.species!=="dragonfly"||!["hover","perch"].includes(insect.action.kind))continue;
    if(distance(f.nodes[f.node],insect.nodes[insect.node])>reach+.1)continue;
    const p=dragonflySample(insect,state.tick);
    if(!reachable(f,p,h))continue;
    const dx=distance(f.nodes[f.node],p);
    if(dx<d){best={id:insect.id,target:{x:p.x,y:p.y,z:p.z}};d=dx;}
  }
  if(!best)return false;
  f.hunt={...best,strikeTick:state.tick+Math.round(.38*tickRate),tried:false};
  f.huntUntil=state.tick+tickRate*18;
  begin(f,"snap",f.node,state.tick,.86,best.target);
  return true;
}
export function advanceInsectHunt(state,f,layout){
  const plan=f.hunt;if(!plan||plan.tried||state.tick<plan.strikeTick)return false;
  plan.tried=true;
  const insect=state.wildlife[plan.id];if(!insect||insect.action.kind==="absent")return false;
  const p=dragonflySample(insect,state.tick),h=layout?insectHabitat(layout):null;
  if(p.opacity<.9||Math.hypot(p.x-plan.target.x,p.y-plan.target.y,p.z-plan.target.z)>.19||!reachable(f,p,h))return false;
  if(consumeDragonfly(state,insect)){f.huntUntil=state.tick+tickRate*48;return true;}
  return false;
}
