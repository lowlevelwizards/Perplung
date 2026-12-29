import {renewableGroup} from "./catalog.js";
import { createSpatialIndex,around } from "./spatial.js";

// Derived, disposable view of the authoritative item table. Transactions
// update only changed items; restores rebuild from plain state. Never
// serialize spatial buckets, category groups or revision history.
const caches=new WeakMap(),journals=new WeakMap();
export const resourceSource=id=>id.split("~")[0];
export const berrySource=resourceSource;
const keyOf=l=>l.type==="inventory"?JSON.stringify([l.playerId,l.slot]):(l.type==="ground"||l.type==="basket")&&l.containerId?l.containerId:null;
function create(state){
  const grid=createSpatialIndex(3),groups=new Map(),kinds=new Map(),families=new Map(),entries=new Map();let order=0;
  function membership(map,id,from,to){
    if(from===to)return;
    if(from!=null){const set=map.get(from);set?.delete(id);if(!set?.size)map.delete(from);}
    if(to!=null){let set=map.get(to);if(!set)map.set(to,set=new Set());set.add(id);}
  }
  function update(item,id=item?.id){
    const prior=entries.get(id),rank=prior?.rank??order++,group=item?keyOf(item.location):null,
      kind=item?.kind,family=renewableGroup(kind)?resourceSource(id):null,ground=item?.location.type==="ground";
    membership(groups,id,prior?.group,group);membership(kinds,id,prior?.kind,kind);membership(families,id,prior?.family,family);
    if(ground){
      if(!prior?.ground||prior.x!==item.x||prior.z!==item.z||prior.item!==item)grid.set(id,item,around(item.x,item.z),rank);
    }else if(prior?.ground)grid.remove(id);
    if(item)entries.set(id,{item,group,kind,family,rank,ground,x:item.x,z:item.z});
    else entries.delete(id);
  }
  function members(map,key){
    return [...(map.get(key)??[])].map(id=>entries.get(id)).sort((a,b)=>a.rank-b.rank).map(e=>e.item);
  }
  for(const item of Object.values(state.items))update(item);
  return {revision:state.itemRevision,update,near:(x,z,r)=>grid.query(around(x,z,r)),
    members:key=>members(groups,key),kind:key=>members(kinds,key),resourceFamily:key=>members(families,key),berryFamily:key=>members(families,key)};
}
export function itemIndex(state){
  let cache=caches.get(state);
  if(!cache||cache.revision!==state.itemRevision){cache=create(state);caches.set(state,cache);}
  return cache;
}

// Both a single authoritative transaction and a decoded Colyseus patch
// can advance a revision. A patch may cover multiple transactions (or
// no visible item fields); its complete dirty ID set spans that interval.
// An unknown gap returns null rather than inventing missing changes.
export function createItemJournal(limit=256){
  let last=null,rows=[];
  return {
    record(from,to,ids){
      if(to<=from)return;
      if(last!==from)rows=[];
      const changed=[...new Set(ids)];rows.push({from,to,ids:changed});last=to;
      if(rows.length>limit)rows.shift();
      return changed;
    },
    since(from,to){
      if(from===to)return [];
      if(from>to||last!==to||!rows.length||from<rows[0].from)return null;
      // Routine callers are one patch/transaction behind. Walk only
      // the necessary suffix, then emit IDs in commit order.
      let start=rows.length;while(start>0&&rows[start-1].to>from)start--;
      const ids=new Set();
      for(let i=start;i<rows.length;i++)for(const id of rows[i].ids)ids.add(id);
      return [...ids];
    },
    reset(){last=null;rows=[];}
  };
}
export function applyItemRevision(state,revision,ids){
  const cache=caches.get(state),current=state.itemRevision;
  if(revision<=current)return;
  let journal=journals.get(state);if(!journal){journal=createItemJournal();journals.set(state,journal);}
  const changed=journal.record(current,revision,ids);state.itemRevision=revision;
  if(cache?.revision!==current)return;
  for(const id of changed)cache.update(state.items[id],id);
  cache.revision=revision;
}
export function itemsChanged(state,ids){applyItemRevision(state,state.itemRevision+1,ids);}
export const inventoryMembers=(state,playerId,slot)=>itemIndex(state).members(JSON.stringify([playerId,slot]));
export function changedItemIdsSince(state,revision){
  return revision===state.itemRevision?[]:journals.get(state)?.since(revision,state.itemRevision)??null;
}
