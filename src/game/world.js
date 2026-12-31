import {dungeonLayout,portalCrossing} from "./dungeon-layout.js";
import {pointSpace,sameSpace,clampInSpace,forestSpace} from "./spaces.js";
import {createWildlife,advanceWildlife,restoreWildlife,wildlifeCheckpoint} from "./wildlife/index.js";
import {markWildlifeOffers,revokeWildlifeOffer,pruneWildlifeOffers} from "./wildlife/feeding.js";
import {dowsingItem,isDiscovery,uncoverDiscovery} from "./dowsing.js";
import {startFishing,reelFishing,cancelFishing,advanceFishing} from "./fishing.js";
import {isFish,fishUnits} from "./catalog.js";
import {ropeLength,ropeAttached,ropeAnchor,anchorReachable,occupiedAnchor,ropeCurve,ropeDropPlan,ropeEndFor,ropeLimitDrive,ropeTravelPlan,ropeAirCatch,ropeItems} from "./rope.js";
import { openBasket,closeBasket,canStoreBasket,craftGround,igniteTorch,advanceTorches } from "./crafting.js";
import { rememberSeededItems,compactWorld,applyWorldChanges,changedSeededItems } from "./world-checkpoint.js";
import { itemsChanged,changedItemIdsSince } from "./item-index.js";
import { indexHulls } from "./spatial.js";
import { dropProfile, consuming, pitReach } from "./actions.js";
import { createMotion, advanceMotion, walkDefaults, isTraversing, landingInjuryImpact,beginRopeTraversal } from "./motor.js";
import { generateLayout, firepitId, firepitRadius } from "./layout.js";
import {definitionForLayout,checkpointLayoutVersion,supportedLayoutVersions} from "./world-definition.js";
import { vegetationForLayout,terrainPace } from "../environment/vegetation-query.js";
import { groundSurface,localGroundProfile,surfaceAt } from "../environment/terrain.js";
import { angleDelta } from "../math.js";
import { resolveItemSurface,pickupReachable,groundSupport } from "./item-surfaces.js";
import { rockColliders } from "./collision.js";
import * as fire from "./campfire-state.js";
import { handItem,potInHands,branchInHands,bulkyRightInHands,usesHandSlot,leftSlot,rightSlot,slotCount,canUseHands,availableHand,handForSlot,inventorySlots, slotItems, pocketSlot, planPickup, pileMembers, planItemDrop, planGroundDrop, commitGroundDrop } from "./items.js";

