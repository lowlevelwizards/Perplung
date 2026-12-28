import { angleDelta } from "../math.js";
// Timing and reachable distances are shared between authority and authored
// action poses. Poses may decorate these intervals, never extend authority.
// Hold chooses a different interaction; it never changes authoritative reach.
export const holdGestureMs=340,throwReach=4.5,pitReach=1.35;
export const reachSeconds=.18,recoverSeconds=.23,pickupContactSeconds=.14,pickupReach=.72;
export const throwArc={place:.025,behind:.52,underhand:.30,overhand:.65};
export const throwTiming={
  underhand:{duration:.38,release:.12},
  overhand:{duration:.43,release:.15},
  behind:{duration:.38,release:.12}
};
export function dropProfile(kind,position,yaw,point){
  const dx=point.x-position.x,dz=point.z-position.z,reach=Math.hypot(dx,dz);
  const align=reach>.03?(-Math.sin(yaw)*dx-Math.cos(yaw)*dz)/reach:1;
  const dy=Number.isFinite(point.surfaceY)?point.surfaceY-(position.y??point.surfaceY):0;
  const style=kind==="pot"||reach<.50&&align>-.30&&Math.abs(dy)<=.24?"place":dy>.30?"overhand":align<-.52&&reach<2?"behind":reach<1.65?"underhand":"overhand";
  const release=style==="place"?reachSeconds:throwTiming[style].release;
  const flight=style==="place"?.18:Math.min(.95,.28+reach*.16);
  const duration=Math.max(style==="place"?reachSeconds+recoverSeconds:throwTiming[style].duration,release+flight);
  return {style,reach,release,flight,duration,yaw:kind==="pot"?yaw:Math.atan2(dx,dz)};
}

// One brief upper-body food gesture. Inventory/servings commit at acceptance.
export const consumeTicks=38;
export const consuming=(action,tick)=>!!action&&tick<action.startTick+consumeTicks;

// One bounded physical pop: an airborne arc, a short contact hop and
// a damped roll. Mass and launch height tune the same curve across all
// presentations; the simulation still owns the accepted endpoint.
const flingTumble={berry:.25,stick:.42,branch:.13,rod:.16,minnow:.36,perch:.36,trout:.36,carp:.36,mushroom:.31,stone:.16,pot:.07,cloth:.38,thread:.22,rope:.15,torch:.24,burntTorch:.24};
export function flingSample(t,kind,mode="rebound",arcOverride=null){
  t=Math.max(0,Math.min(1,t));
  const heavy=kind==="pot",arc=arcOverride??(mode==="basket"?(heavy?.20:.47):mode==="roast"?.48:mode==="fish"?.12:heavy?.10:.28);
  const hit=mode==="throw"?1:.78,air=Math.min(1,t/hit),settle=Math.max(0,(t-hit)/Math.max(.01,1-hit));
  // The primary flight crosses most of the distance; the second little
  // bounce carries the remaining momentum instead of stopping dead.
  const travel=mode==="throw"?air:.91*air+.09*(1-(1-settle)**2);
  return {travel,lift:4*arc*air*(1-air)+4*arc*.15*settle*(1-settle),
    tumble:(flingTumble[kind]??.22)*(Math.sin(Math.PI*air)+.26*Math.sin(Math.PI*settle)),pop:1+.045*Math.sin(Math.PI*air)*(1-t)};
}

// Containers use their rim, not the center of their footprint. The
// approach anticipates the current planted stride's endpoint, then
// stops at a comfortable distance before starting the hand animation.
export const isBasket=kind=>kind==="basket"||kind==="openBasket";
export const basketUse=Object.freeze({stand:.96,min:.66,reach:1.04,readyMin:.72});
export function basketContact(position,item){
  const dx=position.x-item.x,dz=position.z-item.z,d=Math.hypot(dx,dz)||1,scale=item.scale?.[0]??.84;
  const edge=.24*scale;
  return {x:item.x+dx/d*edge,z:item.z+dz/d*edge,y:item.surfaceY+(item.kind==="openBasket"?.40:.57)*scale};
}
export function basketApproach(position,yaw,item,stepEnd=null,walking=false){
  const dx=item.x-position.x,dz=item.z-position.z,d=Math.hypot(dx,dz);
  const nx=d>.001?dx/d:-Math.sin(yaw),nz=d>.001?dz/d:-Math.cos(yaw);
  const planned=stepEnd?Math.hypot(item.x-stepEnd.x,item.z-stepEnd.z):d;
  const delta=Math.abs(angleDelta(yaw,Math.atan2(-nx,-nz)));
  if(d<basketUse.readyMin)return {x:-nx*.24,z:-nz*.24,faceOnly:false,ready:false};
  if(d>basketUse.stand&&planned>basketUse.stand){
    const speed=d>2.3?1:d>1.55?.58:d>1.19?.33:.18;
    return {x:nx*speed,z:nz*speed,faceOnly:false,ready:false};
  }
  if(delta>.36)return {x:nx*.34,z:nz*.34,faceOnly:true,ready:false};
  return {x:0,z:0,faceOnly:false,ready:!stepEnd&&!walking&&d>=basketUse.readyMin&&d<=basketUse.reach};
}
