import {generatedRGBA} from "./procedural-textures.js";
import { partitionRegions,renderRegionAt,regionMesh,residencySeconds,residencyGrace,residentActors,regionWanted,showRegion } from "./streaming/regions.js";
import { countBufferUpload } from "../performance-metrics.js";
// A static batch of soft ground contacts, shared by vegetation and placed props.
// Each footprint is [x, z, halfWidth, halfDepth, strength, optional yaw, optional support ID and height].
export function createContactShadows(scene, surfaceY, contacts, sharedMaterial = null, capacity=contacts.length,detail=0,mutable=false) {
  const positions=[],normals=[],uvs=[],indices=[],colors=[];
  const conform=typeof surfaceY==="function",subdivisions=conform?(detail===0?3:detail===3?1:2):1,stride=subdivisions+1,verts=stride*stride;
  function writeContact(i,contact,opacity=true){
    const [x,z,rx,rz,strength,yaw=0]=contact,c=Math.cos(yaw),s=Math.sin(yaw);
    for(let row=0;row<stride;row++)for(let col=0;col<stride;col++){
      const u=col/subdivisions,v=row/subdivisions,dx=(2*u-1)*rx,dz=(2*v-1)*rz,
        wx=x+dx*c+dz*s,wz=z-dx*s+dz*c,k=i*verts+row*stride+col;
      const receiver=conform?surfaceY(wx,wz,contact):{y:surfaceY};
      positions[k*3]=wx;positions[k*3+1]=(receiver?.y??contact[7]??0)+(conform?(detail?.035:.018):.002);positions[k*3+2]=wz;
      if(opacity)colors[k*4+3]=receiver?strength:0;
    }
  }
  const placeholder=[contacts[0]?.[0]??0,contacts[0]?.[1]??0,0,0,0];
  for(let i=0;i<capacity;i++){
    const start=i*verts;
    for(let row=0;row<stride;row++)for(let col=0;col<stride;col++){
      normals.push(0,1,0);uvs.push(col/subdivisions,row/subdivisions);colors.push(1,1,1,1);
      if(row<subdivisions&&col<subdivisions){const a=start+row*stride+col,b=a+1,c=a+stride,d=c+1;indices.push(a,c,d,a,d,b);}
    }
    writeContact(i,contacts[i]??placeholder);
  }

  const mesh = new BABYLON.Mesh("ground contact shadows", scene);
  const data = new BABYLON.VertexData();
  Object.assign(data, {positions, normals, uvs, indices, colors});
  data.applyToMesh(mesh);
  mesh.hasVertexAlpha=true;mesh.isPickable=false;mesh.alphaIndex=1;mesh.freezeWorldMatrix();
  mesh.material=sharedMaterial??createContactMaterial(scene);
  // Landmarks and grass/prop contact batches never mutate. Do not allocate
  // writable buffers, free slots, closures or index maps for static shadows.
  if(!mutable)return mesh;
  mesh.setVerticesData(BABYLON.VertexBuffer.ColorKind,colors,true);
  mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind,positions,true);
  const contactIndices=new Map(contacts.map((contact,i)=>[contact,i])),free=[];
  for(let i=capacity-1;i>=contacts.length;i--)free.push(i);
  let colorDirty=false,positionDirty=false;
  mesh.flushContacts=()=>{
    if(positionDirty){mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind,positions,true);countBufferUpload();}
    if(colorDirty){mesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind,colors);countBufferUpload();}
    colorDirty=positionDirty=false;
  };
  // Remove one collected object's contact without rebuilding the shared batch.
  mesh.hideContact=contact=>{
    const i=contactIndices.get(contact);
    if(i===undefined)return;
    for(let v=0;v<verts;v++)colors[(i*verts+v)*4+3]=0;
    colorDirty=true;
  };
  mesh.removeContact=contact=>{
    const i=contactIndices.get(contact);if(i===undefined)return;
    mesh.hideContact(contact);contactIndices.delete(contact);free.push(i);
  };
  mesh.addContact=contact=>{
    if(!free.length)return false;
    const i=free.pop();contactIndices.set(contact,i);writeContact(i,contact);colorDirty=positionDirty=true;return true;
  };
  mesh.moveContact=(contact,next)=>{
    const i=contactIndices.get(contact);if(i===undefined)return;
    writeContact(i,next);
    contact.splice(0,contact.length,...next);
    colorDirty=positionDirty=true;
  };
  return mesh;
}
export function createContactMaterial(scene){
  // One tiny, reusable radial alpha mask. Vertex alpha supplies each object's strength.
  const size = 32, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5 - size/2)/(size/2), (y + 0.5 - size/2)/(size/2));
    pixels[(y*size+x)*4+3] = Math.round(255 * Math.pow(Math.max(0, 1-r*r), 2));
  }
  const texture = generatedRGBA(pixels, size, size, scene, true, false,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  texture.hasAlpha = true;
  texture.wrapU = texture.wrapV = BABYLON.Texture.CLAMP_ADDRESSMODE;
  const material = new BABYLON.StandardMaterial("contact shade", scene);
  material.disableLighting = true;
  material.diffuseColor = BABYLON.Color3.Black();
  material.emissiveColor = BABYLON.Color3.FromHexString("#23372F");
  material.opacityTexture = texture;
  material.opacityTexture.getAlphaFromRGB = false;
  material.transparencyMode = BABYLON.Material.MATERIAL_ALPHABLEND;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  return material;
}