import { createVitality,foodKind,canNourish,nourish,updateVitality } from "./vitality.js";
import { tickRate } from "./day-clock.js";
import { forgetWaterDrift,advanceFloatingItems } from "./floating-items.js";
import { initializeResourceGrowth,scheduleResourceGrowth,advanceResourceGrowth } from "./forage-growth.js";
export { tickRate };
export const tickSeconds=1/tickRate,protocolVersion=86;
const clone=value=>JSON.parse(JSON.stringify(value));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const finitePoint=p=>!!pointSpace(p);
const slotNumber=i=>Number.isInteger(i)&&i>=0&&i<slotCount;
const reject=reason=>({ok:false,reason});
const accept=(extra={})=>({ok:true,...extra});
const ground=item=>item?.location.type==="ground";
const ticks=seconds=>Math.ceil(seconds*tickRate);
const layoutCache=new WeakMap(),collisionCache=new WeakMap(),ropeCatchCache=new WeakMap();
export function layoutForWorld(state){
  let layout=layoutCache.get(state);
  if(!layout){layout=generateLayout(state.seed,state.layoutVersion);layoutCache.set(state,layout);rememberSeededItems(state,layout);}
  return layout;
}
function obstacles(state){
  if(!collisionCache.has(state))collisionCache.set(state,indexHulls(dungeonLayout(layoutForWorld(state)).hulls));
  return collisionCache.get(state);
}
export function createWorld(seed=0,layout=generateLayout(seed)){
  const definition=definitionForLayout(layout);
  if(definition.seed!==seed)throw Error("World seed does not match its layout");
  const state={version:protocolVersion,layoutVersion:definition.version,seed:definition.seed,tick:0,itemRevision:0,floatingItems:{},fishStocks:{},wildlifeOffers:{},featherFalls:[],wildlife:createWildlife(layout),players:{},items:Object.fromEntries(layout.items.map(item=>[item.id,{...clone(item),location:{type:"ground"}}])),campfire:{...fire.createCampfireState(),id:firepitId,x:definition.geography.home.x,z:definition.geography.home.z},campfires:Object.fromEntries((layout.campsites??[]).map(site=>[site.id,{...site,...fire.createCampfireState(site.stones)}]))};
  layoutCache.set(state,layout);rememberSeededItems(state,layout);collisionCache.set(state,indexHulls(layout.solidHulls||layout.rockHulls?dungeonLayout(layout).hulls:rockColliders(layout.placements.boulder)));initializeResourceGrowth(state,layout);return state;
}
export function joinPlayer(state,id){
  if(typeof id!=="string"||!id||id.length>128||["__proto__","constructor","prototype"].includes(id))throw Error("Invalid player identifier");
  if(Object.hasOwn(state.players,id))return state.players[id];
  const n=Object.keys(state.players).length,{spawn:homeSpawn}=definitionForLayout(layoutForWorld(state)).geography.home;
  return state.players[id]={id,motion:createMotion(homeSpawn.x,homeSpawn.z+n*.55,homeSpawn.yaw),slots:Array(slotCount).fill(null),settings:{...walkDefaults},selected:0,equipped:false,lastPocket:0,
    vitality:createVitality(),resting:false,transfer:null,foodAction:null,fishing:null,lastSequence:0,input:{x:0,z:0,faceOnly:false,jumpId:0,tick:state.tick},connected:true};
}
function receive(state,p,item,slot){
  scheduleResourceGrowth(state,item,layoutForWorld(state));forgetWaterDrift(state,item.id);revokeWildlifeOffer(state,item.id);
  p.slots[slot]??=item.id;
  if(slot<leftSlot){p.selected=slot;p.lastPocket=slot;p.equipped=!!handForSlot(state,p,slot,item);}
  else if(slot===rightSlot||item.kind==="pot"){
    if(p.selected<leftSlot)p.lastPocket=p.selected;
    p.selected=slot;p.equipped=true;
  }else if(p.selected<leftSlot&&p.equipped&&!handForSlot(state,p,p.selected))p.equipped=false;
  item.location={type:"inventory",playerId:p.id,slot};itemsChanged(state,[item.id]);
  return accept({id:item.id,slot,hand:handForSlot(state,p,slot,item)});
}
function setSelection(state,p,i){
  if(!slotNumber(i))return reject("Invalid slot");
  if(i>=leftSlot||p.transfer)return reject("Set down hand items directly");
  if(p.slots[i]&&!handForSlot(state,p,i))return reject("Free a hand first");
  if(p.fishing)cancelFishing(state,p);p.equipped=i===p.selected&&p.equipped?false:!!p.slots[i];p.selected=i;p.lastPocket=i;
  return accept();
}
// A compact deterministic fan of off-pit landing points. All candidates
// use the same actual surface resolver as ordinary ground drops, so rejected
// items can never disappear into a wall, rock, or the fire itself.
function pitBounceLandings(state,ids,pos,yaw,hulls,camp){
  const points=[],reserved=Object.values(state.players).flatMap(p=>p.transfer?.pitId===camp.id?p.transfer.landings:[]),
    approach=distance(pos,camp)>.05?Math.atan2(camp.z-pos.z,camp.x-pos.x):yaw;
  for(let i=0;i<ids.length;i++){
    const id=ids[i],kind=state.items[id].kind,side=(i-(ids.length-1)*.5)*.68,wide=kind==="pot"?.32:.15;
    let point=null;
    for(let ring=0;ring<3&&!point;ring++)for(let j=0;j<12&&!point;j++){
      const a=approach+side+(j===0?0:(j%2?1:-1)*Math.ceil(j/2)*Math.PI/6);
      const r=firepitRadius+.40+wide+ring*.35+i*.09;
      const candidate=resolveItemSurface(hulls,{x:camp.x+Math.cos(a)*r,z:camp.z+Math.sin(a)*r,supportId:groundSupport},kind,false);
      if(candidate&&fire.allCampfires(state).every(c=>distance(candidate,c)>firepitRadius+.20)&&points.every(p=>distance(p,candidate)>.29)&&reserved.every(p=>distance(p,candidate)>.22)){
        point={id,x:candidate.x,z:candidate.z,supportId:candidate.supportId,surfaceY:candidate.surfaceY,yaw:Math.atan2(candidate.x-camp.x,candidate.z-camp.z)+(i%2?.27:-.22),burial:.025};
      }
    }
    if(!point)return null;
    points.push(point);
  }
  return points;
}
function removeSlot(state,p,index,id){
  p.slots[index]=slotItems(state,p,index).find(i=>i.id!==id)?.id??null;
  if(p.selected===index)p.equipped=!!p.slots[index];
}
const inUse=(state,id)=>Object.values(state.players).some(p=>p.motion.traversal?.ropeId===id);
function attachRope(state,p,cmd){
  const item=state.items[p.slots[cmd.slot]],hulls=obstacles(state),a=ropeAnchor(hulls,cmd.anchorId,cmd.side);
  if(!item||item.id!==cmd.id||item.kind!=="rope"||item.location.playerId!==p.id||!anchorReachable(p.motion.position,a,hulls))return reject("Move closer to an anchor");
  if(bulkyRightInHands(state,p))return reject("Free your right hand to tie the rope");
  if(occupiedAnchor(state,a.id,item.id)||inUse(state,item.id))return reject("Anchor occupied");
  if(item.rope){
    if(cmd.slot!==leftSlot||item.rope.b||item.rope.a.id===a.id)return reject("Choose another anchor");
    const curve=ropeCurve(item.rope.a,a.point,hulls,a,p.motion.tether?.guide??item.rope.guide);
    if(!curve||curve.length>ropeLength)return reject("Not enough rope");
    removeSlot(state,p,leftSlot,item.id);item.rope={...item.rope,b:a,end:a.point,guide:curve.guide,path:null,grounded:false};item.location={type:"rope"};
  }else{
    if(cmd.slot!==p.selected||!p.equipped||p.slots[leftSlot])return reject("Free your other hand");
    removeSlot(state,p,cmd.slot,item.id);p.lastPocket=cmd.slot;p.equipped=false;p.slots[leftSlot]=item.id;
    item.location={type:"inventory",playerId:p.id,slot:leftSlot};item.rope={a,b:null,end:null,grounded:false};delete p.motion.tether;
  }
  itemsChanged(state,[item.id]);return accept({id:item.id});
}
function untieRope(state,p,cmd){
  const item=state.items[cmd.id],r=item?.rope,hulls=obstacles(state);
  if(!r||item.location.type==="transfer"||inUse(state,item.id)||item.location.type==="inventory"&&item.location.playerId!==p.id)return reject("Rope in use");
  const anchor=cmd.anchorId===r.a.id?r.a:cmd.anchorId===r.b?.id?r.b:null;
  if(bulkyRightInHands(state,p)||!anchorReachable(p.motion.position,anchor,hulls)||p.slots[leftSlot]&&p.slots[leftSlot]!==item.id)return reject("Free your hands and approach the anchor");
  if(r.b){
    item.rope={a:anchor===r.a?r.b:r.a,b:null,end:null,grounded:false,guide:(r.guide??[]).slice().reverse()};delete p.motion.tether;
    p.slots[leftSlot]=item.id;item.location={type:"inventory",playerId:p.id,slot:leftSlot};
  }else{
    const slot=pocketSlot(state,p,{...item,rope:null});
    if(slot<0)return reject("Make space for the coil");
    if(p.slots[leftSlot]===item.id)p.slots[leftSlot]=null;
    delete item.rope;delete p.motion.tether;p.slots[slot]??=item.id;p.selected=slot;p.equipped=true;
    item.location={type:"inventory",playerId:p.id,slot};
  }
  itemsChanged(state,[item.id]);return accept({id:item.id});
}
function beginTetherDrop(state,p,cmd,item){
  if(cmd.slot!==leftSlot||cmd.pitId||!finitePoint(cmd.point))return reject("Aim in a direction");
  const drop=ropeDropPlan({...item.rope,guide:p.motion.tether?.guide??item.rope.guide},p.motion.position,cmd.point,obstacles(state));
  if(!drop)return reject("The rope is obstructed");
  const q=drop.point,profile=dropProfile("rope",p.motion.position,p.motion.yaw,{...cmd.point,surfaceY:p.motion.position.y});
  profile.flight=drop.duration;profile.duration=profile.release+profile.flight;
  const landing={id:item.id,x:q.x,z:q.z,supportId:q.supportId,surfaceY:q.surfaceY,yaw:profile.yaw,burial:.025};
  const transfer={id:item.id,ids:[item.id],slot:leftSlot,hand:"L",point:q,landings:[landing],ropeDrop:true,ropeFlight:drop.frames,...profile,startTick:state.tick,
    releaseTick:state.tick+ticks(profile.release),finishTick:state.tick+ticks(profile.duration)+1};
  item.rope={...item.rope,end:drop.end,paid:drop.curve.length,guide:drop.curve.guide,path:drop.curve.points,grounded:drop.grounded,fall:{from:ropeEndFor(p.motion.position),frames:drop.frames,releaseTick:transfer.releaseTick,finishTick:transfer.finishTick}};
  item.location={type:"transfer",playerId:p.id};p.slots[leftSlot]=null;p.transfer=transfer;itemsChanged(state,[item.id]);return accept({transfer:clone(transfer)});
}
const pitBounceSeconds=.43;
function beginDrop(state,p,cmd){
  if(!slotNumber(cmd.slot)||p.transfer)return reject("Item transfer in progress");
  const item=state.items[p.slots[cmd.slot]],camp=fire.campfireById(state,cmd.pitId),requested=camp??cmd.point;
  if(!item||item.id!==cmd.id||item.location.type!=="inventory"||item.location.playerId!==p.id||item.location.slot!==cmd.slot)return reject("Item no longer available");
  const hand=handForSlot(state,p,cmd.slot,item);if(!hand)return reject("Free a hand first");
  if(ropeAttached(item))return beginTetherDrop(state,p,cmd,item);
  if(cmd.pitId!=null&&!camp)return reject("Unknown firepit");
  if(!finitePoint(requested)||!sameSpace(p.motion.position,requested))return reject("Aim at nearby ground");
  const pos=p.motion.position,pot=item.kind==="pot",pit=!!camp;
  const members=slotItems(state,p,cmd.slot),chosen=!pot&&cmd.all===true?members:[item],ids=chosen.map(i=>i.id);
  const hulls=obstacles(state),drop=pit?null:planItemDrop(state,ids,pos,p.motion.yaw,requested,hulls);
  if(!pit&&!drop)return reject("Choose a reachable landing");
  const point=drop?.point??requested,profile=drop?.profile??dropProfile(item.kind,pos,p.motion.yaw,point),plan=drop?.plan??null;
  let destination=null,pitItems=null,bounceLandings=null;
  if(pit){
    if(profile.reach>pitReach)return reject("Move closer to the firepit");
    if(pot&&profile.reach>.08&&Math.abs(angleDelta(p.motion.yaw,Math.atan2(pos.x-camp.x,pos.z-camp.z)))>.30)return reject("Face the firepit");
    pitItems=fire.planPitItems(camp,chosen,fire.pendingDrops(state,camp.id));
    // A tap is still a deliberate valid interaction. A drag/whole-stack
    // toss is physical: blocked and overflow items rebound instead.
    if(cmd.allowReject!==true&&cmd.all!==true&&pitItems[0].destination==="bounce")return reject(pitItems[0].reason);
    bounceLandings=pitBounceLandings(state,ids,pos,p.motion.yaw,hulls,camp);
    if(!bounceLandings)return reject("Choose a clear area around the firepit");
    destination=pitItems[0].destination;
  }else{
    if(fire.allCampfires(state).some(c=>distance(point,c)<firepitRadius+.10))return reject("Choose clear ground");
  }
  // Incoming props land near the requested point, then join the final
  // compact layout with a visual-only magnetic hop.
  const landings=plan?plan.landings.filter(l=>ids.includes(l.id)).map(l=>{
    if(!plan.pileId||drop.groundBounce)return l;
    const q=resolveItemSurface(hulls,{supportId:l.supportId,x:l.x+(drop.requested.x-point.x)*.65,z:l.z+(drop.requested.z-point.z)*.65},item.kind);
    return q?{...l,x:q.x,z:q.z,surfaceY:q.surfaceY}:l;
  }):bounceLandings??[];
  const impactTick=state.tick+ticks(profile.duration)+1,willBounce=!!drop?.groundBounce||pitItems?.some(e=>e.destination==="bounce");
  const transfer={id:item.id,ids,landings,requested:drop?.requested??{x:requested.x,z:requested.z},fallback:plan?{point,pileId:plan.pileId,landings:plan.landings.filter(l=>ids.includes(l.id))}:null,slot:cmd.slot,hand,pitId:pit?camp.id:null,destination,point:drop?.groundBounce??{x:point.x,z:point.z,...(!pit?{supportId:point.supportId,surfaceY:point.surfaceY}:{})},...profile,startTick:state.tick,
    releaseTick:state.tick+ticks(profile.release),finishTick:impactTick+(willBounce?ticks(pitBounceSeconds):0),...(drop?.groundBounce?{groundBounce:drop.groundBounce,impactTick,bounceFlight:pitBounceSeconds}:{}),...(pit?{pitItems,impactTick,impacted:false,bounceFlight:pitBounceSeconds}:{})};
  if(p.fishing)cancelFishing(state,p);p.transfer=transfer;p.slots[cmd.slot]=members.find(i=>!ids.includes(i.id))?.id??null;
  if(p.selected===cmd.slot)p.equipped=!!p.slots[cmd.slot];
  if(cmd.slot>=leftSlot&&p.selected===cmd.slot){p.selected=p.lastPocket;p.equipped=false;}
  for(const id of ids)state.items[id].location={type:"transfer",playerId:p.id};itemsChanged(state,ids);
  return accept({transfer:clone(transfer)});
}
// Commit accepted items at contact, then let the rejected ones finish
// their short outward bounce. Neither inventory nor a temporary mesh
// owns an item independently of this single transaction.
function impactPit(state,p){
  const t=p.transfer,camp=fire.campfireById(state,t.pitId);
  t.impacted=true;
  const changed=[];
  for(const entry of t.pitItems){
    if(entry.destination==="bounce")continue;
    const item=state.items[entry.id],available=fire.dropAvailability(camp,item);
    let ok=false;
    if(available.ok&&available.destination===entry.destination){
      ok=entry.destination==="stone"?fire.addStone(camp,item.id,entry.index):entry.destination==="pot"?fire.placePot(camp,item.id,t.yaw):
        entry.destination==="fuel"?fire.addFuel(camp,item.id):
        entry.destination==="soup"?fire.addIngredient(camp,fishUnits(item)):fire.beginRoast(camp,item.id,state.tick,entry.index,(x,z)=>!!resolveItemSurface(obstacles(state),{x,z,supportId:groundSupport},item.kind),isFish(item.kind)?(3+fishUnits(item))*tickRate:fire.recipe.roastTicks);
    }
    if(ok){
      item.location=["soup","stone"].includes(entry.destination)?{type:"consumed"}:{type:entry.destination,containerId:t.pitId};
      changed.push(item.id);
    }else entry.destination="bounce";
  }
  if(changed.length)itemsChanged(state,changed);
  if(!t.pitItems.some(e=>e.destination==="bounce")){p.transfer=null;return;}
  t.finishTick=state.tick+ticks(t.bounceFlight);
}
function finishDrop(state,p){
  const t=p.transfer;p.transfer=null;
  if(t.ropeDrop){
    const item=state.items[t.id],l=t.landings[0],r=item.rope;
    delete r.fall;Object.assign(item,{x:l.x,z:l.z,surfaceY:l.surfaceY,supportId:l.supportId,burial:l.burial,rotation:[0,l.yaw,0],location:{type:r.grounded?"ground":"rope"}});
    itemsChanged(state,[item.id]);return;
  }
  if(t.pitId){
    const bounced=new Set(t.pitItems.filter(e=>e.destination==="bounce").map(e=>e.id));
    const landings=t.landings.filter(l=>bounced.has(l.id));
    if(landings.length)commitGroundDrop(state,{pileId:null,landings},obstacles(state));
    return;
  }
  // A nearby pile may have changed in flight. Repick only on the same
  // support; the accepted incoming placements always remain a safe fallback.
  const plan=t.groundBounce?t.fallback:planGroundDrop(state,t.ids,t.requested,t.yaw,obstacles(state));
  commitGroundDrop(state,plan??t.fallback,obstacles(state));
  markWildlifeOffers(state,p,t.ids);

}
// Authenticated player identity is provided by the host, never in a command.
export function execute(state,id,sequence,cmd){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;
  if(!p||!p.connected||!Number.isSafeInteger(sequence)||sequence<=p.lastSequence)return reject("Stale or unknown player command");
  p.lastSequence=sequence;
  if(!cmd||typeof cmd!=="object")return reject("Invalid command");
  if(p.transfer)return reject("Item transfer in progress");
  if(consuming(p.foodAction,state.tick))return reject("Finish eating first");
  if(isTraversing(p.motion))return reject("Stable footing first");
  if(p.fishing&&!["fishReel","fishCancel","select","drop"].includes(cmd.type))return reject("Reel in first");
  const pos=p.motion.position,camp=fire.campfireById(state,cmd.pitId);
  if(cmd.type!=="rest")p.resting=false;
  switch(cmd.type){
    case "fishCast":{
      const rod=state.items[p.slots[rightSlot]];
      if(!rod||rod.id!==cmd.id||p.slots[leftSlot]||!finitePoint(cmd.point)||!startFishing(state,p,rod,cmd.point,obstacles(state)))return reject("Free your other hand and choose fishable water");
      p.equipped=false;return accept({fishing:clone(p.fishing)});
    }
    case "fishReel":return reelFishing(state,p,obstacles(state))?accept({fishing:clone(p.fishing)}):reject("Wait for the float");
    case "fishCancel":cancelFishing(state,p);return accept();

    case "rest":{
      if(p.equipped||!canUseHands(state,p,2))return reject("Free your hands first");
      p.resting=!p.resting;return accept({resting:p.resting});
    }
    case "select":return setSelection(state,p,cmd.slot);
    case "pickup":{
      const item=typeof cmd.id==="string"&&Object.hasOwn(state.items,cmd.id)?state.items[cmd.id]:null;
      if(!ground(item)||item.kind==="openBasket"||item.settlesAt>state.tick)return reject("Item no longer available");
      if(!canUseHands(state,p))return reject("Hands occupied");
      if(!pickupReachable(pos,item,obstacles(state)))return reject("Move a little closer");
      if(isDiscovery(item.kind)){const found=uncoverDiscovery(state,item,pos,obstacles(state));return found?accept({opened:true,discovery:true,id:found.id}):reject("No clear spot");}
      if(item.kind==="basket"){const found=openBasket(state,item,pos,obstacles(state));return found?accept({opened:true,id:found.id}):reject("No clear spot");}
      const picked=planPickup(state,p,cmd.all===true?pileMembers(state,item).filter(i=>!(i.settlesAt>state.tick)&&pickupReachable(pos,i,obstacles(state))):[item]);
      if(!picked.length)return reject(usesHandSlot(item,state.tick)?"Hands occupied":"Hotbar full");
      for(const {item:member,slot} of picked)receive(state,p,member,slot);
      const last=picked.at(-1);return accept({id:item.id,slot:last.slot,hand:handForSlot(state,p,last.slot,last.item),ids:picked.map(a=>a.item.id)});
    }
    case "craft":{
      if(!canUseHands(state,p,2))return reject("Free both hands to craft");
      const result=craftGround(state,cmd.ids,obstacles(state),pos);
      if(result){p.equipped=false;return accept({id:result.id});}return reject("Ingredients no longer within reach");
    }
    case "storeBasket":{
      if(!slotNumber(cmd.slot)||!handForSlot(state,p,cmd.slot))return reject("Hands occupied");
      const basket=state.items[cmd.basketId],item=state.items[p.slots[cmd.slot]];
      if(item?.id!==cmd.id||item.location.type!=="inventory"||item.location.playerId!==p.id||!canStoreBasket(basket,item)||!pickupReachable(pos,basket,obstacles(state)))return reject("Basket or item unavailable");
      const remaining=slotItems(state,p,cmd.slot).filter(i=>i.id!==item.id);
      if(!closeBasket(state,basket,item))return reject("Basket unavailable");
      p.slots[cmd.slot]=remaining[0]?.id??null;if(p.selected===cmd.slot)p.equipped=!!p.slots[cmd.slot];return accept({id:item.id});
    }
    case "drop":return beginDrop(state,p,cmd);
    case "ropeAttach":return attachRope(state,p,cmd);
    case "ropeUntie":return untieRope(state,p,cmd);
    case "ropeMount":{
      if(!canUseHands(state,p,2)||inUse(state,cmd.id))return reject("Free your hands or wait for the rope");
      const item=state.items[cmd.id],plan=ropeTravelPlan(item,obstacles(state));
      if(!plan||!beginRopeTraversal(p.motion,item.id,plan,Number.isFinite(cmd.progress)?cmd.progress:cmd.end,obstacles(state)))return reject("Get closer to the rope");
      p.equipped=false;return accept({id:item.id});
    }
    case "takeFuel":{
      if(!camp)return reject("Unknown firepit");
      if(distance(pos,camp)>pitReach)return reject("Move closer to the firepit");
      if(!canUseHands(state,p))return reject("Free a hand first");
      const next=state.items[camp.fuel.at(-1)?.id];if(!next)return reject("No retrievable fuel");
      const slot=pocketSlot(state,p,next);if(slot<0)return reject("Hotbar full");
      const itemId=fire.takeFuel(camp);if(itemId===null)return reject("No retrievable fuel");
      return receive(state,p,state.items[itemId],slot);
    }
    case "takePot":{
      if(!camp)return reject("Unknown firepit");
      if(distance(pos,camp)>.98)return reject("Move closer to the pot");
      if(!canUseHands(state,p,2))return reject("Hands occupied");
      if(!camp.potId)return reject("Pot no longer available");
      if(!fire.canTakePot(camp,fire.pendingDrops(state,camp.id)))return reject("Finish the soup first");
      const itemId=fire.takePot(camp);if(itemId===null)return reject("Pot no longer available");
      return receive(state,p,state.items[itemId],leftSlot);
    }
    case "stirSoup":case "serveSoup":{
      if(!camp||distance(pos,camp)>pitReach)return reject("Move closer to the pot");
      const hand=availableHand(state,p);if(!hand||p.equipped&&p.selected<leftSlot)return reject("Free a hand first");
      if(!camp.potId)return reject("No pot");
      if(cmd.type==="stirSoup")return fire.beginStir(camp,state.tick)?accept():reject(camp.lit?"Add three mushrooms":"Light the fire first");
      if(!canNourish(p.vitality,"soup"))return reject("Already nourished");
      if(!fire.serve(camp))return reject("Soup not ready");
      p.resting=false;nourish(p.vitality,"soup",state.tick);p.foodAction={kind:"soup",id:null,hand,startTick:state.tick};return accept({servings:camp.servings});
    }
    case "eatFood":case "eatMushroom":{
      const item=state.items[p.slots[p.selected]];
      const food=foodKind(item),hand=handForSlot(state,p,p.selected,item);
      if(!p.equipped||!item||item.id!==cmd.id||!food||!hand)return reject("Equip food");
      if(!canNourish(p.vitality,food))return reject("Already nourished");
      p.resting=false;nourish(p.vitality,food,state.tick);
      const remaining=slotItems(state,p,p.selected).filter(i=>i.id!==item.id);item.location={type:"consumed"};p.slots[p.selected]=remaining[0]?.id??null;p.equipped=!!p.slots[p.selected];p.foodAction={kind:item.kind,id:item.id,hand,startTick:state.tick};itemsChanged(state,[item.id]);return accept();
    }
    case "lightTorch":{
      if(!camp||distance(pos,camp)>pitReach)return reject("Move closer to the firepit");
      const left=handItem(state,p),item=left?.id===cmd.id?left:state.items[p.slots[p.selected]];
      if((left&&left!==item)||item?.id!==cmd.id||(!p.equipped&&left!==item)||handForSlot(state,p,left===item?leftSlot:p.selected,item)!=="L"||!igniteTorch(state,item,camp))return reject("Equip an unlit torch beside a flame");
      if(left!==item){
        p.slots[p.selected]=null;p.equipped=false;p.slots[leftSlot]=item.id;item.location={type:"inventory",playerId:p.id,slot:leftSlot};itemsChanged(state,[item.id]);
      }
      return accept({slot:leftSlot});
    }
    case "light":case "toggleFire":{
      if(!camp)return reject("Unknown firepit");
      if(distance(pos,camp)>pitReach)return reject("Move closer to the firepit");
      if(!canUseHands(state,p))return reject("Free a hand first");
      return (cmd.type==="light"?fire.light(camp):fire.toggle(camp))?accept():reject("Three sticks required");
    }
    default:return reject("Unknown command");
  }
}
export function setInput(state,id,input){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;if(!p?.connected||!input||!Number.isFinite(input.x)||!Number.isFinite(input.z))return false;
  const norm=Math.max(1,Math.hypot(input.x,input.z));
  p.input={x:input.x/norm,z:input.z/norm,faceOnly:input.faceOnly===true,
    jumpId:Number.isSafeInteger(input.jumpId)&&input.jumpId>=0&&input.jumpId<=0xffffffff?input.jumpId:0,tick:state.tick};return true;
}
export function disconnectPlayer(state,id){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;if(!p)return;
  if(p.fishing)cancelFishing(state,p);p.connected=false;p.input={x:0,z:0,faceOnly:false,jumpId:0,tick:state.tick};
}
function catchRopes(state,position,releasedId){
  let cache=ropeCatchCache.get(state);
  if(cache&&cache.revision!==state.itemRevision){
    const ids=changedItemIdsSince(state,cache.revision);
    if(ids&&!ids.some(id=>cache.rows.has(id)||state.items[id]?.kind==="rope"))cache.revision=state.itemRevision;
  }
  if(!cache||cache.revision!==state.itemRevision){
    const rows=new Map();
    for(const item of ropeItems(state)){
      if(item.location.type==="inventory"||item.location.type==="transfer"||!item.rope.b)continue;
      const key=JSON.stringify([item.rope.a,item.rope.b,item.rope.end,item.rope.path]),
        prior=cache?.rows.get(item.id);
      rows.set(item.id,prior?.key===key?prior:{key,item,plan:null});
    }
    cache={revision:state.itemRevision,rows};ropeCatchCache.set(state,cache);
  }
  const result=[];
  for(const [id,row] of cache.rows){
    if(id===releasedId||inUse(state,id))continue;
    const a=row.item.rope.a.point,b=row.item.rope.b.point;
    if(position.x<Math.min(a.x,b.x)-2||position.x>Math.max(a.x,b.x)+2||position.z<Math.min(a.z,b.z)-2||position.z>Math.max(a.z,b.z)+2)continue;
    row.plan??=ropeTravelPlan(row.item,obstacles(state))??false;
    if(row.plan?.type==="zipline")result.push({id,plan:row.plan});
  }
  return result;
}
export function movementMode(state,p,tick=state.tick){
  const kind=potInHands(state,p)?"pot":p.transfer&&tick<p.transfer.releaseTick?state.items[p.transfer.id].kind:null;
  const rope=handItem(state,p)?.rope;
  return {portal:!rope&&!p.transfer&&!consuming(p.foodAction,tick)?dungeonLayout(layoutForWorld(state)).portals:null,kind,rope,dowsing:!!dowsingItem(state,p),catchRopes:canUseHands(state,p,2)&&!p.transfer&&!consuming(p.foodAction,tick)?(position,released)=>catchRopes(state,position,released):null,obstacles:obstacles(state),vegetation:vegetationForLayout(layoutForWorld(state)),exhausted:!!p.vitality?.exhausted,locked:!!p.transfer?.pitId&&kind==="pot",jumpAllowed:!branchInHands(state,p)&&!rope&&!p.transfer&&!consuming(p.foodAction,tick)&&kind!=="pot",lowStepAllowed:!rope&&!p.transfer&&!consuming(p.foodAction,tick)};
}
export function advancePlayerMotion(motion,dt,input,mode,settings=walkDefaults,view=null){
  const before={...motion.position},space=pointSpace(before);
  const strength=Math.hypot(input.x,input.z),
    local=space===forestSpace?mode.vegetation?.motionAt(motion.position,motion.supportId):null,pace=terrainPace(local??{}),
    cap=Math.min(mode.dowsing?.48:1,mode.exhausted?.73:1,pace.cap),factor=strength>cap?cap/strength:1;
  const drive=ropeLimitDrive(mode.rope,motion.position,factor===1?input:{...input,x:input.x*factor,z:input.z*factor},mode.obstacles,motion);
  // The already-planted stride finishes normally. The next stride obeys
  // the new gait immediately instead of continuing to sprint in foliage.
  if(pace.cap<.99){motion.pace=Math.min(motion.pace,pace.cap);if(pace.cap<.65)motion.slopeMomentum=Math.min(0,motion.slopeMomentum??0);}
  const adjusted=pace.speed===1?settings:{...settings,speed:settings.speed*pace.speed};
  const oldAir=motion.traversal?.kind==="air"&&motion.velocityY<0&&!motion.traversal.slopeSlide&&mode.catchRopes?{position:{...motion.position},released:motion.traversal.releasedRopeId}:null;
  const changed=advanceMotion(motion,dt,mode.locked?{x:0,z:0}:drive,mode.locked?false:input.faceOnly,mode.kind,adjusted,view,mode.obstacles,input.jumpId??0,mode.jumpAllowed!==false&&!mode.locked,mode.lowStepAllowed!==false,true);
  if(oldAir&&(motion.traversal?.kind==="air"||motion.traversal?.kind==="landing")&&!motion.traversal.slopeSlide){
    for(const {id,plan} of mode.catchRopes(motion.position,oldAir.released)){
      const hit=ropeAirCatch(plan,oldAir.position,motion.position,mode.obstacles);
      if(hit&&beginRopeTraversal(motion,id,plan,hit.progress,mode.obstacles,true)){
        view?.traverse?.(dt,motion,motion.traversal,mode.obstacles);break;
      }
    }
  }
  const clamped=clampInSpace(before,motion.position);
  if(clamped!==motion.position)Object.assign(motion,createMotion(clamped.x,clamped.z,motion.yaw));
  const arrival=portalCrossing(mode.portal,before,motion.position,motion,mode.obstacles);
  if(arrival){
    const serial=(motion.spaceSerial??0)+1,lastJumpId=motion.lastJumpId,traversalSerial=motion.traversalSerial;
    Object.assign(motion,createMotion(arrival.x,arrival.z,arrival.yaw,mode.obstacles),{spaceId:arrival.spaceId,spaceSerial:serial,lastJumpId,traversalSerial});
    view?.idle?.(dt,motion);return true;
  }
  return changed;
}
export function movePlayer(state,p,view=null){
  const input=p.connected&&state.tick-p.input.tick<=ticks(.30)?p.input:{x:0,z:0,faceOnly:false};
  const m=p.motion,old={x:m.position.x,z:m.position.z},serial=m.traversalSerial,prior=m.traversal;
  if(Math.hypot(input.x,input.z)>.06||input.jumpId>(m.lastJumpId??0)){p.resting=false;if(p.fishing)cancelFishing(state,p);}
  const changed=advancePlayerMotion(m,tickSeconds,input,movementMode(state,p),p.settings??walkDefaults,view);
  if(m.traversal?.kind==="rope"&&prior?.kind!=="rope")p.equipped=false;
  const speed=sameSpace(m.position,old)?Math.hypot(m.position.x-old.x,m.position.z-old.z)/tickSeconds:0,near=fire.allCampfires(state).find(c=>(c.lit||c.ember>0)&&distance(m.position,c)<2.8);
  const rest=p.resting&&!m.step&&!m.traversal&&!m.walking&&!p.transfer&&!consuming(p.foodAction,state.tick);
  updateVitality(p.vitality??=createVitality(),{tick:state.tick,dt:tickSeconds,speed,runEffort:Math.max(0,Math.min(1,(m.pace-.80)/.20)),traversal:m.traversal,
    started:m.traversalSerial!==serial,landingImpact:m.traversal?.kind==="landing"&&prior?.kind==="air"?landingInjuryImpact(m.traversal.impact,prior.jump):0,
    resting:rest,warmth:!!near,
    flame:!!near?.lit&&distance(m.position,near)<firepitRadius*.75&&m.position.y<(near.y??surfaceAt(near.x,near.z).y)+.5,
    brambleId:vegetationForLayout(layoutForWorld(state)).brambleAt(m.position),runRequested:Math.hypot(input.x,input.z)>.86});
  return changed;
}
export function advanceWorld(state){
  state.tick++;
  advanceTorches(state);
  if(state.tick%(tickRate*5)===0&&Object.keys(state.wildlifeOffers??{}).length)pruneWildlifeOffers(state);
  advanceWildlife(state,layoutForWorld(state));
  if(state.tick%6===0&&Object.keys(state.floatingItems??{}).length)advanceFloatingItems(state,obstacles(state));
  if(state.tick%tickRate===0)advanceResourceGrowth(state,layoutForWorld(state));
  for(const p of Object.values(state.players)){
    if(p.fishing)advanceFishing(state,p,obstacles(state));
    if(p.transfer?.pitId&&!p.transfer.impacted&&state.tick>=p.transfer.impactTick)impactPit(state,p);
    if(p.transfer&&state.tick>=p.transfer.finishTick)finishDrop(state,p);
    if(p.retiring&&!p.transfer)retirePlayer(state,p.id);
  }
  for(const camp of fire.allCampfires(state)){
  if(!camp.lit&&!camp.ember&&!camp.stirUntil&&!camp.roasts.length)continue;
  const consumed=fire.advance(camp,tickSeconds);
  if(consumed!==null){state.items[consumed].location={type:"consumed"};itemsChanged(state,[consumed]);}
  for(const r of fire.advanceCooking(camp,state.tick)){
    const item=state.items[r.id];Object.assign(item,{cooked:r.cooked,x:r.x,z:r.z,supportId:groundSupport,surfaceY:surfaceAt(r.x,r.z).y,burial:.025,location:{type:"ground"}});itemsChanged(state,[item.id]);
  }
  }
}
export function snapshot(state){return clone(state);}
export function persistentCheckpoint(state){layoutForWorld(state);return compactWorld(state);}
export function persistentItemChanges(state){layoutForWorld(state);return changedSeededItems(state);}
const compatibleWildlife=(changes,version)=>version>=68?changes:Object.fromEntries(Object.entries(changes??{}).filter(([id])=>!id.startsWith("bird:")));
export function restoreWorld(data){
  if(![56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,protocolVersion].includes(data?.version)||!supportedLayoutVersions.includes(data.layoutVersion))throw Error("Incompatible world version");
  if(data.format==="seed+changes"){
    const state=createWorld(data.seed,generateLayout(data.seed,checkpointLayoutVersion(data.layoutVersion)));
    applyWorldChanges(state,data.changes);
    Object.assign(state,{tick:data.tick,itemRevision:data.itemRevision,resourceGrowth:clone(data.resourceGrowth??null),berryGrowth:clone(data.berryGrowth??{}),floatingItems:clone(data.floatingItems??{}),fishStocks:clone(data.fishStocks??{}),wildlifeOffers:clone(data.wildlifeOffers??{}),featherFalls:clone(data.featherFalls??[]),wildlife:restoreWildlife(state.wildlife,compatibleWildlife(clone(data.wildlife??{}),data.version)),players:clone(data.players),campfire:clone(data.campfire),campfires:clone(data.campfires??{})});
    return upgradeWorld(state,data.version,true);
  }
  const state=clone(data);
  if(state.layoutVersion===42||state.layoutVersion===43){
    const prior=state.layoutVersion;
    state.layoutVersion=checkpointLayoutVersion(prior);
    for(const item of layoutForWorld(state).items)if((item.id.startsWith("hollow:")||prior===42&&item.id.startsWith("cave:"))&&!state.items[item.id])state.items[item.id]={...clone(item),location:{type:"ground"}};
  }
  return upgradeWorld(state,data.version);
}
function reseatHollowGround(state){
  const hulls=obstacles(state);
  for(const item of Object.values(state.items)){
    if(!ground(item)||item.supportId!==groundSupport||!localGroundProfile(hulls,item.x,item.z))continue;
    const y=groundSurface(hulls,item.x,item.z).y;
    if(Math.abs(y-(item.surfaceY??y))>.001){item.surfaceY=y;itemsChanged(state,[item.id]);}
  }
  for(const p of Object.values(state.players)){
    const m=p.motion,q=m.position;if(m.supportId!=="ground"||m.traversal||!localGroundProfile(hulls,q.x,q.z))continue;
    const y=groundSurface(hulls,q.x,q.z).y;
    if(Math.abs(q.y-y)>.045)Object.assign(m,createMotion(q.x,q.z,m.yaw,hulls),{lastJumpId:m.lastJumpId,spaceSerial:m.spaceSerial,traversalSerial:m.traversalSerial});
  }
}
function upgradeWorld(state,version,wildlifeReady=false){
  reseatHollowGround(state);
  if(!state.wildlife){state.wildlife=createWildlife(layoutForWorld(state));wildlifeReady=true;}state.wildlifeOffers??={};state.featherFalls??=[];
  initializeResourceGrowth(state,layoutForWorld(state));delete state.berryGrowth;
  if(version===protocolVersion||version===80||version===81||version===82||version===83||version===84||version===85){state.version=protocolVersion;return state;}
  state.fishStocks??={};for(const p of Object.values(state.players))p.fishing??=null;
  if(version===58){for(const p of Object.values(state.players))if(p.fishing)cancelFishing(state,p);state.version=protocolVersion;return state;}
  if(version===61||version===62||version===63||version===64||version===65||version===66||version===67||version===68||version===69||version===70||version===71||version===72||version===73||version===74||version===75||version===76||version===77||version===78||version===79){if(!wildlifeReady)state.wildlife=restoreWildlife(createWildlife(layoutForWorld(state)),compatibleWildlife(wildlifeCheckpoint(state.wildlife),version));state.version=protocolVersion;return state;}
  if(version===57||version===59||version===60){state.version=protocolVersion;return state;}
  state.version=protocolVersion;
  for(const p of Object.values(state.players)){
    p.slots.length=slotCount;p.slots[rightSlot]=null;
    const old=state.items[p.slots[leftSlot]];
    if(old?.kind==="branch"){
      p.slots[leftSlot]=null;p.slots[rightSlot]=old.id;old.location.slot=rightSlot;
      if(p.selected===leftSlot)p.selected=rightSlot;
      itemsChanged(state,[old.id]);
    }
    if(p.transfer?.slot===leftSlot&&state.items[p.transfer.id]?.kind==="branch")p.transfer.slot=rightSlot;
  }
  return state;
}
// A local session is the same authority a Colyseus room will own. The browser
// may supply presentation callbacks; a server never needs them.
export function createSession(state=createWorld()){
  const moved=new Set();
  return {state,join:id=>joinPlayer(state,id),
    command:(id,sequence,cmd)=>execute(state,id,sequence,cmd),
    input:(id,input)=>setInput(state,id,input),
    move(id,view=null){
      if(moved.has(id)||!Object.hasOwn(state.players,id))return false;
      moved.add(id);return movePlayer(state,state.players[id],view);
    },
    tick(){
      for(const p of Object.values(state.players))if(!moved.has(p.id))movePlayer(state,p);
      advanceWorld(state);moved.clear();
    },
    snapshot:()=>snapshot(state),checkpoint:()=>persistentCheckpoint(state)
  };
}

