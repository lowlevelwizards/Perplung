// Fireflies reuse validated air paths and actual low vegetation contacts.
// Their populations are small regional gatherings, not particle emitters.
import {randomStream} from "../../environment/generation.js";
import {distance,stepsTo} from "./common.js";
import {habitatOf} from "./habitats.js";
import {advanceInsects,insectSample} from "./insect-flight.js";
import {spawn} from "../layout.js";
import {tickRate} from "../day-clock.js";

export const fireflyVariants=["gold"];
export const fireflyRules=Object.freeze({count:12,decisionTicks:6,awakeRange:15,stillAlarm:.12,walkAlarm:.62,runAlarm:2.3,curiosityRange:0,curiosityStop:0,hearingHeight:2,heightWeight:.55,spacing:.85});
function restingContacts(f){
  // Prefer foliage or actual grass perches. Each local region retains a
  // reachable resting contact even when its preferred one is occupied.
  const sheltered=new Set(f.nodes.filter((p,i)=>p.perched&&p.sheltered&&f.links[i].length).map(habitatOf));
  const local={...f,links:f.links.map((ls,i)=>ls.filter(l=>habitatOf(f.nodes[i])===habitatOf(f.nodes[l.to])))};
  return stepsTo(local,p=>p.perched&&(!sheltered.has(habitatOf(p))||p.sheltered));
}
export function generateFireflies(layout,existing){
  const rand=randomStream((layout.seed^0x54413c0a)>>>0),result={},sources=Object.values(existing??{}).filter(f=>f.species==="dragonfly"||f.species==="butterfly");
  const candidates=sources.filter(f=>f.habitats.length>=2&&f.nodes.filter((p,i)=>p.perched&&habitatOf(p)===0&&f.links[i].length).length>=3);
  const homes=[];
  // One gathering near the first woodland paths, then favor damp
  // waterside habitats and another woodland pocket further out.
  for(const prefer of ["butterfly","dragonfly","dragonfly","butterfly"]){
    let best=null,value=-Infinity;
    for(const f of candidates){
      const p=f.home,gap=homes.length?Math.min(...homes.map(q=>distance(p,q))):0;
      if(homes.length&&gap<6)continue;
      const score=(f.species===prefer?8:0)+(homes.length?Math.min(gap,18)-distance(p,spawn)*.18:-distance(p,spawn));
      if(score>value){best=f;value=score;}
    }
    if(!best)break;
    // Static graph aliasing is intentional: no duplicated collision
    // queries, graph generation, or routes transmitted to the clients.
    const {nodes,links,home,homeNode,habitats,habitatSteps}=best,restSteps=restingContacts(best);
    const local=nodes.map((p,i)=>({p,i})).filter(({p,i})=>p.perched&&habitatOf(p)===0&&links[i].length);
    const chosen=[];
    for(let j=0;j<3;j++){
      local.sort((a,b)=>{
        const score=({p,i})=>(restSteps[i]===0?1.0:0)+(chosen.length?Math.min(...chosen.map(n=>distance(p,nodes[n]))):0)-distance(p,home)*.15;
        return score(b)-score(a);
      });
      const {i:node}=local.shift(),id="firefly:"+best.id+":"+j,size=.105+rand()*.025;
      chosen.push(node);
      result[id]={id,species:"firefly",variant:"gold",size,nodes,links,home,homeNode,habitats,habitatSteps,restSteps,node,serial:0,yaw:rand()*Math.PI*2,calmUntil:0,roamTarget:null,
        action:{kind:"perch",from:node,to:node,startTick:0,endTick:Math.round((7+rand()*8)*tickRate)}};
    }
    homes.push(home);
  }
  return result;
}
export const fireflySample=insectSample;
export const advanceFireflies=state=>advanceInsects(state,"firefly",fireflyRules);
