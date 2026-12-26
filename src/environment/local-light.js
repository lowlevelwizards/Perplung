import { sceneMeshBounds } from "./streaming/mesh-bounds.js";
import { distanceToBounds } from "./streaming/lod.js";

// Nearby world mesh membership, not one light or shadow per object. Add
// streamed instances as a batch, unregister disposed meshes, and leave
// the existing pot cavity and unlit effects outside the light.
export function createLocalReceivers(scene,light,root,excluded=[],outdoors=()=>true){
  const blocked=new Set(excluded),point=light.position,boundsIndex=sceneMeshBounds(scene);
  let members=new Set(),membershipDirty=false;
  let inSeconds=0,wasOutdoor=outdoors();
  const removed=scene.onMeshRemovedObservable.add(mesh=>{
    if(members.delete(mesh)){membershipDirty=true;inSeconds=0;}
  });
  function isCamp(mesh){for(let p=mesh;p;p=p.parent)if(p===root)return true;return false;}
  function eligible(mesh){
    if(blocked.has(mesh)||mesh.metadata?.horizon||!mesh.material||mesh.material.disableLighting||mesh.material.getClassName()!=="StandardMaterial"||!mesh.getTotalVertices())return false;
    if(isCamp(mesh))return true;
    if(!outdoors()||!mesh.isEnabled())return false;
    // Retain a small margin for moving actors/items to avoid membership
    // churn as they cross the light's actual attenuation boundary.
    if(!boundsIndex.isStatic(mesh))mesh.computeWorldMatrix();
    const bounds=mesh.getBoundingInfo()?.boundingBox;
    return bounds&&distanceToBounds(point,bounds)<=light.range+(members.has(mesh)?.9:.45);
  }
  function update(dt,active){
    if(!active){inSeconds=0;return;}
    const isOutdoor=outdoors();if(wasOutdoor!==isOutdoor){wasOutdoor=isOutdoor;inSeconds=0;}
    inSeconds-=dt;if(inSeconds>0)return;
    inSeconds=.20;
    const desired=new Set();
    for(const mesh of boundsIndex.nearby(point,light.range+.9))if(eligible(mesh))desired.add(mesh);
    // Babylon resynchronizes every scene mesh on each includedOnlyMeshes
    // push/splice. Commit the changed set once, and never churn it otherwise.
    if(membershipDirty||desired.size!==members.size||[...desired].some(m=>!members.has(m))){
      members=desired;light.includedOnlyMeshes=[...desired];membershipDirty=false;
    }
  }
  scene.onDisposeObservable.addOnce(()=>{scene.onMeshRemovedObservable.remove(removed);members.clear();});
  return {update};
}
