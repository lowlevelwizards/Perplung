import {leafLitterGeometry,leafLitterVariant} from "../objects/dowsing.js";
import { descriptorBounds } from "./streaming/lod.js";
import { partitionRegions,renderRegionAt,regionMesh,residencySeconds,residencyGrace,residentActors,regionWanted,showRegion } from "./streaming/regions.js";
import { countBufferUpload } from "../performance-metrics.js";
import { setGloss } from "../materials.js";
import { berryShape,cookedMushroomTint,cookedFishTint,isFish,itemMeshKind,dynamicCraftKinds,craftedMeshKinds,renewableMeshKinds } from "../game/catalog.js";
import { itemSurfaceNormal,groundSupport,itemSupport,waterSupport } from "../game/item-surfaces.js";
import { profiles } from "../game/layout.js";
import { seatTerrain,groundNormal,groundHeight,localGroundProfile,terrainNormal,terrainHeight,tiltVector,waterAt } from "./terrain.js";
import { bushWindWeights,fruitWind } from "./wind.js";
import { createWoodBatch,createWoodMaterial } from "./deadwood.js";
import { createBoulderBatch,createRockMaterial } from "./boulders.js";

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
export function createOutdoorScatter(scene,assets,placements,surfaceAt,deadwood=[],colliders=[],wind,resources,lods,onOccluder,bushes=[],plants,ruins=[]){
  const contacts=[],collectibles=[],mossTufts=[],meshes=[],dirty=new Map(),prunePools=[],updatePools=[],dynamicFamilies=new Map(),fruitPools=[],bushById=new Map(bushes.map((b,i)=>["bush:"+(b.id??"camp-"+i),b]));let visible=false,visibilityIn=0;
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
      if(flags.bounds&&mesh.thinInstanceCount){
        mesh.thinInstanceRefreshBoundingInfo();
        // Settling and piles can straddle the region edge.
        const box=mesh.getBoundingInfo().boundingBox,pad=new BABYLON.Vector3(.7,.35,.7);
        mesh.setBoundingInfo(new BABYLON.BoundingInfo(box.minimum.subtract(pad),box.maximum.add(pad)));
      }
    }
    dirty.clear();for(const prune of prunePools)prune();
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
    const alignment=supportId.startsWith("bush:")?0:profile.align??0,m=matrix.m;
    if(alignment){
      const n=elevated||localGroundProfile(colliders,item.x,item.z)?itemSurfaceNormal(colliders,item):null;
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
      if(!elevated)points.push({x:vertex.x,y:vertex.y,z:vertex.z});min=Math.min(min,vertex.y);max=Math.max(max,vertex.y);
    }
    const height=max-min,buried=.002+height*item.burial;
    // Flat leaf cards should sit above the actual terrain at their edge.
    // Fractional burial of a slope-rotated patch used to swallow the leaves.
    const sink=profile.surfaceClearance!=null?-profile.surfaceClearance:supportId===waterSupport?Math.min(buried,(waterAt(item.x,item.z)?.depth??0)+.018):buried;
    const lift=item.fixedY??(elevated?surface-min-sink:seatTerrain(points,item.x,item.z,surface,sink,localGroundProfile(colliders,item.x,item.z,1)?(x,z)=>groundHeight(colliders,x,z):terrainHeight).lift);
    matrix.setTranslationFromFloats(item.x,lift,item.z);
    const [rx,rz,strength]=item.ruinId?[.91,.9,.83]:profile.shadow;
    const offset=item.ruinId?0:height*(1-item.burial)*.16;
    return {matrix:matrix.clone(),x:item.x,z:item.z,y:lift+min+height*.76,surface:item.ruinId?lift+min:surface,surfaceY:surface,supportId,burial:item.burial,
      contact:[item.x-offset,item.z-offset,scale.x*rx,scale.z*rz,supportId.startsWith("bush:")||supportId===waterSupport||item.ruinId&&!item.grounded?0:strength,item.rotation[1],supportId,surface]};
  }
  // Each family has one immutable source geometry/material and sparse
  // regional instance pools. Meshes own their instance buffers, never IDs
  // or inventory. A dropped object may move to another pool in one sync.
  function family(template,kind,itemIndices,dynamicKey=kind){
    if(!itemIndices.length&&!renewableMeshKinds.includes(kind)&&!dynamicCraftKinds.includes(kind)){template.dispose();return;}
    template.setEnabled(false);
    const profile=profiles[kind],collectible=profile.collectible!==false,fruit=kind==="berry"||kind==="unripeBerry",hasColor=profile.colors||kind==="mushroom"||isFish(kind);
    const vertices=template.getVerticesData(BABYLON.VertexBuffer.PositionKind),regions=new Map(),emptyPools=new Set();
    if(!collectible&&!fruit){
      for(const [key,rows] of partitionRegions(itemIndices,i=>placements[kind][i])){
        const matrices=new Float32Array(rows.length*16),colors=new Float32Array(rows.length*4);
        const prepared=rows.map((index,i)=>{
          const item=placements[kind][index],placement=buildPlacement(item,vertices,profile),base=BABYLON.Color3.FromHexString(item.color);
          placement.matrix.copyToArray(matrices,i*16);if(profile.shadow[2])contacts.push(placement.contact);
          const pigment=kind==="pebble"?BABYLON.Color3.Lerp(base,dust,.65):base;colors.set([pigment.r,pigment.g,pigment.b,1],i*4);return placement;
        });
        const bounds=descriptorBounds(prepared,p=>({x:p.x,y:p.y,z:p.z,rx:kind==="brambles"?1.1:.3,ry:kind==="brambles"?.7:.3,rz:kind==="brambles"?1.1:.3}));
        lods.registerDescriptor(bounds,level=>{
          if(level)return null;
          const mesh=regionMesh(template.clone(template.name,null,true),key);mesh.makeGeometryUnique();
          mesh.thinInstanceSetBuffer("matrix",matrices,16,true);mesh.thinInstanceSetBuffer("color",colors,4,true);
          mesh.isPickable=false;mesh.receiveShadows=!!profile.receiveShadows;mesh.freezeWorldMatrix();return mesh;
        },{size:kind==="brambles"?.18:.035,protect:6,max:1,key});
      }
      return;
    }
    function color(record){
      return kind==="mushroom"||isFish(kind)?[...(record.cooked?(isFish(kind)?cookedFishTint:cookedMushroomTint):[1,1,1]),1]:record.color?[record.color.r,record.color.g,record.color.b,1]:[1,1,1,1];
    }
    function poolFor(key){
      if(regions.has(key)){const pool=regions.get(key);emptyPools.delete(pool);return pool;}
      const records=[];let matrices=null,colors=null,mesh=null,bounds=null,idle=0;
      function refreshBounds(){
        if(!records.length){bounds=null;return;}
        const min={x:Infinity,y:Infinity,z:Infinity},max={x:-Infinity,y:-Infinity,z:-Infinity};
        for(const r of records){
          min.x=Math.min(min.x,r.x-.8);min.y=Math.min(min.y,r.y-.8);min.z=Math.min(min.z,r.z-.8);
          max.x=Math.max(max.x,r.x+.8);max.y=Math.max(max.y,r.y+.8);max.z=Math.max(max.z,r.z+.8);
        }
        bounds={minimum:min,maximum:max};
      }
      function bind(){
        mesh.thinInstanceSetBuffer("matrix",matrices,16,false);
        if(colors)mesh.thinInstanceSetBuffer("color",colors,4,false);
        mesh.thinInstanceCount=records.length;
      }
      function load(){
        if(mesh||!records.length)return;
        mesh=regionMesh(template.clone(template.name,null,true),key);mesh.makeGeometryUnique();mesh.freezeWorldMatrix();
        mesh.receiveShadows=!!profile.receiveShadows;mesh.isPickable=collectible;mesh.thinInstanceEnablePicking=collectible;if(collectible)mesh.metadata={...mesh.metadata,collectibleAt:i=>records[i]};
        const capacity=Math.max(4,2**Math.ceil(Math.log2(records.length)));
        matrices=new Float32Array(capacity*16);colors=hasColor?new Float32Array(capacity*4):null;
        records.forEach((r,i)=>{(r.displayMatrix??r.matrix).copyToArray(matrices,i*16);if(colors)colors.set(color(r),i*4);});
        bind();mesh.thinInstanceRefreshBoundingInfo();if(fruit){const box=mesh.getBoundingInfo().boundingBox,pad=new BABYLON.Vector3(.45,.25,.45);mesh.setBoundingInfo(new BABYLON.BoundingInfo(box.minimum.subtract(pad),box.maximum.add(pad)));}meshes.push(mesh);
      }
      function unload(){
        if(!mesh)return;dirty.delete(mesh);
        const i=meshes.indexOf(mesh);if(i>=0)meshes.splice(i,1);
        mesh.dispose(false,false);mesh=null;matrices=colors=null;
      }
      const pool={key,get mesh(){return mesh;},get count(){return records.length;},
        add(record,placement){
          const i=records.length;records.push(record);record.index=i;record.pool=pool;emptyPools.delete(pool);
          if(mesh){
            if(i*16===matrices.length){
              const next=new Float32Array(matrices.length*2);next.set(matrices);matrices=next;
              if(colors){const nextColors=new Float32Array(colors.length*2);nextColors.set(colors);colors=nextColors;}
              bind();
            }
            mesh.thinInstanceCount=records.length;pool.write(record,placement,true);
          }
          refreshBounds();
        },
        remove(record){
          const i=record.index,last=records.length-1;
          if(i!==last){
            if(mesh){mesh.thinInstanceSetMatrixAt(i,BABYLON.Matrix.FromArray(matrices,last*16),false);if(colors)colors.copyWithin(i*4,last*4,last*4+4);}
            records[i]=records[last];records[i].index=i;
          }
          records.pop();record.pool=null;refreshBounds();
          if(mesh){mesh.thinInstanceCount=records.length;mark(mesh,!!colors,true);}
          if(!records.length){unload();emptyPools.add(pool);}
        },
        write(record,placement,updateColor){
          if(!mesh)return;
          mesh.thinInstanceSetMatrixAt(record.index,placement.matrix,false);
          if(colors&&updateColor)colors.set(color(record),record.index*4);
          mark(mesh,!!colors&&updateColor,true);
        },
        present(record,matrix){if(mesh){mesh.thinInstanceSetMatrixAt(record.index,matrix,false);mark(mesh);}},
        tint(record){if(mesh&&colors){colors.set(color(record),record.index*4);mark(mesh,true);}},
        refreshBounds,
        update(eye,actors,dt){
          if(!bounds)return;
          if(regionWanted(bounds,eye,actors,mesh?.isEnabled(),kind==="pot"?28:14)){idle=0;load();showRegion(mesh,visible);}
          else if(mesh){showRegion(mesh,false);idle+=dt;if(idle>residencyGrace)unload();}
        },
        sway(){
          if(!mesh?.isEnabled())return;
          for(const record of records){
            const bush=bushById.get(record.supportId);if(!bush)continue;
            const rest=record.matrix.m,sy=record.scale[1],tip=berryShape.stemY*sy;
            const motion=record.windMotion??={anchor:{x:record.x,y:rest[13]+tip,z:record.z},out:{},flow:{},matrix:new BABYLON.Matrix()};
            const a=motion.anchor,weights=motion.weights??=bushWindWeights(bush.width,bush.height,a.y-terrainHeight(a.x,a.z),.94);
            const f=fruitWind(wind.frame,a,bush,weights,plants?.contactFor(record.supportId),motion.out,motion.flow);
            // Rotate around the stem tip, not the fruit center, so the
            // secondary motion never separates it from the leaf.
            BABYLON.Quaternion.RotationYawPitchRollToRef(record.rotation[1],f.pitch,f.roll,quaternion);
            scale.set(...record.scale);position.set(0,0,0);
            BABYLON.Matrix.ComposeToRef(scale,quaternion,position,motion.matrix);
            const m=motion.matrix.m;
            motion.matrix.setTranslationFromFloats(a.x+f.x-m[4]*berryShape.stemY,a.y+f.y-m[5]*berryShape.stemY,a.z+f.z-m[6]*berryShape.stemY);
            record.displayMatrix=motion.matrix;pool.present(record,motion.matrix);
          }
        },
        hide(){mesh?.setEnabled(false);},unload
      };
      regions.set(key,pool);if(fruit)fruitPools.push(pool);return pool;
    }
    prunePools.push(()=>{
      while(emptyPools.size>2){const pool=emptyPools.values().next().value;emptyPools.delete(pool);regions.delete(pool.key);if(fruit){const index=fruitPools.indexOf(pool);if(index>=0)fruitPools.splice(index,1);}pool.unload();}
    });
    updatePools.push((eye,actors,dt)=>{for(const pool of regions.values())pool.update(eye,actors,dt);});
    function register(data,id){
      const base=data.color?BABYLON.Color3.FromHexString(data.color):null;
      const item={...data,color:kind==="pebble"?BABYLON.Color3.Lerp(base,dust,.65):base};
      const placement=buildPlacement(item,vertices,profile);contacts.push(placement.contact);
      const record={id,kind,index:0,x:placement.x,z:placement.z,y:placement.y,surface:placement.surface,surfaceY:placement.surfaceY,supportId:placement.supportId,
        scale:item.scale,color:item.color,rotation:item.rotation,lean:item.lean,burial:placement.burial,active:true,contact:placement.contact,matrix:placement.matrix};
      poolFor(renderRegionAt(item.x,item.z)).add(record,placement);
      if(collectible)collectibles.push(record);
      record.take=()=>{
        if(!record.active)return false;record.pool.remove(record);record.active=false;record.displayMatrix=null;return true;
      };
      record.present=(matrix,settling=true)=>{
        if(!record.active)return null;record.displayMatrix=settling?matrix:null;record.pool.present(record,matrix);return true;
      };
      record.tint=color=>{record.color=color;record.pool?.tint(record);};
      record.prepareDrop=(x,z,yaw,burial=.025,support=null)=>buildPlacement({x,z,supportId:support?.supportId??groundSupport,surfaceY:support?.surfaceY,scale:kind==="rope"&&support?.rope?.paid?record.scale.map(s=>s*(.12+.88*Math.sqrt(Math.max(0,1-support.rope.paid/12)))):record.scale,
        rotation:[record.rotation[0],yaw,record.rotation[2]],lean:record.lean,burial},vertices,profile);
      function apply(placement,updateColor){
        const pool=poolFor(renderRegionAt(placement.x,placement.z));
        const previous=record.pool;if(previous!==pool)previous?.remove(record);
        Object.assign(record,{x:placement.x,z:placement.z,y:placement.y,surface:placement.surface,surfaceY:placement.surfaceY,supportId:placement.supportId,burial:placement.burial,matrix:placement.matrix,displayMatrix:null,windMotion:null});
        if(previous!==pool)pool.add(record,placement);else{pool.write(record,placement,updateColor);pool.refreshBounds();}
        visibilityIn=0;
      }
      record.restore=(placement,show)=>{
        if(record.active)return false;
        record.active=true;apply(placement,true);return true;
      };
      record.relocate=(placement,updateColor=false)=>{
        if(!record.active)return false;apply(placement,updateColor);return true;
      };
      visibilityIn=0;
      return record;
    }
    for(const i of itemIndices){const data=placements[kind][i];register(data,data.id??kind+"-"+i);}
    if((renewableMeshKinds.includes(kind)||dynamicCraftKinds.includes(kind)))dynamicFamilies.set(dynamicKey,register);
  }
  // Varied static ground cards share a single material and one draw per
  // resident region. Bake only when the LOD manager requests the region;
  // no per-leaf meshes, separate variant pools, or per-frame simulation.
  function woodlandLitter(){
    const variants=new Map(),profile=profiles.leafLitter,B=BABYLON;
    function sourceFor(item){
      const species=item.leafSpecies??"oak",variant=leafLitterVariant(item.x,item.z,species),neighbor=item.leafNeighbor??null,
        key=[variant,species,neighbor].join(":");
      if(!variants.has(key))variants.set(key,leafLitterGeometry(variant,species,neighbor));
      return variants.get(key);
    }
    for(const [key,rows] of partitionRegions(placements.leafLitter??[])){
      const bounds=descriptorBounds(rows,p=>({x:p.x,y:surfaceAt(p.x,p.z).y,z:p.z,rx:.65,ry:.18,rz:.65}));
      lods.registerDescriptor(bounds,level=>{
        if(level)return null;
        const positions=[],colors=[],indices=[];
        for(const item of rows){
          const source=sourceFor(item),pose=buildPlacement(item,source.positions,profile),base=positions.length/3;
          for(let i=0;i<source.positions.length;i+=3){
            B.Vector3.TransformCoordinatesFromFloatsToRef(source.positions[i],source.positions[i+1],source.positions[i+2],pose.matrix,vertex);
            positions.push(vertex.x,vertex.y,vertex.z);
          }
          for(const index of source.indices)indices.push(index+base);
          colors.push(...source.colors);
        }
        const mesh=regionMesh(new B.Mesh("woodland leaf litter",scene),key),data=new B.VertexData(),normals=[];
        B.VertexData.ComputeNormals(positions,indices,normals);Object.assign(data,{positions,colors,indices,normals});data.applyToMesh(mesh);
        mesh.material=assets.leafCache.material;mesh.isPickable=false;mesh.receiveShadows=!!profile.receiveShadows;mesh.freezeWorldMatrix();return mesh;
      },{size:.035,protect:6,max:1,key});
    }
  }
  const all=kind=>(placements[kind]??[]).map((_,i)=>i);
  const stones=clone(assets.stone,"scattered stones");
  stones.material=setGloss(mineralMaterial.clone("scattered stone finish"));
  family(createPebble(scene,mineralMaterial),"pebble",all("pebble"));
  family(clone({mesh:assets.stick.gatheredMesh,shade(){} },"scattered sticks"),"stick",all("stick"));
  family(clone({mesh:assets.branch.gatheredMesh,shade(){} },"scattered branches"),"branch",all("branch"));
  family(clone({mesh:assets.forkedStick.gatheredMesh,shade(){} },"scattered forked sticks"),"forkedStick",all("forkedStick"));
  family(stones,"stone",all("stone"));
  const masonryAndRocks=[...placements.boulder,...ruins];
  if(masonryAndRocks.length){
    const material=resources.get("rocks",()=>createRockMaterial(scene,masonryAndRocks));
    for(const [key,rows] of partitionRegions(masonryAndRocks)){
      // Immutable boulders keep their canonical grounding across LOD reloads.
      const placementsByRock=new WeakMap();
      const place=(item,vertices)=>{
        let placement=placementsByRock.get(item);
        if(!placement){placement=buildPlacement(item,vertices,profiles.boulder);placementsByRock.set(item,placement);}
        return placement;
      };
      createBoulderBatch(scene,rows,place,contacts,mossTufts,material,0,true,true);
      const make=detail=>regionMesh(createBoulderBatch(scene,rows,place,[],[],material,detail,false),key);
      lods.registerDescriptor(descriptorBounds(rows,r=>{const radius=Math.max(...r.scale)*1.1;return {x:r.x,z:r.z,y:r.fixedY??surfaceAt(r.x,r.z).y,rx:radius,rz:radius,ry:radius};}),make,{size:.12,key,onBuild:onOccluder});
    }
  }
  if(deadwood.length){
    const material=resources.get("wood",()=>createWoodMaterial(scene));
    for(const [key,rows] of partitionRegions(deadwood)){
      // Immediate near-detail registration can consume the same posed
      // geometry that produced moss and contact footprints. Distant regions
      // discard it now and generate only their needed LOD later.
      let prepared=new Map();
      createWoodBatch(scene,rows,surfaceAt,contacts,mossTufts,placements.mushroom,wind,material,0,true,true,prepared);
      const make=detail=>regionMesh(createWoodBatch(scene,rows,surfaceAt,[],[],placements.mushroom,wind,material,detail,false,false,prepared),key);
      lods.registerDescriptor(descriptorBounds(rows,w=>{const r=w.age?w.height*.8+w.diameter:w.length*.65+w.diameter;return {x:w.x,z:w.z,y:surfaceAt(w.x,w.z).y+w.height*.5,rx:r,rz:r,ry:w.height+1};}),make,{size:.10,key,onBuild:onOccluder});
      prepared=null;
    }
  }
  assets.mushroom.variants.forEach((variant,index)=>{
    family(clone(variant,"scattered mushrooms "+index),"mushroom",all("mushroom").filter(i=>assets.mushroom.profileIndex(placements.mushroom[i].id??"mushroom-"+i)===index),"mushroom:"+index);
  });
  family(clone(assets.berry,"blackberries"),"berry",all("berry"));
  family(assets.berry.unripe.clone("unripe blackberries",null,true),"unripeBerry",all("unripeBerry"));
  if(assets.brambles&&all("brambles").length)family(clone(assets.brambles,"bramble patches"),"brambles",all("brambles"));
  family(clone(assets.pot,"scattered pot"),"pot",all("pot"));
  woodlandLitter();
  for(const kind of craftedMeshKinds)if(assets[kind]&&kind!=="leafCache")family(clone(assets[kind],"scattered "+kind),kind,all(kind));
  // Pickable cache geometry matches its parent tree. No new materials or
  // decorative draw calls; caches themselves are rare, persistent items.
  for(const species of ["hazel","elder","oak"])family(clone(assets.leafCache.variants[species],"leaf cache "+species),"leafCache",
    all("leafCache").filter(i=>(placements.leafCache[i].leafSpecies??"oak")===species));
  flushUpdates();
  return {contacts,collectibles,mossTufts,flushUpdates,meshes,
    addItem(item){const key=item.kind==="mushroom"?"mushroom:"+assets.mushroom.profileIndex(item.id):itemMeshKind(item.kind);return dynamicFamilies.get(key)?.(item,item.id)??null;},
    updateVisibility(dt,eye,actors){visibilityIn-=dt;if(visibilityIn>0||!visible)return;visibilityIn=residencySeconds;
      const relevant=residentActors(eye,actors);
      for(const update of updatePools)update(eye,relevant,residencySeconds);},
    swayFruit(){if(!visible||!wind)return;for(const pool of fruitPools)pool.sway();if(dirty.size)flushUpdates();},
    setEnabled(value){visible=value;visibilityIn=0;for(const mesh of meshes)showRegion(mesh,false);}};
}
