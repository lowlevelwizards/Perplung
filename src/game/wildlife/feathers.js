// One rare, authoritative discovery per eligible natural action. No
// per-frame objects, no reward for fleeing, no additional wildlife job.
import {featherKinds,featherStyles,featherFallSeconds} from "../catalog.js";
import {resolveItemSurface,groundSupport} from "../item-surfaces.js";
import {itemIndex,itemsChanged} from "../item-index.js";
import {tickRate} from "../day-clock.js";
import {surfaceAt,playableExtent} from "../../environment/terrain.js";
import {windFrame,sampleWind} from "../../environment/wind.js";
import {bushRadius} from "../../environment/ecology.js";
import {distance,solidAt,rngFor} from "./common.js";

export const featherRules=Object.freeze({groundLimit:12,localRadius:4,cooldown:95*tickRate,chance:{preen:.13,ruffle:.19,flight:.045}});
export function featherOpportunity(f,tick,decisionTicks){
  const a=f.action,phase=a.kind==="flight"?.25:.72;
  const moment=a.startTick+Math.ceil((a.endTick-a.startTick)*phase);
  return !!featherRules.chance[a.kind]&&tick>=moment&&tick<moment+decisionTicks&&
    tick>=Math.max(20*tickRate,f.shedUntil??0)&&tick>=f.calmUntil;
}
export function shedFeather(state,f,origin,habitat,random=rngFor(state.seed,{id:f.id+":feather",serial:f.serial})){
  const kind=f.variant+"Feather",style=featherStyles[kind],id="feather:"+f.id+":"+f.serial;
  if(!style||state.items[id]||random()>=featherRules.chance[f.action.kind]||!featherOpportunity(f,state.tick,6))return null;
  if(Object.values(state.items).filter(i=>i.location.type==="ground"&&featherKinds.includes(i.kind)).length>=featherRules.groundLimit)return null;
  const drift=sampleWind(windFrame(state.seed,state.tick/tickRate),origin.x,origin.z),index=itemIndex(state),
    gap=Math.max(.3,origin.y-surfaceAt(origin.x,origin.z).y),seconds=Math.min(3.2,.85+gap*.65),
    x=origin.x+drift.x*seconds,z=origin.z+drift.z*seconds,angle=Math.atan2(drift.z,drift.x);
  for(let i=0;i<12;i++){
    const a=angle+(i%2?1:-1)*Math.ceil(i/2)*.64,r=i===0?.12:.28+Math.floor(i/2)*.19,
      point={x:x+Math.cos(a)*r,z:z+Math.sin(a)*r,supportId:groundSupport};
    if(Math.max(Math.abs(point.x),Math.abs(point.z))>playableExtent-.5||
      habitat.bushes.some(b=>distance(b,point)<bushRadius(b)*.96+.18))continue;
    const landing=resolveItemSurface(habitat.hulls,point,kind);
    if(landing?.supportId!==groundSupport||landing.surfaceY>origin.y-.07)continue;
    if(index.near(point.x,point.z,featherRules.localRadius).some(v=>featherKinds.includes(v.kind)&&distance(v,point)<featherRules.localRadius||distance(v,point)<.24))continue;
    let clear=true;
    for(let j=1;j<=8;j++){
      const t=j/9,p={x:origin.x+(point.x-origin.x)*t,z:origin.z+(point.z-origin.z)*t,y:origin.y+(landing.surfaceY+.05-origin.y)*t};
      if(p.y<surfaceAt(p.x,p.z).y+.02||solidAt(habitat.hulls,p,.06,.04)){clear=false;break;}
    }
    if(!clear)continue;
    const scale=style.scale*(.93+random()*.14);
    const item={id,kind,x:landing.x,z:landing.z,surfaceY:landing.surfaceY,supportId:groundSupport,scale:[scale,scale,scale],
      rotation:[0,random()*Math.PI*2,0],burial:0,location:{type:"ground"},popped:true,popFrom:{x:origin.x,y:origin.y,z:origin.z}};
    item.settlesAt=state.tick+Math.ceil(featherFallSeconds(origin.y,landing.surfaceY)*tickRate);
    state.items[id]=item;(state.featherFalls??=[]).push(id);itemsChanged(state,[id]);f.shedUntil=state.tick+featherRules.cooldown+Math.round(random()*45*tickRate);
    return item;
  }
  return null;
}

// A bounded list of bells to ring once the actual item can be collected.
// No continuous flight physics or scan of the item table.
export function advanceFeatherFalls(state){
  if(!state.featherFalls?.length)return;
  const ready=[],pending=[];
  for(const id of state.featherFalls)if(state.items[id]) (state.items[id].settlesAt<=state.tick?ready:pending).push(id);
  state.featherFalls=pending;if(ready.length)itemsChanged(state,ready);
}
