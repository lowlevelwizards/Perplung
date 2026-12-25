import { distanceToBounds } from "./streaming/lod.js";

// Nearby world mesh membership, not one light or shadow per object. Add
// streamed instances as a batch, unregister disposed meshes, and leave
// the existing pot cavity and unlit effects outside the light.
export function createLocalReceivers(scene,light,root,excluded=[],outdoors=()=>true){
  const blocked=new Set(excluded),members=new Set(),point=light.position;
  let inSeconds=0,wasOutdoor=outdoors();
  const removed=scene.onMeshRemovedObservable.add(mesh=>{
    if(members.delete(mesh)){const i=light.includedOnlyMeshes.indexOf(mesh);if(i>=0)light.includedOnlyMeshes.splice(i,1);}
  });
  function isCamp(mesh){for(let p=mesh;p;p=p.parent)if(p===root)return true;return false;}
  function eligible(mesh){
    if(blocked.has(mesh)||mesh.metadata?.horizon||!mesh.material||mesh.material.disableLighting||mesh.material.getClassName()!=="StandardMaterial"||!mesh.getTotalVertices())return false;
    if(isCamp(mesh))return true;
    if(!outdoors()||!mesh.isEnabled())return false;
    // Retain a small margin for moving actors/items to avoid membership
    // churn as they cross the light's actual attenuation boundary.
    mesh.computeWorldMatrix();
    const bounds=mesh.getBoundingInfo()?.boundingBox;
    return bounds&&distanceToBounds(point,bounds)<=light.range+(members.has(mesh)?.9:.45);
  }
  function update(dt,active){
    if(!active){inSeconds=0;return;}
    const isOutdoor=outdoors();if(wasOutdoor!==isOutdoor){wasOutdoor=isOutdoor;inSeconds=0;}
    inSeconds-=dt;if(inSeconds>0)return;
    inSeconds=.20;
    const desired=new Set();
    for(const mesh of scene.meshes)if(eligible(mesh))desired.add(mesh);
    for(const mesh of members)if(!desired.has(mesh)){
      const i=light.includedOnlyMeshes.indexOf(mesh);if(i>=0)light.includedOnlyMeshes.splice(i,1);members.delete(mesh);
    }
    for(const mesh of desired)if(!members.has(mesh)){members.add(mesh);light.includedOnlyMeshes.push(mesh);}
  }
  scene.onDisposeObservable.addOnce(()=>{scene.onMeshRemovedObservable.remove(removed);members.clear();});
  return {update};
}
