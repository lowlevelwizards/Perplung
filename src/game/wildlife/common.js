// Shared deterministic wildlife contacts, action clock and graph distances.
import {randomStream} from "../../environment/generation.js";
import {around,nearbyHulls} from "../spatial.js";
import {hullContains} from "../collision.js";
import {tickRate} from "../day-clock.js";
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const point=(x,y,z,wet=false,supportId="ground")=>({x,y,z,wet,supportId});
const hash=(seed,id)=>{let n=seed>>>0;for(let i=0;i<id.length;i++)n=Math.imul(n^id.charCodeAt(i),16777619);return n>>>0;};
export const rngFor=(seed,f)=>randomStream(hash(seed,f.id+":"+f.serial));
export function solidAt(hulls,p,margin=.19,height=.28){
  return nearbyHulls(hulls,around(p.x,p.z,margin)).some(h=>h.id!==p.supportId&&p.y+height>h.minY&&p.y<h.maxY-.025&&hullContains(h,p.x,p.z,margin));
}
export function begin(f,kind,to,tick,seconds,face=null){
  const from=f.node,a=f.nodes[from],b=f.nodes[to],yawFrom=f.yaw;
  if(to!==from||face)f.yaw=Math.atan2(a.x-(face??b).x,a.z-(face??b).z);
  f.serial++;f.action={kind,from,to,yawFrom,startTick:tick,endTick:tick+Math.max(1,Math.round(seconds*tickRate))};
}
export function stepsTo(f,goal){
  const steps=f.nodes.map(p=>goal(p)?0:Infinity);
  for(let i=0;i<steps.length;i++){
    let changed=false;
    for(let j=0;j<steps.length;j++)for(const l of f.links[j])if(steps[j]>steps[l.to]+1){steps[j]=steps[l.to]+1;changed=true;}
    if(!changed)break;
  }
  return steps.map(v=>Number.isFinite(v)?v:-1);
}
export function closestPlayer(f,players,vertical=Infinity){
  const here=f.nodes[f.node];let nearest=null,best=Infinity;
  for(const p of players){
    if(!p.connected)continue;
    const pos=p.motion.position,d=distance(here,pos);
    if(Math.abs(pos.y-here.y)<=vertical&&d<best){best=d;nearest=pos;}
  }
  return nearest;
}
