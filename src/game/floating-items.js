// Items use actual water surfaces and flow data, but never physics bodies.
// A short, immutable route is reserved at contact, sampled at 10 Hz only
// while floating. Its endpoint is a real, checked dry beach. The same
// ground item ID, position/support fields and revision journal serve local
// play, room replication and persistent saves.
import { waterAt,waterProfile,surfaceAt,playableExtent } from "../environment/terrain.js";
import { resolveItemSurface,waterSupport,groundSupport } from "./item-surfaces.js";
import { itemsChanged } from "./item-index.js";
import { tickRate } from "./day-clock.js";

const burialByKind={stick:.46,forkedStick:.46,relic:.62,branch:.46,mushroom:.38,berry:.33,thread:.48,rope:.56,stone:.65,pot:.49};
export const floatBurial=kind=>burialByKind[kind]??.38;
const hopTicks=18,updateTicks=6;
const hashId=id=>{let h=2166136261;for(const c of id)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
const wetPoint=(colliders,x,z,kind)=>resolveItemSurface(colliders,{x,z,supportId:waterSupport},kind);
const dryPoint=(colliders,x,z,kind)=>{
  if(Math.abs(x)>playableExtent||Math.abs(z)>playableExtent||waterAt(x,z))return null;
  const p=resolveItemSurface(colliders,{x,z,supportId:groundSupport},kind);
  return p?.supportId===groundSupport?p:null;
};

// Try a small fan toward the bank, validating the entire short path.
// Directions are ordered so drifting items in the same basin often collect
// along the same bank. Never settle inside a prop or on an invalid slope.
function beachFrom(p,colliders,kind,side){
  const w=waterAt(p.x,p.z);if(!w)return null;
  const a=Math.atan2(-w.dx*side,w.dz*side);
  for(const offset of [0,.30,-.30,.66,-.66,1.02,-1.02,1.42,-1.42,1.8,-1.8,2.2,-2.2,2.7,-2.7,Math.PI]){
    const dx=Math.cos(a+offset),dz=Math.sin(a+offset);
    let last=p;
    for(let d=.16;d<=4.7;d+=.16){
      const x=p.x+dx*d,z=p.z+dz*d;
      if(waterAt(x,z)){const next=wetPoint(colliders,x,z,kind);if(!next)break;last=next;continue;}
      const dry=dryPoint(colliders,x,z,kind);
      if(dry){
        // The small final slide onto a dry patch is resolved once, not
        // repeatedly re-picked during the simulation.
        const ahead=dryPoint(colliders,x+dx*.10,z+dz*.10,kind);
        return {wet:last,dry:ahead??dry};
      }
      break;
    }
  }
  return null;
}
function routeFor(item,colliders){
  const points=[{x:item.x,z:item.z,t:0}],seed=hashId(item.id);
  const side=waterProfile(item.z)?.width>1.9?1:seed%2?1:-1;
  let available=null,p=points[0],poolTime=0;
  const maxSeconds=12+(seed%7),maxSteps=Math.ceil(maxSeconds*tickRate/hopTicks);
  // The main current gently corrects toward the centre as the river bends.
  // Once it reaches a broad, slow basin, drift slows and the bank fan
  // gradually directs the object out instead of leaving it simulated forever.
  for(let n=0;n<=maxSteps;n++){
    const q=waterProfile(p.z),pool=q?.width>1.9&&q.speed<.30;
    if(pool)poolTime+=hopTicks/tickRate;else poolTime=0;
    if(n===0||n%10===0||n===maxSteps||poolTime>5.4){
      const beach=beachFrom(p,colliders,item.kind,pool?1:side);
      if(beach)available={index:n,beach};
    }
    if(n===maxSteps||poolTime>5.4&&available?.index===n)break;
    const w=waterAt(p.x,p.z);if(!w||!q)break;
    const flow=(.23+.55*w.speed)*(pool?.53:1)*(item.kind==="pot"?.77:item.kind==="stone"?.84:1);
    const offset=(p.x-q.x)*w.dz,correction=Math.max(-.19,Math.min(.19,-offset*.12));
    const dx=w.dx*flow+w.dz*correction,dz=w.dz*flow-w.dx*correction;
    const dt=hopTicks/tickRate,theta=Math.atan2(dz,dx);
    let next=null;
    for(const turn of [0,.48,-.48,1.02,-1.02,1.52,-1.52]){
      const x=p.x+Math.cos(theta+turn)*flow*dt,z=p.z+Math.sin(theta+turn)*flow*dt;
      next=wetPoint(colliders,x,z,item.kind);
      if(next)break;
    }
    if(!next){const beach=beachFrom(p,colliders,item.kind,pool?1:side);if(beach)available={index:n,beach};break;}
    p={x:next.x,z:next.z,t:(n+1)*hopTicks};points.push(p);
  }
  if(available){
    points.length=available.index+1;p=points.at(-1);
    const {wet,dry}=available.beach;
    const wetDistance=Math.hypot(wet.x-p.x,wet.z-p.z);
    if(wetDistance>.02){
      points.push({x:wet.x,z:wet.z,t:p.t+Math.ceil(wetDistance/.52*tickRate)});
      p=points.at(-1);
    }
    points.push({x:dry.x,z:dry.z,t:p.t+Math.max(updateTicks,Math.ceil(Math.hypot(dry.x-p.x,dry.z-p.z)/.44*tickRate))});
    return {points,shore:dry};
  }
  // A truly blocked pool could have no unobstructed beach (e.g. custom
  // authored walls). Preserve the original item rather than losing it or
  // running a permanent sim; ordinary water has a checked dry route.
  return {points,shore:null};
}
export function beginWaterDrift(state,item,colliders){
  const route=routeFor(item,colliders);
  state.floatingItems??={};
  state.floatingItems[item.id]={...route,startTick:state.tick};
}
export function forgetWaterDrift(state,id){if(state.floatingItems)delete state.floatingItems[id];}
export function advanceFloatingItems(state,colliders){
  if(state.tick%updateTicks!==0||!state.floatingItems)return;
  const changed=[];
  for(const [id,job] of Object.entries(state.floatingItems)){
    const item=state.items[id];
    if(!item||item.location.type!=="ground"||item.supportId!==waterSupport){delete state.floatingItems[id];continue;}
    const points=job.points,elapsed=state.tick-job.startTick,last=points.at(-1);
    const done=elapsed>=last.t;
    let x=last.x,z=last.z;
    if(!done){
      let i=1;while(i<points.length-1&&points[i].t<elapsed)i++;
      const a=points[i-1],b=points[i],t=Math.max(0,Math.min(1,(elapsed-a.t)/(b.t-a.t)));
      x=a.x+(b.x-a.x)*t;z=a.z+(b.z-a.z)*t;
    }
    const wet=waterAt(x,z),dry=!wet&&(done?job.shore:dryPoint(colliders,x,z,item.kind));
    if(dry){
      Object.assign(item,{x:dry.x,z:dry.z,supportId:groundSupport,surfaceY:dry.surfaceY,burial:.025,location:{type:"ground"}});
      delete state.floatingItems[id];changed.push(id);continue;
    }
    if(done){
      // The validated route normally ends dry. A blocked custom basin
      // has a finite fallback on its original bed, without losing identity.
      Object.assign(item,{x,z,supportId:groundSupport,surfaceY:surfaceAt(x,z).y,burial:.025,location:{type:"ground"}});
      delete state.floatingItems[id];changed.push(id);continue;
    }
    if(wet&&Math.hypot(x-item.x,z-item.z)>1e-5){
      Object.assign(item,{x,z,surfaceY:wet.y});changed.push(id);
    }
  }
  if(changed.length)itemsChanged(state,changed);
}