// Permanent room exit releases pocket items rather than leaving them locked
// to an absent session. In-flight accepted transfers finish normally.
export function retirePlayer(state,id){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;if(!p)return;
  disconnectPlayer(state,id);p.retiring=true;
  const slots=inventorySlots(state,p);
  for(let i=0;i<p.slots.length;i++){
    const members=slots[i];if(!members.length)continue;
    if(members[0].rope){
      const item=members[0],q=resolveItemSurface(obstacles(state),{...p.motion.position,supportId:groundSupport},"rope",true);
      if(q){item.rope.end={x:q.x,y:q.surfaceY+.06,z:q.z};delete item.rope.path;item.rope.grounded=true;Object.assign(item,{x:q.x,z:q.z,surfaceY:q.surfaceY,supportId:q.supportId,location:{type:"ground"}});}
      else{item.rope.end=ropeEndFor(p.motion.position);delete item.rope.path;item.rope.grounded=false;item.location={type:"rope"};}
      itemsChanged(state,[item.id]);p.slots[i]=null;continue;
    }
    const angle=p.motion.yaw+i*1.25,position=p.motion.position;
    let x=position.x+.48*Math.sin(angle),z=position.z+.48*Math.cos(angle);
    const camp=fire.allCampfires(state).find(c=>distance({x,z},c)<firepitRadius+.12),r=firepitRadius+.12;
    if(camp){const d=distance({x,z},camp);x=camp.x+(d>1e-6?(x-camp.x)/d*r:r);z=camp.z+(d>1e-6?(z-camp.z)/d*r:0);}
    const ids=members.map(i=>i.id),hulls=obstacles(state),supportId=p.motion.supportId??groundSupport;
    let plan=null;
    for(const q of [{x,z,supportId},{...position,supportId},...Array.from({length:24},(_,j)=>{
      const a=angle+j*Math.PI/4,r=.65+Math.floor(j/8)*.65;return {x:position.x+Math.sin(a)*r,z:position.z+Math.cos(a)*r,supportId:groundSupport};
    }),{...definitionForLayout(layoutForWorld(state)).geography.home.spawn,supportId:groundSupport}]){
      const point=resolveItemSurface(hulls,q,members[0].kind,true);
      if(point&&(plan=planGroundDrop(state,ids,point,angle,hulls)))break;
    }
    if(!plan)throw Error("No safe inventory release location");
    commitGroundDrop(state,plan,hulls);
    p.slots[i]=null;
  }
  if(!p.transfer)delete state.players[id];
}
