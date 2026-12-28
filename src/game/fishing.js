import {waterAt,waterProfile,surfaceAt,clearOfSteepTerrain,playableExtent} from "../environment/terrain.js";
import {randomStream} from "../environment/generation.js";
import {resolveItemSurface,groundSupport,waterSupport,pickupReachable} from "./item-surfaces.js";
import {nearbyHulls,around} from "./spatial.js";
import {hullContains} from "./collision.js";
import {itemsChanged,itemIndex} from "./item-index.js";
import {tickRate} from "./day-clock.js";
import {clamp,smooth,lerp} from "../math.js";
import {fishKinds,fishSizeScale,fishScale} from "./catalog.js";

export const fishingRules=Object.freeze({range:4.2,minDepth:.095,castTicks:48,biteTicks:95,reelTicks:70,replenishTicks:90*tickRate});
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const hash=(seed,key)=>{let h=seed^2166136261;for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
const choose=(rng,rows)=>{let r=rng()*rows.reduce((n,x)=>n+x[1],0);return rows.find(x=>(r-=x[1])<0)?.[0]??rows.at(-1)[0];};
export function fishingHabitat(point){
  if(!point||!Number.isFinite(point.x+point.z))return null;
  const w=waterAt(point.x,point.z),p=waterProfile(point.z);
  if(!w||w.depth<fishingRules.minDepth)return null;
  const pool=p?.width>1.9&&w.speed<.35,deep=w.depth>.24;
  return {type:pool?"pond":deep?"pool":"stream",key:"water:"+Math.floor(point.z/5),water:w,capacity:pool?5:deep?4:3};
}
export function fishPopulation(state,habitat){
  const rows=state.fishStocks??={},stock=rows[habitat.key]??={count:habitat.capacity,last:state.tick,serial:0};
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
  if(!pos||!Number.isFinite(pos.x+pos.z)||!fishingHabitat(point)||dist(pos,point)<.42||dist(pos,point)>fishingRules.range||waterAt(pos.x,pos.z)?.depth>.015)return false;
  const dry=resolveItemSurface(hulls,{x:pos.x,z:pos.z,supportId:groundSupport},"rod");
  if(!dry||dry.supportId!==groundSupport||Math.abs((pos.y??dry.surfaceY)-dry.surfaceY)>.22)return false;
  if(nearbyHulls(hulls,around(pos.x,pos.z,.30)).some(h=>!h.overhead&&hullContains(h,pos.x,pos.z,.23)))return false;
  return !!resolveItemSurface(hulls,{x:point.x,z:point.z,supportId:waterSupport},"berry");
}
export function fishingStand(actor,point,hulls){
  if(validFishingStand(actor,point,hulls))return {...actor};
  if(!fishingHabitat(point)||dist(actor,point)>7)return null;
  const axis=Math.atan2(actor.z-point.z,actor.x-point.x),options=[];
  for(const r of [1.0,1.45,1.9,2.5,3.1,3.75,4.05])for(const a of [0,.28,-.28,.57,-.57,.9,-.9,1.3,-1.3,1.8,-1.8,Math.PI]){
    const x=point.x+Math.cos(axis+a)*r,z=point.z+Math.sin(axis+a)*r,p={x,z,y:surfaceAt(x,z).y};
    if(dist(actor,p)>4.5||Math.abs(x)>playableExtent||Math.abs(z)>playableExtent||!validFishingStand(p,point,hulls))continue;
    options.push(p);
  }
  return options.sort((a,b)=>dist(actor,a)-dist(actor,b))[0]??null;
}
function catchLanding(state,actor,point,hulls,kind){
  const a=Math.atan2(point.z-actor.z,point.x-actor.x);
  for(const r of [.63,.84,1.05,.45])for(const turn of [1.05,-1.05,1.7,-1.7,Math.PI,0]){
    const x=actor.x+Math.cos(a+turn)*r,z=actor.z+Math.sin(a+turn)*r,q=resolveItemSurface(hulls,{x,z,supportId:groundSupport},kind);
    if(q?.supportId===groundSupport&&Math.abs(q.surfaceY-actor.y)<.22&&pickupReachable(actor,{...q,kind},hulls)&&
      !itemIndex(state).near(x,z,.22).some(i=>i.location.type==="ground"&&dist(i,q)<.16))return q;
  }
  return null;
}
export function startFishing(state,p,rod,point,hulls){
  const habitat=fishingHabitat(point);
  if(p.fishing||!rod||rod.kind!=="rod"||!habitat||!validFishingStand(p.motion.position,point,hulls))return null;
  const stock=fishPopulation(state,habitat),serial=stock.serial++,rng=randomStream(hash(state.seed,habitat.key+":cast:"+serial)),startTick=state.tick,castEnd=startTick+fishingRules.castTicks,
    wait=Math.round((4+rng()*6)*tickRate),biteStart=castEnd+wait,
    cast={x:point.x,z:point.z,y:habitat.water.y};
  let drift=cast;
  for(const n of [1,.65,.3]){
    const x=cast.x+habitat.water.dx*habitat.water.speed*1.3*n,z=cast.z+habitat.water.dz*habitat.water.speed*1.3*n,w=waterAt(x,z);
    if(w&&w.depth>=fishingRules.minDepth){drift={x,z,y:w.y};break;}
  }
  p.fishing={rodId:rod.id,serial,zone:habitat.key,habitat:habitat.type,capacity:habitat.capacity,origin:{...p.motion.position},cast,drift,startTick,castEnd,
    biteStart:stock.count>0?biteStart:-1,biteEnd:stock.count>0?biteStart+fishingRules.biteTicks:castEnd+wait,
    reelStart:null,finishTick:null,catch:null,reelFrom:null};
  return p.fishing;
}
export function fishingPhase(a,tick){
  if(!a)return "idle";if(a.reelStart!=null)return "reel";
  if(tick<a.castEnd)return "cast";
  if(a.biteStart>=0&&tick>=a.biteStart&&tick<=a.biteEnd)return "bite";
  if(a.biteStart>=0&&tick>=a.biteStart-55)return "nibble";
  return "wait";
}
export function bobberAt(a,tick){
  const u=clamp((tick-a.castEnd)/Math.max(1,a.biteEnd-a.castEnd),0,1),age=(tick-a.castEnd)/tickRate,
    x=lerp(a.cast.x,a.drift.x,u),z=lerp(a.cast.z,a.drift.z,u),water=waterAt(x,z),phase=fishingPhase(a,tick),
    bob=phase==="bite"?.055*Math.sin(age*17)-.067:phase==="nibble"?.025*Math.sin(age*11)-.015:.009*Math.sin(age*4);
  return {x:x+(phase==="nibble"||phase==="bite"?.021*Math.sin(age*12):0),z,y:(water?.y??a.cast.y)+.045+bob};
}
export function reelFishing(state,p,hulls,forceEmpty=false){
  const a=p.fishing;if(!a||a.reelStart!=null||state.tick<a.castEnd)return false;
  const bite=!forceEmpty&&fishingPhase(a,state.tick)==="bite",stock=state.fishStocks?.[a.zone];
  a.reelFrom=bobberAt(a,state.tick);a.reelStart=state.tick;a.finishTick=state.tick+fishingRules.reelTicks;
  if(bite&&stock?.count>0){
    const spec=fishCatchSpec(state.seed,{key:a.zone,type:a.habitat},a.serial),landing=catchLanding(state,p.motion.position,a.cast,hulls,spec.kind);
    if(landing){stock.count--;stock.last=state.tick;a.catch={...spec,landing,id:"fish:"+a.zone+":"+a.serial};}
  }
  return true;
}
export function cancelFishing(state,p){
  const a=p.fishing;if(a?.catch&&state.fishStocks?.[a.zone]){const s=state.fishStocks[a.zone];s.count=Math.min(a.capacity,s.count+1);}
  p.fishing=null;
}
export function advanceFishing(state,p,hulls){
  const a=p.fishing;if(!a)return;
  if(!p.connected||dist(p.motion.position,a.origin)>.60||p.motion.traversal||!p.slots.includes(a.rodId)){cancelFishing(state,p);return;}
  if(a.reelStart==null&&state.tick>a.biteEnd+12)reelFishing(state,p,hulls,true);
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
