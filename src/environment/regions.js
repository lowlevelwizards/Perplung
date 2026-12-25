import { chunkCoord,chunkSize,chunkKey } from "../game/spatial.js";

// A render region owns 2×2 logical chunks, centered on the starting camp.
// Geography and entity IDs stay independent of region visibility.
export const renderRegionSize=chunkSize*2;
export function renderRegionAt(x,z){return chunkKey(Math.floor((chunkCoord(x)+1)/2),Math.floor((chunkCoord(z)+1)/2));}
export function partitionRegions(rows,position=row=>row){
  const regions=new Map();
  for(const row of rows){
    const p=position(row),key=renderRegionAt(p.x,p.z);
    let list=regions.get(key);if(!list)regions.set(key,list=[]);list.push(row);
  }
  return regions;
}
// Scene-lifetime resources never belong to an individual region.
export function sceneResources(){
  const resources=new Map();
  return {get(key,create){if(!resources.has(key))resources.set(key,create());return resources.get(key);},get size(){return resources.size;}};
}
export function regionMesh(mesh,key){
  if(!mesh)return null;
  mesh.name+=" ["+key+"]";
  mesh.metadata={...mesh.metadata,renderRegion:key};
  return mesh;
}
