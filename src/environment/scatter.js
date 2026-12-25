import { countBufferUpload } from "../performance-metrics.js";
import { setGloss } from "../materials.js";
import { cookedMushroomTint } from "../game/catalog.js";
import { itemSurfaceNormal,groundSupport,itemSupport } from "../game/item-surfaces.js";
import { profiles } from "../game/layout.js";
import { seatTerrain,terrainNormal,tiltVector } from "./terrain.js";
import { createWoodBatch } from "./deadwood.js";
import { createBoulderBatch } from "./boulders.js";

function createPebble(scene, material) {
  const positions = [], indices = [];
  for (let ring=0; ring<2; ring++) for (let k=0; k<6; k++) {
    const a = k / 6 * Math.PI*2, radius = ring===0 ? 0.5 : 0.40;
    positions.push(Math.cos(a)*radius,ring===0 ? 0 : 0.32,Math.sin(a)*radius);
  }
  for (let k=0; k<6; k++) {
    const next=(k+1)%6;
    indices.push(k,next,6+next,k,6+next,6+k);
  }
  for (let k=1;k<5;k++) indices.push(6,6+k,6+k+1);
  const normals = [];
  BABYLON.VertexData.ComputeNormals(positions,indices,normals);
  const mesh = new BABYLON.Mesh("scattered pebbles",scene);
  const data = new BABYLON.VertexData();
  Object.assign(data,{positions,indices,normals});
  data.applyToMesh(mesh);
  mesh.convertToFlatShadedMesh();
  mesh.material = material;
  return mesh;
}

function clone(asset, name) {
  asset.shade("smooth");
  const mesh = asset.mesh.clone(name,null,true);
  // Isolate instance attributes from the editable studio geometry.
  mesh.makeGeometryUnique();
  return mesh;
}

