import { chunkCoord,chunkSize,chunkKey } from "../../game/spatial.js";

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

// Small interactable geometry and its contact shadows obey the same
// residency policy. Filter remote observers once per scan, not per pool.
export const residencySeconds=.12,residencyGrace=1;
export function residentActors(eye,actors){
  return actors.filter((p,i)=>i===0||(p.x-eye.x)**2+(p.z-eye.z)**2<24**2);
}
function boundsDistanceSquared(point,bounds,flat=false){
  const min=bounds.minimumWorld??bounds.minimum,max=bounds.maximumWorld??bounds.maximum;
  const dx=Math.max(min.x-point.x,0,point.x-max.x),dz=Math.max(min.z-point.z,0,point.z-max.z);
  const dy=flat?0:Math.max(min.y-point.y,0,point.y-max.y);
  return dx*dx+dy*dy+dz*dz;
}
export function regionWanted(bounds,eye,actors,shown,viewDistance=14){
  for(const p of actors)if(boundsDistanceSquared(p,bounds,true)<=8**2)return true;
  return boundsDistanceSquared(eye,bounds)<(viewDistance*(shown?1.14:.90))**2;
}
export function showRegion(mesh,visible){
  if(mesh&&mesh.isEnabled()!==visible)mesh.setEnabled(visible);
}
