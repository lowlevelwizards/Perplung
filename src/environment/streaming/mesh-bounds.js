import {createSpatialIndex,around} from "../../game/spatial.js";

// One scene-local index for immutable, fully built scenery. Dynamic mesh
// bounds (actors, thin-instance item pools, camp props) are never cached.
// LOD disposal releases entries immediately; no second world layout.
const registries=new WeakMap();
export function sceneMeshBounds(scene){
  let registry=registries.get(scene);
  if(registry)return registry;
  const staticMeshes=new Set(),grid=createSpatialIndex();
  function register(mesh){
    if(!mesh||staticMeshes.has(mesh))return;
    const b=mesh.getBoundingInfo().boundingBox,min=b.minimumWorld??b.minimum,max=b.maximumWorld??b.maximum;
    staticMeshes.add(mesh);
    grid.set(mesh,mesh,{minX:min.x,minZ:min.z,maxX:max.x,maxZ:max.z});
    mesh.onDisposeObservable.addOnce(()=>{staticMeshes.delete(mesh);grid.remove(mesh);});
  }
  // Static mesh lookup visits only local bins. Read the actual scene's
  // dynamic mesh list so newly created/reparented objects are never missed
  // while Babylon's deferred "new mesh" notifications are pending.
  function nearby(point,radius){
    const local=grid.query(around(point.x,point.z,radius));
    for(const mesh of scene.meshes)if(!staticMeshes.has(mesh))local.push(mesh);
    return local;
  }
  registry={register,nearby,isStatic:mesh=>staticMeshes.has(mesh)};
  registries.set(scene,registry);
  return registry;
}
