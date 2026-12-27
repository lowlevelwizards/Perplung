import { isTorchKind } from "./catalog.js";
import { itemIndex,inventoryMembers,itemsChanged } from "./item-index.js";
import { resolveItemSurface,itemSupport,itemSurfaceY,dropReachable,waterSupport } from "./item-surfaces.js";
import { recipeBook } from "./crafting.js";
import { dropProfile } from "./actions.js";
import { beginWaterDrift,floatBurial } from "./floating-items.js";
// IDs stay individual: a pocket slot points to its leading item, while all
// stack members share the same authoritative inventory location.
export const stackLimit=4;
export const sameItem=(a,b)=>!!a&&!!b&&a.kind===b.kind&&a.kind!=="branch"&&!isTorchKind(a.kind)&&!a.rope&&!b.rope&&!!a.cooked===!!b.cooked;
const ground=i=>i?.location.type==="ground";
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
// Derive from the shared item index, keeping the representative first.
export function slotItems(state,player,slot){
  if(!Object.hasOwn(player.slots,slot))return undefined;
  const id=player.slots[slot],members=state.items[id]?[state.items[id]]:[];
  if(slot<4)for(const item of inventoryMembers(state,player.id,slot))
    if(item.id!==id)members.push(item);
  return members;
}
export const inventorySlots=(state,player)=>player.slots.map((_,slot)=>slotItems(state,player,slot));
function availablePocket(slots,selected,item){
  const order=[selected,...[0,1,2,3].filter(i=>i!==selected)].filter(i=>i<4);
  for(const s of order)if(sameItem(slots[s][0],item)&&slots[s].length<stackLimit)return s;
  return order.find(s=>!slots[s].length)??-1;
}
export function pocketSlot(state,player,item,slots=inventorySlots(state,player)){
  return availablePocket(slots,player.selected,item);
}
export const handSlot=4;
export const handItem=(state,p)=>state.items[p.slots[handSlot]];
export const potInHands=(state,p)=>handItem(state,p)?.kind==="pot";
export const branchInHands=(state,p)=>handItem(state,p)?.kind==="branch";
export const bulkyRightInHands=(state,p)=>potInHands(state,p)||branchInHands(state,p);
export const usesHandSlot=(item,tick)=>item?.kind==="pot"||item?.kind==="branch"||!!item?.rope||item?.kind==="torch"&&item.burnUntil>tick;
export function planPickup(state,player,members){
  const slots=inventorySlots(state,player),assignments=[];
  let selected=player.selected;
  for(const item of members){
    const bulky=usesHandSlot(item,state.tick);
    if(bulky&&slots[4].length)break;
    const slot=bulky?4:availablePocket(slots,selected,item);
    if(slot<0)break;
    slots[slot].push(item);assignments.push({item,slot});selected=slot;
  }
  return assignments;
}
export function pileMembers(state,item){
  if(!ground(item))return [];
  const id=item.location.containerId;
  if(!id||!id.startsWith("pile:"))return [item];
  return [item,...itemIndex(state).members(id).filter(i=>i.id!==item.id&&ground(i)&&i.location.containerId===id&&sameItem(i,item))];
}
export function pileTarget(state,item,point){
  if(item.kind==="pot"||item.kind==="branch"||item.rope||isTorchKind(item.kind)||itemSupport(point)===waterSupport)return {point,existing:[]};
  const radius=item.kind==="stick"?.56:.43;
  let near=null,best=radius;
  for(const i of itemIndex(state).near(point.x,point.z,radius)){
    if(!ground(i)||!sameItem(i,item)||itemSupport(i)!==itemSupport(point)||Math.abs(itemSurfaceY(i)-itemSurfaceY(point))>.24)continue;
    const d=distance(i,point);if(d<best){best=d;near=i;}
  }
  if(!near)return {point,existing:[]};
  const existing=pileMembers(state,near);
  return {point:{...point,x:existing.reduce((s,i)=>s+i.x,0)/existing.length,z:existing.reduce((s,i)=>s+i.z,0)/existing.length},existing};
}
// One deterministic bunch placement used by the preview and the authority.
// No serializing a separate pile object, no lost item IDs, no physics loop.
export function planGroundDrop(state,ids,requested,yaw,colliders=[],target=pileTarget(state,state.items[ids[0]],requested)){
  const resolved=resolveItemSurface(colliders,target.point,state.items[ids[0]].kind,false);
  if(!resolved||target.existing.length&&resolved.supportId!==itemSupport(target.point))return target.existing.length?planGroundDrop(state,ids,requested,yaw,colliders,{point:requested,existing:[]}):null;
  target={...target,point:resolved};
  const item=state.items[ids[0]],{point,existing}=target;
  const grouped=item.kind!=="pot"&&(ids.length>1||existing.length>0);
  const pileId=grouped&&point.supportId!==waterSupport?(existing[0]?.location.containerId??"pile:"+(existing[0]?.id??ids[0])+":"+state.tick):null;
  // Repack existing members as well as incoming ones. Keep the center
  // fixed and the sticks' long axes aligned to the existing bundle.
  const members=[...existing.map(i=>i.id),...ids],axis=item.kind==="stick"?(existing[0]?.rotation[1]??yaw):yaw;
  const offsets=members.map((id,n)=>{
    if(!grouped)return {id,dx:0,dz:0,yaw,burial:.025};
    if(item.kind==="stick"){
      const layer=Math.floor(n/4),within=n%4,rowCount=Math.min(4,members.length-layer*4);
      const side=(within-(rowCount-1)*.5)*.074,long=Math.sin(n*2.399963)*.045;
      return {id,dx:Math.cos(axis)*long+Math.sin(axis)*side,dz:-Math.sin(axis)*long+Math.cos(axis)*side,
        yaw:axis+Math.sin(n*2.4)*.12,burial:.025-Math.min(1.45,layer*.62+(n%2)*.09)};
    }
    const a=yaw+n*2.39996323,r=n===0?0:.095+.067*Math.sqrt(n);
    return {id,dx:Math.cos(a)*r,dz:Math.sin(a)*r,yaw:a,burial:.025-Math.min(.95,Math.floor(n/6)*.28+(n%3)*.075)};
  });
  const cx=offsets.reduce((s,i)=>s+i.dx,0)/offsets.length,cz=offsets.reduce((s,i)=>s+i.dz,0)/offsets.length;
  // A pile may compact a little on a ledge, but every member needs real
  // supporting material. If a merge cannot fit, preserve the existing pile.
  for(const compact of [1,.78,.55]){
    const landings=offsets.map(({id,dx,dz,yaw,burial})=>{
      const q=resolveItemSurface(colliders,{x:point.x+(dx-cx)*compact,z:point.z+(dz-cz)*compact,supportId:point.supportId},item.kind);
      return q&&q.supportId===point.supportId?{id,x:q.x,z:q.z,supportId:q.supportId,surfaceY:q.surfaceY,yaw,burial:q.supportId===waterSupport?floatBurial(item.kind):burial}:null;
    });
    if(landings.every(Boolean)&&landings.every(l=>Math.abs(l.surfaceY-point.surfaceY)<.19))
      return {point,existing:existing.map(i=>i.id),pileId,landings};
  }
  return existing.length?planGroundDrop(state,ids,requested,yaw,colliders,{point:requested,existing:[]}):null;
}
export function commitGroundDrop(state,plan,colliders=[]){
  for(const l of plan.landings){
    const item=state.items[l.id];Object.assign(item,{x:l.x,z:l.z,supportId:l.supportId,surfaceY:l.surfaceY,rotation:[item.rotation[0],l.yaw,item.rotation[2]],burial:l.burial,location:plan.pileId?{type:"ground",containerId:plan.pileId}:{type:"ground"}});
    if(l.supportId===waterSupport)beginWaterDrift(state,item,colliders);
  }
  itemsChanged(state,plan.landings.map(l=>l.id));
}

