// Seeded nests use existing, physically checked bird contacts; adding one
// must not change any contact index, flight, habitat or old food job.
import {stepsTo,distance,quietLinkClear} from "./common.js";
import {around} from "../spatial.js";
import {daySettings,tickRate} from "../day-clock.js";

const dist3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
function trunkGap(h,p){
  let gap=Infinity;
  for(const l of h.limbs.query(around(p.x,p.z,.95))){
    if(l.supportId!==p.supportId||l.limb!==-1)continue;
    const dx=l.b.x-l.a.x,dy=l.b.y-l.a.y,dz=l.b.z-l.a.z,d=dx*dx+dy*dy+dz*dz,
      t=d?Math.max(0,Math.min(1,((p.x-l.a.x)*dx+(p.y-l.a.y)*dy+(p.z-l.a.z)*dz)/d)):0;
    gap=Math.min(gap,Math.hypot(p.x-l.a.x-t*dx,p.y-l.a.y-t*dy,p.z-l.a.z-t*dz)-l.radius);
  }
  return gap;
}
export function assignRoosts(birds,h){
  const sites=[],trees=new Set();
  for(const f of birds){
    const radius=f.size*.65,candidates=f.nodes.map((p,i)=>({p,i})).filter(({p,i})=>p.branch!=null&&f.links[i].length&&
      (p.habitat??0)>=0&&!p.escapeOnly&&p.above>=.8&&p.above<=3.6);
    const score=({p})=>Math.abs(p.above-1.95)*.55+distance(f.home,p)*.18+(p.habitat??0)*1.15;
    const nests=candidates.map(c=>({...c,gap:trunkGap(h,c.p)})).filter(({p,gap})=>
      p.branchRadius>=.055&&gap>=-.03&&gap<=radius+.30&&!trees.has(p.supportId)&&sites.every(q=>distance(p,q)>=4.5));
    nests.sort((a,b)=>score(a)-score(b)+Math.abs(a.gap-radius*.62)-Math.abs(b.gap-radius*.62));
    const nest=nests[0],target=nest??candidates.sort((a,b)=>score(a)-score(b))[0];
    f.roostNode=target?.i??f.airNodes[0]??f.node;
    f.roostSteps=stepsTo(f,(_p,i)=>i===f.roostNode);
    f.nest=nest?{node:nest.i,radius,yaw:nest.p.perchYaw??0}:null;
    if(nest){sites.push(nest.p);trees.add(nest.p.supportId);}
  }
}
export function roostHours(f){
  const dusk={robin:19.50,blueTit:19.85,blackbird:20.05}[f.variant]??19.8,
    dawn={robin:5.55,blueTit:5.80,blackbird:5.70}[f.variant]??5.8,
    offset=(f.size-.40)*.42;
  return {dusk:dusk+offset,dawn:dawn+offset};
}
export function roostTime(f,hour){const {dusk,dawn}=roostHours(f);return hour>=dusk||hour<dawn;}
export function secondsUntilDawn(f,hour){
  const {dawn}=roostHours(f);return Math.max(1,((dawn-hour+24)%24)/24*daySettings.durationSeconds+1/tickRate);
}
export function roostLink(f,birds,players,rules){
  const steps=f.roostSteps;if(!steps||steps[f.node]<=0)return null;
  let best=null,value=Infinity;
  for(const l of f.links[f.node]){
    if(steps[l.to]<0||steps[l.to]>=steps[f.node]||!quietLinkClear(f,l,players,rules))continue;
    const p=f.nodes[l.to];
    if(birds.some(o=>o!==f&&dist3(p,o.nodes[o.action.to])<.38))continue;
    const score=steps[l.to]*12+dist3(p,f.nodes[f.node])*.30;
    if(score<value){best=l;value=score;}
  }
  if(best||!f.livingHabitat)return best;
  // Regional residents may meet head-on at a branch junction or on
  // someone else's nesting contact. Yield once to a real nearby contact
  // instead of two birds waiting forever for each other to move.
  const blocking=birds.some(o=>o!==f&&o.action.kind!=="roost"&&o.roostSteps?.[o.node]>0&&
    o.links[o.node].some(l=>l.to===f.node&&o.roostSteps[l.to]>=0&&o.roostSteps[l.to]<o.roostSteps[o.node]));
  if(!blocking)return null;
  for(const l of f.links[f.node]){
    const p=f.nodes[l.to];
    if(steps[l.to]<0||!quietLinkClear(f,l,players,rules)||birds.some(o=>o!==f&&(dist3(p,o.nodes[o.action.to])<.38||o.roostNode===l.to)))continue;
    const score=steps[l.to]*12+dist3(p,f.nodes[f.node])*.30+(p.supportId==="ground"?3:0);
    if(score<value){best=l;value=score;}
  }
  return best;
}
