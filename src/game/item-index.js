import { createSpatialIndex,around } from "./spatial.js";

// Derived, disposable view of the authoritative item table. Transactions
// update only changed items; snapshot restores and network revision jumps
// rebuild from plain state. Never serialize buckets or duplicate ownership.
const caches=new WeakMap(),journals=new WeakMap();
const keyOf=l=>l.type==="inventory"?JSON.stringify([l.playerId,l.slot]):(l.type==="ground"||l.type==="basket")&&l.containerId?l.containerId:null;
function create(state){
  const grid=createSpatialIndex(3),groups=new Map(),entries=new Map();let order=0;
  function update(item){
    const prior=entries.get(item.id),rank=prior?.rank??order++;
    if(prior?.group!=null){const set=groups.get(prior.group);set.delete(item.id);if(!set.size)groups.delete(prior.group);}
    const group=keyOf(item.location);
    if(group!=null){let set=groups.get(group);if(!set)groups.set(group,set=new Set());set.add(item.id);}
    if(item.location.type==="ground")grid.set(item.id,item,around(item.x,item.z),rank);
    else grid.remove(item.id);
    entries.set(item.id,{item,group,rank});
  }
  for(const item of Object.values(state.items))update(item);
  return {revision:state.itemRevision,update,near:(x,z,r)=>grid.query(around(x,z,r)),
    members:key=>[...(groups.get(key)??[])].map(id=>entries.get(id)).sort((a,b)=>a.rank-b.rank).map(e=>e.item)};
}
export function itemIndex(state){
  let cache=caches.get(state);
  if(!cache||cache.revision!==state.itemRevision){cache=create(state);caches.set(state,cache);}
  return cache;
}
export function itemsChanged(state,ids){
  const cache=caches.get(state),current=state.itemRevision;
  state.itemRevision++;
  let journal=journals.get(state);if(!journal||journal.last!==current){journal={last:current,rows:[]};journals.set(state,journal);}
  journal.rows.push({revision:state.itemRevision,ids:[...ids]});journal.last=state.itemRevision;
  if(journal.rows.length>256)journal.rows.shift();
  if(cache?.revision!==current)return;
  for(const id of ids)cache.update(state.items[id]);
  cache.revision=state.itemRevision;
}
export const inventoryMembers=(state,playerId,slot)=>itemIndex(state).members(JSON.stringify([playerId,slot]));

// A bounded journal avoids rescanning the entire world during routine
// replication. A checkpoint or a gap falls back to a seed comparison.
export function changedItemIdsSince(state,revision){
  if(revision===state.itemRevision)return [];
  const j=journals.get(state);
  if(!j||j.last!==state.itemRevision||!j.rows.length||revision<j.rows[0].revision-1)return null;
  return [...new Set(j.rows.filter(row=>row.revision>revision).flatMap(row=>row.ids))];
}
