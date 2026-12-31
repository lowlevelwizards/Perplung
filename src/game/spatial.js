// Shared world-space grid. Entries have one identity and can occupy many
// cells. Queries preserve insertion order (including ties in gameplay).
export const chunkSize=12;
export const chunkCoord=x=>Math.floor(x/chunkSize);
export const chunkKey=(x,z)=>`${x}:${z}`;
export const chunkAt=(x,z)=>chunkKey(chunkCoord(x),chunkCoord(z));
export const chunkBounds=(x,z)=>({minX:x*chunkSize,minZ:z*chunkSize,maxX:(x+1)*chunkSize,maxZ:(z+1)*chunkSize});
export const chunkEntityId=(kind,x,z,ordinal)=>`${kind}:${chunkKey(x,z)}:${ordinal}`;
export const around=(x,z,r=0)=>({minX:x-r,maxX:x+r,minZ:z-r,maxZ:z+r});
export const sweptBounds=(a,b,r=0)=>({minX:Math.min(a.x,b.x)-r,maxX:Math.max(a.x,b.x)+r,minZ:Math.min(a.z,b.z)-r,maxZ:Math.max(a.z,b.z)+r});
const intersects=(a,b)=>a.minX<=b.maxX&&a.maxX>=b.minX&&a.minZ<=b.maxZ&&a.maxZ>=b.minZ;
let counters=null;
export function enableSpatialMetrics(enabled){counters=enabled?{queries:0,candidates:0,visited:0}:null;}
export function drainSpatialMetrics(){
  if(!counters)return {queries:0,candidates:0,visited:0};
  const result={...counters};counters.queries=counters.candidates=counters.visited=0;return result;
}
export function createSpatialIndex(cellSize=chunkSize){
  const buckets=new Map(),entries=new Map();let next=0;
  const cells=b=>{
    const keys=[];
    for(let x=Math.floor(b.minX/cellSize);x<=Math.floor(b.maxX/cellSize);x++)
      for(let z=Math.floor(b.minZ/cellSize);z<=Math.floor(b.maxZ/cellSize);z++)keys.push(chunkKey(x,z));
    return keys;
  };
  function remove(key){
    const old=entries.get(key);if(!old)return;
    for(const cell of old.cells){const bucket=buckets.get(cell);bucket.delete(old);if(!bucket.size)buckets.delete(cell);}
    entries.delete(key);
  }
  function set(key,value,bounds,rank=null){
    const old=entries.get(key),order=rank??old?.order??next++;
    remove(key);
    const entry={value,bounds,order,cells:cells(bounds)};
    entries.set(key,entry);
    for(const cell of entry.cells){let bucket=buckets.get(cell);if(!bucket)buckets.set(cell,bucket=new Set());bucket.add(entry);}
  }
  function query(bounds){
    const found=new Set();
    // For unusually long rays, enumerate occupied cells instead of an
    // unbounded empty rectangle. Exact AABB filtering is identical.
    const count=(Math.floor(bounds.maxX/cellSize)-Math.floor(bounds.minX/cellSize)+1)*(Math.floor(bounds.maxZ/cellSize)-Math.floor(bounds.minZ/cellSize)+1);
    if(!Number.isFinite(count)||count>buckets.size*2+8){for(const e of entries.values())if(intersects(e.bounds,bounds))found.add(e);if(counters)counters.visited+=entries.size;}
    else for(const cell of cells(bounds))for(const e of buckets.get(cell)??[]){if(counters)counters.visited++;if(intersects(e.bounds,bounds))found.add(e);}
    if(counters){counters.queries++;counters.candidates+=found.size;}
    return [...found].sort((a,b)=>a.order-b.order).map(e=>e.value);
  }
  // Boolean queries have no ranking contract. A pure predicate can
  // short-circuit directly in occupied cells, without arrays or sorting.
  function some(bounds,test){
    const x0=Math.floor(bounds.minX/cellSize),x1=Math.floor(bounds.maxX/cellSize),z0=Math.floor(bounds.minZ/cellSize),z1=Math.floor(bounds.maxZ/cellSize);
    const count=(x1-x0+1)*(z1-z0+1);
    if(counters)counters.queries++;
    function hit(e){
      if(counters)counters.visited++;
      if(!intersects(e.bounds,bounds))return false;
      if(counters)counters.candidates++;
      return test(e.value);
    }
    if(!Number.isFinite(count)||count>buckets.size*2+8){for(const e of entries.values())if(hit(e))return true;}
    else for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++)for(const e of buckets.get(chunkKey(x,z))??[])if(hit(e))return true;
    return false;
  }
  return {set,remove,query,some,get size(){return entries.size;},get cellCount(){return buckets.size;}};
}
const hullIndices=new WeakMap(),groundProfiles=new WeakMap();
export function setGroundProfiles(hulls,profiles){if(profiles?.length)groundProfiles.set(hulls,profiles);return hulls;}
export function groundProfilesFor(hulls){return hulls?groundProfiles.get(hulls):undefined;}
// Only persistent immutable layout arrays are indexed. Temporary filtered
// collision lists keep their existing order without rebuilding grids.
export function indexHulls(hulls){
  if(!hullIndices.has(hulls)){
    const index=createSpatialIndex(),byId=new Map();
    for(const h of hulls){index.set(h,h,h);if(h.id!=null&&!byId.has(h.id))byId.set(h.id,h);}
    hullIndices.set(hulls,{index,byId,views:new Map()});
  }
  return hulls;
}
export function nearbyHulls(hulls,bounds){
  const indexed=hulls&&hullIndices.get(hulls);
  if(indexed){const found=indexed.index.query(bounds);return indexed.accept?found.filter(indexed.accept):found;}
  const found=(hulls??[]).filter(h=>intersects(h,bounds));
  if(counters){counters.queries++;counters.visited+=hulls?.length??0;counters.candidates+=found.length;}
  return found;
}
export function someNearbyHull(hulls,bounds,test){
  const indexed=hullIndices.get(hulls);
  if(indexed)return indexed.index.some(bounds,indexed.accept?h=>indexed.accept(h)&&test(h):test);
  if(counters)counters.queries++;
  for(const h of hulls??[]){if(counters)counters.visited++;if(intersects(h,bounds)){if(counters)counters.candidates++;if(test(h))return true;}}
  return false;
}
export function hullById(hulls,id){
  const indexed=hulls&&hullIndices.get(hulls);
  if(indexed&&id!=null){const h=indexed.byId.get(id);return h&&(!indexed.accept||indexed.accept(h))?h:undefined;}
  return hulls?.find(h=>h.id===id);
}
// A walking actor may exclude the one surface supporting it. Reuse the
// original index instead of scanning every world hull on each new stride or
// constructing another grid. Only explicitly indexed immutable arrays are
// cached; ad-hoc callers can still mutate their own arrays between queries.
export function withoutHull(hulls,id){
  if(!hulls)return hulls;
  const indexed=hullIndices.get(hulls);
  if(!indexed||!indexed.views)return setGroundProfiles(hulls.filter(h=>h.id!==id),groundProfilesFor(hulls));
  const {views}=indexed;
  if(views.has(id)){const view=views.get(id);views.delete(id);views.set(id,view);return view;}
  const accept=h=>h.id!==id,view=setGroundProfiles(hulls.filter(accept),groundProfilesFor(hulls));
  hullIndices.set(view,{index:indexed.index,byId:indexed.byId,accept});
  views.set(id,view);if(views.size>4)views.delete(views.keys().next().value);
  return view;
}