// Bounding circles are intentionally conservative: only a substantial
// overlap with a different item triggers a rebound. Compatible crafting
// ingredients and matching piles keep their existing contact behavior.
const footprint={stick:.72,branch:.95,torch:.72,burntTorch:.72,pot:.60,basket:.50,openBasket:.50,cloth:.63,thread:.55,rope:1.02,stone:.53,mushroom:.45,berry:.48};
const radius=i=>(footprint[i.kind]??.50)*Math.max(i.scale?.[0]??.3,i.scale?.[2]??.3);
const compatible=(a,b)=>recipeBook.some(r=>r.ingredients.includes(a.kind)&&r.ingredients.includes(b.kind)&&a.kind!==b.kind);
function overlapping(state,item,point){
  return itemIndex(state).near(point.x,point.z,1.1).filter(i=>i.id!==item.id&&ground(i)&&!sameItem(i,item)&&!compatible(i,item)&&
    itemSupport(i)===itemSupport(point)&&Math.abs(itemSurfaceY(i)-itemSurfaceY(point))<.16&&distance(i,point)<.64*(radius(item)+radius(i)))
    .sort((a,b)=>distance(a,point)-distance(b,point)||a.id.localeCompare(b.id))[0];
}
function reboundDrop(state,ids,item,position,yaw,surface,colliders){
  if(itemSupport(surface)===waterSupport)return null;
  const hit=overlapping(state,item,surface);if(!hit)return null;
  const dx=surface.x-hit.x,dz=surface.z-hit.z,angle=Math.hypot(dx,dz)>.035?Math.atan2(dz,dx):Math.atan2(surface.z-position.z,surface.x-position.x);
  for(const multiplier of [1.05,1.40,1.75])for(const offset of [0,.55,-.55,1.1,-1.1,Math.PI]){
    const a=angle+offset,r=(radius(item)+radius(hit)+.16)*multiplier;
    const q=resolveItemSurface(colliders,{x:hit.x+Math.cos(a)*r,z:hit.z+Math.sin(a)*r,supportId:surface.supportId},item.kind,false);
    if(!q||q.supportId!==surface.supportId||Math.abs(q.surfaceY-surface.surfaceY)>.20||overlapping(state,item,q))continue;
    const plan=planGroundDrop(state,ids,q,dropProfile(item.kind,position,yaw,surface).yaw,colliders,{point:q,existing:[]});
    if(plan&&plan.landings.every(l=>!overlapping(state,item,l))&&dropReachable(position,q,item.kind,dropProfile(item.kind,position,yaw,q),colliders))return {plan,hit};
  }
  return null;
}

// Both drag preview and the authoritative command choose the same support,
// pile and flight profile. The camera supplies a request, not a destination.
export function planItemDrop(state,ids,position,yaw,requested,colliders){
  const item=state.items[ids[0]];if(!item)return null;
  const surface=resolveItemSurface(colliders,requested,item.kind,true);
  if(!surface)return null;
  let profile=dropProfile(item.kind,position,yaw,surface);
  let plan=planGroundDrop(state,ids,surface,profile.yaw,colliders);
  if(!plan)return null;
  const bounce=!plan.existing.length?reboundDrop(state,ids,item,position,yaw,surface,colliders):null;
  if(bounce){
    const contact={...surface,lift:Math.min(.20,radius(bounce.hit)*.43)};
    if(!dropReachable(position,surface,item.kind,profile,colliders))return null;
    return {requested:surface,point:bounce.plan.point,profile,plan:bounce.plan,groundBounce:contact};
  }
  profile=dropProfile(item.kind,position,yaw,plan.point);
  if(!dropReachable(position,surface,item.kind,dropProfile(item.kind,position,yaw,surface),colliders)||
     !dropReachable(position,plan.point,item.kind,profile,colliders))return null;
  return {requested:surface,point:plan.point,profile,plan};
}
