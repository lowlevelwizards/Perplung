import {waterAt,waterProfile,surfaceAt,playableExtent} from "../environment/terrain.js";
import {randomStream} from "../environment/generation.js";
import {resolveItemSurface,groundSupport,waterSupport,pickupReachable} from "./item-surfaces.js";
import {nearbyHulls,around} from "./spatial.js";
import {hullContains} from "./collision.js";
import {itemsChanged,itemIndex} from "./item-index.js";
import {tickRate} from "./day-clock.js";
import {clamp,smooth,lerp} from "../math.js";
import {fishSizeScale,fishScale} from "./catalog.js";

export const fishingRules=Object.freeze({range:6.3,minDepth:.095,minRange:.48,biteTicks:78,biteGraceTicks:6,reelTicks:94,replenishTicks:90*tickRate});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const hash=(seed,key)=>{let h=seed^2166136261;for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
const choose=(rng,rows)=>{let r=rng()*rows.reduce((n,x)=>n+x[1],0);return rows.find(x=>(r-=x[1])<0)?.[0]??rows.at(-1)[0];};
// A reach has one real carrying capacity, even if anglers cast into
// different depths on its north and south edges. Local depth still
// determines species; only the stock and replenishment are shared.
const reachCapacities=new Map();
function reachCapacity(zone){
  if(reachCapacities.has(zone))return reachCapacities.get(zone);
  let cap=3;
  for(let i=0;i<5;i++){
    const z=zone*5+i+.5,p=waterProfile(z),w=p&&waterAt(p.x,z);
    if(!w)continue;
    cap=Math.max(cap,p.width>1.9&&w.speed<.35?5:w.depth>.24?4:3);
  }
  reachCapacities.set(zone,cap);return cap;
}
export function fishingHabitat(point){
  if(!point||!Number.isFinite(point.x+point.z))return null;
  const w=waterAt(point.x,point.z),p=waterProfile(point.z);
  if(!w||w.depth<fishingRules.minDepth)return null;
  const pool=p?.width>1.9&&w.speed<.35,deep=w.depth>.24;
  return {type:pool?"pond":deep?"pool":"stream",key:"water:"+Math.floor(point.z/5),water:w,capacity:reachCapacity(Math.floor(point.z/5))};
}
export function fishPopulation(state,habitat){
  const rows=state.fishStocks??={},stock=rows[habitat.key]??={count:habitat.capacity,last:state.tick,serial:0};
  stock.count=Math.min(stock.count,habitat.capacity);
  if(stock.count<habitat.capacity){
    const add=Math.floor((state.tick-stock.last)/fishingRules.replenishTicks);
    if(add>0){stock.count=Math.min(habitat.capacity,stock.count+add);stock.last+=add*fishingRules.replenishTicks;}
  }else stock.last=state.tick;
  return stock;
}
export function fishCatchSpec(seed,habitat,serial){
  const rng=randomStream(hash(seed,habitat.key+":"+serial));
  const kinds=habitat.type==="pond"?[["minnow",28],["perch",40],["trout",8],["carp",24]]:habitat.type==="pool"?[["minnow",36],["perch",38],["trout",23],["carp",3]]:[["minnow",47],["perch",15],["trout",38],["carp",0]];
  const kind=choose(rng,kinds),sizeClass=choose(rng,[["small",55],["medium",36],["large",9]]),
    scale=fishScale[kind]*fishSizeScale[sizeClass]*(.92+rng()*.16);
  return {kind,sizeClass,scale:[scale,scale,scale],yaw:rng()*Math.PI*2};
}
export function validFishingStand(pos,point,hulls){
  if(!pos||!Number.isFinite(pos.x+pos.z)||!fishingHabitat(point)||dist(pos,point)<fishingRules.minRange||dist(pos,point)>fishingRules.range||waterAt(pos.x,pos.z)?.depth>.015)return false;
  const dry=resolveItemSurface(hulls,{x:pos.x,z:pos.z,supportId:groundSupport},"rod");
  if(!dry||dry.supportId!==groundSupport||Math.abs((pos.y??dry.surfaceY)-dry.surfaceY)>.22)return false;
  if(nearbyHulls(hulls,around(pos.x,pos.z,.30)).some(h=>!h.overhead&&hullContains(h,pos.x,pos.z,.23)))return false;
  return !!resolveItemSurface(hulls,{x:point.x,z:point.z,supportId:waterSupport},"berry");
}
export function fishingStand(actor,point,hulls){
  if(validFishingStand(actor,point,hulls))return {...actor};
  if(!fishingHabitat(point)||dist(actor,point)>fishingRules.range+4.5)return null;
  const axis=Math.atan2(actor.z-point.z,actor.x-point.x),options=[];
  for(const r of [1.0,1.45,1.9,2.5,3.1,3.75,4.05,4.8,5.5,6.15])for(const a of [0,.28,-.28,.57,-.57,.9,-.9,1.3,-1.3,1.8,-1.8,Math.PI]){
    const x=point.x+Math.cos(axis+a)*r,z=point.z+Math.sin(axis+a)*r,p={x,z,y:surfaceAt(x,z).y};
    if(dist(actor,p)>4.5||Math.abs(x)>playableExtent||Math.abs(z)>playableExtent||!validFishingStand(p,point,hulls))continue;
    options.push(p);
  }
  return options.sort((a,b)=>dist(actor,a)-dist(actor,b))[0]??null;
}
function catchLanding(state,actor,point,hulls,kind){
  const a=Math.atan2(point.z-actor.z,point.x-actor.x);
  for(const r of [.63,.84,1.05,.45,1.26])for(const turn of [1.05,-1.05,1.7,-1.7,Math.PI,0]){
    const x=actor.x+Math.cos(a+turn)*r,z=actor.z+Math.sin(a+turn)*r,q=resolveItemSurface(hulls,{x,z,supportId:groundSupport},kind);
    if(q?.supportId===groundSupport&&Math.abs(q.surfaceY-actor.y)<.22&&pickupReachable(actor,{...q,kind},hulls)&&
      !itemIndex(state).near(x,z,.22).some(i=>i.location.type==="ground"&&dist(i,q)<.16))return q;
  }
  return null;
}
// Cast strength follows the actual selected point, not a preset throwing range.
export function castTiming(distance){
  const power=clamp((distance-fishingRules.minRange)/(fishingRules.range-fishingRules.minRange),0,1);
  return {power,windupTicks:Math.round(lerp(25,38,power)),flightTicks:Math.round(lerp(20,46,power))};
}
export function startFishing(state,p,rod,point,hulls){
  const habitat=fishingHabitat(point);
  if(p.fishing||!rod||rod.kind!=="rod"||!habitat||!validFishingStand(p.motion.position,point,hulls))return null;
  const stock=fishPopulation(state,habitat),serial=stock.serial++,rng=randomStream(hash(state.seed,habitat.key+":cast:"+serial)),startTick=state.tick,
    timing=castTiming(dist(p.motion.position,point)),releaseTick=startTick+timing.windupTicks,castEnd=releaseTick+timing.flightTicks,
    wait=Math.round((4+rng()*6)*tickRate),biteStart=castEnd+wait,
    cast={x:point.x,z:point.z,y:habitat.water.y};
  let drift=cast;
  for(const n of [1,.65,.3]){
    const x=cast.x+habitat.water.dx*habitat.water.speed*1.3*n,z=cast.z+habitat.water.dz*habitat.water.speed*1.3*n,w=waterAt(x,z);
    if(w&&w.depth>=fishingRules.minDepth){drift={x,z,y:w.y};break;}
  }
  // Reserve a real fish AND a reachable landing before scheduling a bite.
  // Simultaneous casts cannot advertise the same last fish. A missed/cancelled
  // cast releases its reservation; the item exists only when reeled ashore.
  const spec=stock.count>0?fishCatchSpec(state.seed,habitat,serial):null,
    landing=spec?catchLanding(state,p.motion.position,cast,hulls,spec.kind):null,
    reserved=landing?{...spec,landing,id:"fish:"+habitat.key+":"+serial}:null;
  if(reserved){if(stock.count===habitat.capacity)stock.last=state.tick;stock.count--;}
  p.fishing={rodId:rod.id,serial,zone:habitat.key,habitat:habitat.type,capacity:habitat.capacity,origin:{...p.motion.position},cast,drift,startTick,releaseTick,castEnd,power:timing.power,
    biteStart:reserved?biteStart:-1,biteEnd:reserved?biteStart+fishingRules.biteTicks:castEnd+wait,
    reelStart:null,finishTick:null,catch:null,reserved,reelFrom:null};
  return p.fishing;
}
export function fishingPhase(a,tick){
  if(!a)return "idle";if(a.reelStart!=null)return "reel";
  if(tick<a.castEnd)return "cast";
  if(a.reserved&&tick>=a.biteStart&&tick<=a.biteEnd)return "bite";
  return "wait";
}
export function biteStrength(a,tick){
  return a.reserved?smooth((tick-a.biteStart)/6)*smooth((a.biteEnd-tick+fishingRules.biteGraceTicks)/fishingRules.biteGraceTicks):0;
}
// Continuous across splash, bite onset and timeout: no fake nibble animation.
export function bobberAt(a,tick){
  const u=clamp((tick-a.castEnd)/Math.max(1,a.biteEnd-a.castEnd),0,1),age=Math.max(0,(tick-a.castEnd)/tickRate),
    x=lerp(a.cast.x,a.drift.x,u),z=lerp(a.cast.z,a.drift.z,u),water=waterAt(x,z),
    biteAge=(tick-a.biteStart)/tickRate,
    bite=biteStrength(a,tick),
    settle=Math.exp(-age*5)*Math.sin(age*18),bob=.012*Math.sin(age*4)+.021*settle-bite*(.075+.038*Math.sin(biteAge*12));
  return {x:x+bite*.037*Math.sin(biteAge*9),z:z+bite*.021*Math.cos(biteAge*8),y:(water?.y??a.cast.y)+.056+bob};
}
function returnReservation(state,a){
  if(!a?.reserved)return;
  const stock=state.fishStocks?.[a.zone];if(stock)stock.count=Math.min(a.capacity,stock.count+1);
  a.reserved=null;
}
export function reelFishing(state,p,hulls,forceEmpty=false){
  const a=p.fishing;if(!a||a.reelStart!=null||state.tick<a.castEnd)return false;
  // A small edge allowance covers the presenter's tick interpolation.
  const bite=!forceEmpty&&a.reserved&&state.tick>=a.biteStart-fishingRules.biteGraceTicks&&state.tick<=a.biteEnd+fishingRules.biteGraceTicks;
  a.reelFrom=bobberAt(a,state.tick);a.reelStart=state.tick;a.finishTick=state.tick+fishingRules.reelTicks;
  if(bite){a.catch=a.reserved;a.reserved=null;}
  else returnReservation(state,a);
  return true;
}
export function cancelFishing(state,p){
  const a=p.fishing;if(a?.catch){a.reserved=a.catch;a.catch=null;}
  returnReservation(state,a);p.fishing=null;
}
export function advanceFishing(state,p,hulls){
  const a=p.fishing;if(!a)return;
  if(!p.connected||dist(p.motion.position,a.origin)>.60||p.motion.traversal||!p.slots.includes(a.rodId)){cancelFishing(state,p);return;}
  if(a.reelStart==null&&state.tick>a.biteEnd+fishingRules.biteGraceTicks)reelFishing(state,p,hulls,true);
  if(a.finishTick!=null&&state.tick>=a.finishTick){
    if(a.catch){const {id,kind,sizeClass,scale,yaw,landing}=a.catch;
      if(!state.items[id]){
        state.items[id]={id,kind,sizeClass,scale,rotation:[Math.PI/2,yaw,0],x:landing.x,z:landing.z,surfaceY:landing.surfaceY,supportId:groundSupport,burial:.025,location:{type:"ground"},popped:true,popFrom:{x:landing.x,z:landing.z,y:landing.surfaceY+.06}};
        itemsChanged(state,[id]);
      }
    }
    p.fishing=null;
  }
}
