import {isFish,fishUnits} from "./catalog.js";
// One authoritative budget for exertion, composure and injury. Presentation
// reads it; food and movement never maintain independent stamina counters.
import { tickRate,daySettings } from "./day-clock.js";
export const vitalityRules=Object.freeze({
  maximum:100,runCost:0,jumpCost:7,mantleCost:8,climbCost:14,
  exhaustionLoss:12,minimumCap:6,recovery:18,restRecovery:25,warmRestRecovery:38,capRecovery:4,
  recoveryDelay:.8,rearm:.20,prepared:15,wellFedDuration:180,wellFedCost:.65,brambleCost:12,fireCost:14,fallThreshold:4.2
});
const r=vitalityRules,clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const createVitality=()=>({current:r.maximum,cap:r.maximum,reserve:0,reserveUntil:0,exhausted:false,recoverTick:0,resting:false,brambleId:null,fireTick:0});
export const wellFed=(v,tick)=>v.reserve>0&&tick<v.reserveUntil;
export function spend(v,amount,tick,exertion=true){
  if(!(amount>0))return;
  const cost=exertion&&wellFed(v,tick)?amount*r.wellFedCost:amount;
  const before=v.current;v.current=Math.max(0,before-cost);
  v.recoverTick=tick+Math.ceil(r.recoveryDelay*tickRate);
  if(before>0&&v.current<=1e-7&&!v.exhausted){
    v.current=0;v.cap=Math.max(r.minimumCap,v.cap-r.exhaustionLoss);v.exhausted=true;
  }
}
export const dawnAfter=tick=>{
  const day=daySettings.durationSeconds*tickRate,offset=(6-daySettings.startHour)/24*day;
  return Math.floor((tick-offset)/day+1)*day+offset;
};
const foodRules={berry:{current:12,cap:0},raw:{current:20,cap:0},roasted:{current:12,cap:12},fish1:{current:18,cap:10},fish2:{current:24,cap:14},fish3:{current:34,cap:18},soup:{current:25,cap:6,reserve:r.prepared}};
export const foodKind=item=>item?.kind==="berry"?"berry":item?.kind==="mushroom"?(item.cooked?"roasted":"raw"):isFish(item?.kind)&&item.cooked?"fish"+fishUnits(item):null;
export function canNourish(v,kind){
  const f=foodRules[kind];return !!f&&(!v||v.current<v.cap-.001||f.cap>0&&v.cap<r.maximum-.001||f.reserve>0&&v.reserve<r.prepared-.001);
}
export function nourish(v,kind,tick){
  if(!canNourish(v,kind))return false;
  const f=foodRules[kind];v.cap=Math.min(r.maximum,v.cap+f.cap);
  v.current=Math.min(v.cap,v.current+f.current);
  if(f.reserve){v.reserve=Math.max(v.reserve,f.reserve);v.reserveUntil=Math.min(dawnAfter(tick),tick+r.wellFedDuration*tickRate);}
  if(v.current>=v.cap*r.rearm)v.exhausted=false;
  return true;
}
// Only committed travel and newly committed traversal are charged. Failed
// probes, queued jumps, planted steps and stationary joystick input are free.
export function updateVitality(v,{tick,dt,speed=0,runEffort=0,traversal=null,started=false,landingImpact=0,resting=false,warmth=false,flame=false,brambleId=null,runRequested=false}){
  if(v.reserve&&tick>=v.reserveUntil){v.reserve=0;v.reserveUntil=0;}
  v.resting=resting;
  let cost=0,injury=0;
  if(started)cost+=traversal?.kind==="air"&&traversal.jump?r.jumpCost:traversal?.kind==="climb"?r.climbCost:traversal?.kind==="mantle"?r.mantleCost:0;
  if(!traversal&&speed>.15&&runEffort>0)cost+=r.runCost*runEffort*dt;
  if(landingImpact>r.fallThreshold)injury+=Math.min(20,(landingImpact-r.fallThreshold)*7);
  if(brambleId!=null&&v.brambleId==null)cost+=r.brambleCost;
  v.brambleId=brambleId;
  if(flame){injury+=r.fireCost*dt;}
  if(cost>0||injury>0){if(cost>0)spend(v,cost,tick);if(injury>0)spend(v,injury,tick,false);}
  else if(!traversal&&!flame&&tick>=v.recoverTick&&(resting||speed<=1.35)){
    const rate=resting?(warmth?r.warmRestRecovery:r.restRecovery):r.recovery;
    v.current=Math.min(v.cap,v.current+rate*dt);
    if(resting&&warmth&&v.current>=v.cap-.001){const delta=Math.min(r.maximum-v.cap,r.capRecovery*dt);v.cap+=delta;v.current+=delta;}
  }
  if(v.exhausted&&!runRequested&&v.current>=v.cap*r.rearm)v.exhausted=false;
}