// Shadow slots migrate with item presentation, not gameplay state. A
// regional pool grows only when no free slot remains; its shared texture
// and material survive a local geometry replacement.
export function createRegionalContactShadows(scene,surfaceY,contacts,material=createContactMaterial(scene)){
  const regions=new Map(),owners=new Map(),dirty=new Set(),empty=new Set();let visible=false,visibilityIn=0;
  function refreshBounds(region){
    if(!region.rows.size){region.bounds=null;return;}
    const minimum={x:Infinity,y:-4,z:Infinity},maximum={x:-Infinity,y:8,z:-Infinity};
    for(const c of region.rows){const r=Math.max(c[2],c[3]);minimum.x=Math.min(minimum.x,c[0]-r);minimum.z=Math.min(minimum.z,c[1]-r);maximum.x=Math.max(maximum.x,c[0]+r);maximum.z=Math.max(maximum.z,c[1]+r);}
    region.bounds={minimum,maximum};
  }
  function create(key,rows,capacity){
    const region={key,mesh:null,capacity,rows:new Set(rows),idle:0,bounds:null};
    regions.set(key,region);for(const row of rows)owners.set(row,region);refreshBounds(region);return region;
  }
  function load(region){
    if(region.mesh||!region.rows.size)return;
    region.capacity=room(region.rows.size);
    region.mesh=regionMesh(createContactShadows(scene,surfaceY,[...region.rows],material,region.capacity,0,true),region.key);
  }
  function unload(region){if(region.mesh){dirty.delete(region);region.mesh.dispose(false,false);region.mesh=null;}}
  const room=n=>Math.max(4,n+Math.min(8,Math.ceil(n*.1)));
  for(const [key,rows] of partitionRegions(contacts,row=>({x:row[0],z:row[1]})))create(key,rows,room(rows.length));
  function remove(contact){
    const region=owners.get(contact);if(!region)return;
    region.mesh?.removeContact(contact);region.rows.delete(contact);owners.delete(contact);refreshBounds(region);
    if(region.mesh)dirty.add(region);
    if(!region.rows.size){unload(region);empty.add(region);}
  }
  function move(contact,next){
    const key=renderRegionAt(next[0],next[1]),old=owners.get(contact);
    if(old?.key===key){if(old.mesh){old.mesh.moveContact(contact,next);dirty.add(old);}else contact.splice(0,contact.length,...next);refreshBounds(old);visibilityIn=0;return;}
    remove(contact);contact.splice(0,contact.length,...next);
    let region=regions.get(key);
    if(!region)region=create(key,[contact],4);
    else{
      region.rows.add(contact);owners.set(contact,region);empty.delete(region);
      if(region.mesh){if(region.mesh.addContact(contact))dirty.add(region);else{unload(region);load(region);region.mesh?.setEnabled(visible);}}
      refreshBounds(region);
    }
    visibilityIn=0;
  }
  return {material,regions,hideContact:remove,moveContact:move,
    setEnabled(value){visible=value;visibilityIn=0;for(const r of regions.values())showRegion(r.mesh,false);},
    updateVisibility(dt,eye,actors){visibilityIn-=dt;if(visibilityIn>0||!visible)return;visibilityIn=residencySeconds;
      const relevant=residentActors(eye,actors);
      for(const r of regions.values()){
        if(!r.bounds)continue;
        if(regionWanted(r.bounds,eye,relevant,r.mesh?.isEnabled())){
          r.idle=0;load(r);showRegion(r.mesh,true);
        }else if(r.mesh){showRegion(r.mesh,false);r.idle+=residencySeconds;if(r.idle>residencyGrace)unload(r);}
      }},
    flushContacts(){
      for(const r of dirty)r.mesh?.flushContacts();dirty.clear();
      while(empty.size>2){const r=empty.values().next().value;empty.delete(r);regions.delete(r.key);unload(r);}
    }};
}