// All natural rigid props share one placement, grounding, shadow and instance-buffer path.
// Authoring a new family only requires its mesh and placement parameters.
export function createOutdoorScatter(scene,assets,placements,surfaceAt,deadwood=[],colliders=[],wind){
  const contacts=[],collectibles=[],mossTufts=[],dirty=new Map();
  // All instance edits in one world sync or presentation frame share a
  // single upload per changed buffer. Bounds need rebuilding only on relocation.
  function mark(mesh,color=false,bounds=false){
    const flags=dirty.get(mesh);
    if(flags){flags.color||=color;flags.bounds||=bounds;}
    else dirty.set(mesh,{color,bounds});
  }
  function flushUpdates(){
    for(const [mesh,flags] of dirty){
      mesh.thinInstanceBufferUpdated("matrix");countBufferUpload();
      if(flags.color){mesh.thinInstanceBufferUpdated("color");countBufferUpload();}
      if(flags.bounds&&mesh.thinInstanceCount)mesh.thinInstanceRefreshBoundingInfo();
    }
    dirty.clear();
  }
  const dust=BABYLON.Color3.FromHexString("#E6CCA5");
  const mineralMaterial = new BABYLON.StandardMaterial("scattered minerals", scene);
  mineralMaterial.diffuseColor = BABYLON.Color3.White();
  mineralMaterial.specularColor = BABYLON.Color3.Black();
  const scale = new BABYLON.Vector3(), position = new BABYLON.Vector3(), vertex = new BABYLON.Vector3();
  const quaternion = new BABYLON.Quaternion(), matrix = new BABYLON.Matrix();
  function buildPlacement(item,vertices,profile){
    scale.set(...item.scale);
    BABYLON.Quaternion.RotationYawPitchRollToRef(item.rotation[1],item.rotation[0],item.rotation[2],quaternion);
    position.set(item.x,0,item.z);
    BABYLON.Matrix.ComposeToRef(scale,quaternion,position,matrix);
    if(item.lean){
      const m=matrix.m;
      for(let axis=0;axis<3;axis++)m[4+axis]+=item.lean[0]*m[axis]+item.lean[1]*m[8+axis];
    }
    const supportId=itemSupport(item),elevated=supportId!==groundSupport,surface=elevated?item.surfaceY:surfaceAt(item.x,item.z).y;
    const alignment=profile.align??0,m=matrix.m;
    if(alignment){
      const n=elevated?itemSurfaceNormal(colliders,item):null;
      const raw=n?[n[0]*alignment,1+(n[1]-1)*alignment,n[2]*alignment]:null;
      const normal=raw?raw.map(v=>v/Math.hypot(...raw)):terrainNormal(item.x,item.z,alignment);
      for(let i=0;i<12;i+=4){
        const [x,y,z]=tiltVector(m[i],m[i+1],m[i+2],normal);
        m[i]=x;m[i+1]=y;m[i+2]=z;
      }
    }
    const points=[];let min=Infinity,max=-Infinity;
    for(let i=0;i<vertices.length;i+=3){
      BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(vertices[i],vertices[i+1],vertices[i+2],matrix,vertex);
      points.push({x:vertex.x,y:vertex.y,z:vertex.z});min=Math.min(min,vertex.y);max=Math.max(max,vertex.y);
    }
    const height=max-min,sink=.002+height*item.burial;
    const lift=elevated?surface-min-sink:seatTerrain(points,item.x,item.z,surface,sink).lift;
    matrix.setTranslationFromFloats(item.x,lift,item.z);
    const [rx,rz,strength]=profile.shadow,offset=height*(1-item.burial)*.16;
    return {matrix:matrix.clone(),x:item.x,z:item.z,y:lift+min+height*.76,surface,surfaceY:surface,supportId,burial:item.burial,
      contact:[item.x-offset,item.z-offset,scale.x*rx,scale.z*rz,strength,item.rotation[1],supportId,surface]};
  }
  function batch(mesh, kind, itemIndices=null) {
    const items = itemIndices?itemIndices.map(i=>placements[kind][i]):placements[kind], profile = profiles[kind], collectible=profile.collectible!==false;
    if (!items.length) { mesh.dispose(); return null; }
    const matrices = new Float32Array(items.length*16);
    const records=[];let activeCount=items.length;
    const colors = profile.colors||kind==="mushroom" ? new Float32Array(items.length*4) : null;
    const vertices = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    items.forEach((data,i)=>{
      const base=data.color?BABYLON.Color3.FromHexString(data.color):null;
      const item={...data,color:kind==="pebble"?BABYLON.Color3.Lerp(base,dust,.65):base};
      const placement=buildPlacement(item,vertices,profile);
      placement.matrix.copyToArray(matrices,i*16);
      if(colors)colors.set(item.color?[item.color.r,item.color.g,item.color.b,1]:[1,1,1,1],i*4);
      contacts.push(placement.contact);
      if(collectible){
        const record={id:kind+"-"+(itemIndices?.[i]??i),kind,index:i,x:placement.x,z:placement.z,y:placement.y,surface:placement.surface,surfaceY:placement.surfaceY,supportId:placement.supportId,
          scale:item.scale,color:item.color,rotation:item.rotation,lean:item.lean,burial:placement.burial,active:true,contact:placement.contact,matrix:placement.matrix};
        records.push(record);collectibles.push(record);
      }
    });
    mesh.thinInstanceSetBuffer("matrix",matrices,16,!collectible);
    if (colors) mesh.thinInstanceSetBuffer("color",colors,4,!collectible);
    for(const record of records){
      record.take=()=>{
        if(!record.active)return false;
        const i=record.index,last=--activeCount;
        if(i!==last){
          mesh.thinInstanceSetMatrixAt(i,BABYLON.Matrix.FromArray(matrices,last*16),false);
          if(colors)mesh.thinInstanceSetAttributeAt("color",i,Array.from(colors.subarray(last*4,last*4+4)),false);
          records[i]=records[last];records[i].index=i;mark(mesh,!!colors);
        }
        records.pop();record.active=false;record.displayMatrix=null;mesh.thinInstanceCount=activeCount;
        if(activeCount===0)mesh.setEnabled(false);
        return true;
      };
      // Presentation can move the existing instance for a short settle, while
      // the authoritative record retains its final pickable ground position.
      record.present=(matrix,settling=true)=>{
        if(!record.active)return null;
        mesh.thinInstanceSetMatrixAt(record.index,matrix,false);
        record.displayMatrix=settling?matrix:null;mark(mesh);return true;
      };
      // The same instance record is restored at its new location, never duplicated.
      record.prepareDrop=(x,z,yaw,burial=.025,support=null)=>buildPlacement({x,z,supportId:support?.supportId??groundSupport,surfaceY:support?.surfaceY,scale:record.scale,
        rotation:[record.rotation[0],yaw,record.rotation[2]],lean:record.lean,burial},vertices,profile);
      function writePlacement(placement,updateColor){
        const i=record.index;
        mesh.thinInstanceSetMatrixAt(i,placement.matrix,false);
        if(colors&&updateColor)mesh.thinInstanceSetAttributeAt("color",i,kind==="mushroom"?[...(record.cooked?cookedMushroomTint:[1,1,1]),1]:[record.color.r,record.color.g,record.color.b,1],false);
        Object.assign(record,{x:placement.x,z:placement.z,y:placement.y,surface:placement.surface,surfaceY:placement.surfaceY,supportId:placement.supportId,burial:placement.burial,matrix:placement.matrix,displayMatrix:null});
        mark(mesh,!!colors&&updateColor,true);
      }
      record.restore=(placement,visible)=>{
        if(record.active||activeCount>=items.length)return false;
        record.index=activeCount++;mesh.thinInstanceCount=activeCount;
        records.push(record);record.active=true;writePlacement(placement,true);
        mesh.setEnabled(visible);return true;
      };
      record.relocate=(placement,updateColor=false)=>{
        if(!record.active)return false;
        writePlacement(placement,updateColor);return true;
      };
    }
    mesh.isPickable=collectible;
    if(mesh.isPickable){mesh.thinInstanceEnablePicking=true;mesh.metadata={collectibleAt:i=>records[i]};}
    mesh.freezeWorldMatrix();
    return mesh;
  }
  const stones=clone(assets.stone,"scattered stones");
  stones.material=setGloss(mineralMaterial.clone("scattered stone finish"));

  return {contacts,collectibles,mossTufts,flushUpdates,meshes:[
    batch(createPebble(scene,mineralMaterial), "pebble"),
    batch(clone(assets.stick,"scattered sticks"), "stick"),
    batch(stones, "stone"),
    createBoulderBatch(scene,placements.boulder,(item,vertices)=>buildPlacement(item,vertices,profiles.boulder),contacts,mossTufts),
    createWoodBatch(scene,deadwood,surfaceAt,contacts,mossTufts,placements.mushroom,wind),
    ...assets.mushroom.variants.map((variant,index)=>{
      const itemIndices=placements.mushroom.flatMap((_,i)=>assets.mushroom.profileIndex("mushroom-"+i)===index?[i]:[]);
      return batch(clone(variant,"scattered mushrooms "+index),"mushroom",itemIndices);
    }),
    batch(clone(assets.pot,"scattered pot"), "pot")
  ].filter(Boolean)};
}
