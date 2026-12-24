// IDs stay individual: a pocket slot points to its leading item, while all
// stack members share the same authoritative inventory location.
export const stackLimit=4;
export const sameItem=(a,b)=>!!a&&!!b&&a.kind===b.kind&&!!a.cooked===!!b.cooked;
const ground=i=>i?.location.type==="ground";
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export function slotItems(state,player,slot){
  const head=state.items[player.slots[slot]];
  if(!head)return [];
  if(slot===4)return [head];
  return [head,...Object.values(state.items).filter(i=>i.id!==head.id&&i.location.type==="inventory"&&i.location.playerId===player.id&&i.location.slot===slot)];
}
export function pocketSlot(state,player,item){
  const order=[player.selected,...[0,1,2,3].filter(i=>i!==player.selected)].filter(i=>i<4);
  for(const s of order){
    if(sameItem(state.items[player.slots[s]],item)&&slotItems(state,player,s).length<stackLimit)return s;
  }
  return order.find(s=>!player.slots[s])??-1;
}
export function pileMembers(state,item){
  if(!ground(item))return [];
  const id=item.location.containerId;
  if(!id||!id.startsWith("pile:"))return [item];
  return [item,...Object.values(state.items).filter(i=>i.id!==item.id&&ground(i)&&i.location.containerId===id&&sameItem(i,item))];
}
export function pileTarget(state,item,point){
  if(item.kind==="pot")return {point,existing:[]};
  const radius=item.kind==="stick"?.56:.43;
  let near=null,best=radius;
  for(const i of Object.values(state.items)){
    if(!ground(i)||!sameItem(i,item))continue;
    const d=distance(i,point);if(d<best){best=d;near=i;}
  }
  if(!near)return {point,existing:[]};
  const existing=pileMembers(state,near);
  return {point:{x:existing.reduce((s,i)=>s+i.x,0)/existing.length,z:existing.reduce((s,i)=>s+i.z,0)/existing.length},existing};
}
// One deterministic bunch placement used by the preview and the authority.
// No serializing a separate pile object, no lost item IDs, no physics loop.
export function planGroundDrop(state,ids,requested,yaw){
  const item=state.items[ids[0]],{point,existing}=pileTarget(state,item,requested);
  const grouped=item.kind!=="pot"&&(ids.length>1||existing.length>0);
  const pileId=grouped?(existing[0]?.location.containerId??"pile:"+(existing[0]?.id??ids[0])+":"+state.tick):null;
  const landings=ids.map((id,i)=>{
    const n=existing.length+i,a=yaw+n*2.39996323;
    const radius=grouped&&n>0?(item.kind==="stick"?.08:.12)+.038*(n%5):0;
    const lift=grouped?Math.min(1.0,Math.floor(n/5)*.36+(n%3)*.09):0;
    return {id,x:point.x+Math.cos(a)*radius,z:point.z+Math.sin(a)*radius,yaw:grouped?a:yaw,burial:.025-lift};
  });
  return {point,existing:existing.map(i=>i.id),pileId,landings};
}
export function commitGroundDrop(state,plan){
  if(plan.pileId)for(const id of plan.existing){
    const item=state.items[id];if(ground(item))item.location={type:"ground",containerId:plan.pileId};
  }
  for(const l of plan.landings){
    const item=state.items[l.id];Object.assign(item,{x:l.x,z:l.z,rotation:[item.rotation[0],l.yaw,item.rotation[2]],burial:l.burial,location:plan.pileId?{type:"ground",containerId:plan.pileId}:{type:"ground"}});
  }
  state.itemRevision++;
}
