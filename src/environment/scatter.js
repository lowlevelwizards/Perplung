import { potSize } from "../objects/pot.js";
import { setGloss } from "../materials.js";
import { randomStream, createAnchorSampler } from "./generation.js";
import { transformedYRange } from "../geometry.js";
import { stickSize } from "../objects/stick.js";
import { stonePalette } from "../objects/stone.js";

// Per-family authored settings. Depth is a fraction of actual rotated height.
// Zone: inner minimum, inner edge margin, outer edge margin, outer maximum.
const looseZone = [1.8,0.45,0.2,12];
const profiles = {
  pebble:   { count: 18, inside: 7, zone: [1.75,0.65,0.15,11.5], bury: [0,0],       shadow: [0.80,0.85,0.25], colors: true },
  stick:    { count: 17, inside: 3, zone: looseZone, bury: [0.12,0.28], shadow: [1.02,0.58,0.34] },
  stone:    { count: 17, inside: 3, zone: looseZone, bury: [0.23,0.43], shadow: [0.86,0.80,0.37], colors: true },
  mushroom: { count: 13, bury: [0.05,0.15], shadow: [0.86,0.83,0.33] },
  pot: {count:1,bury:[0,0],shadow:[.80,.65,.36]}
};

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
export function createOutdoorScatter(scene, assets, groundY, clearingRadius, grassContacts, clearingLift) {
  const random = randomStream(6823), details = randomStream(1597);
  const range = (min, max) => min + random() * (max - min);
  const vary = (min,max) => min + details() * (max-min);
  const turn = () => range(0, Math.PI * 2);
  const occupied = grassContacts.map(([x,z,rx,rz]) => [x,z,Math.max(rx,rz) * 0.7]);
  occupied.push([0,0,1.55]); // Keep the firepit itself free.
  const anchor = createAnchorSampler(random, occupied);
  const contacts = [],collectibles=[];
  const placements = Object.fromEntries(Object.keys(profiles).map(kind => [kind, []]));
  const minerals = Object.values(stonePalette).map(hex => BABYLON.Color3.FromHexString(hex));
  const mineral = () => minerals[Math.floor(random() * minerals.length)];
  const dust = BABYLON.Color3.FromHexString("#E6CCA5");
  function place(kind, x, z, scale, rotation, color = null) {
    const profile = profiles[kind];
    const burial = vary(...profile.bury);
    const lean = kind === "mushroom" ? [vary(-0.16,0.16),vary(-0.16,0.16)] : null;
    placements[kind].push({x,z,scale,rotation,color,burial,lean});
  }
  const groundAnchor = (kind, index, radius) => {
    const {inside: innerCount, zone} = profiles[kind];
    const [insideMin, insideMargin, outsideMargin, max] = zone;
    const inside = index < innerCount;
    return anchor(inside ? insideMin : clearingRadius + outsideMargin,
      inside ? clearingRadius - insideMargin : max, radius);
  };

  // Sparse groups of tiny, slightly raised stones on both bare dirt and grass.
  for (let patch = 0; patch < profiles.pebble.count; patch++) {
    const center = groundAnchor("pebble",patch,0.32);
    if (!center) continue;
    const [x,z] = center, count = 3 + Math.floor(random()*4), phase = turn();
    for (let i = 0; i < count; i++) {
      const angle = phase + i/count*Math.PI*2 + range(-0.20,0.20);
      const radius = range(0.07,0.24);
      const width = range(0.055,0.145), depth = width*range(0.60,1.05);
      place("pebble", x+Math.cos(angle)*radius, z+Math.sin(angle)*radius,
        [width,range(0.035,0.085),depth], [range(-0.13,0.13),turn(),range(-0.13,0.13)],
        BABYLON.Color3.Lerp(mineral(), dust, 0.65));
    }
  }
  for (let i = 0; i < profiles.stick.count; i++) {
    const length=range(stickSize.length-stickSize.variation,stickSize.length+stickSize.variation),yaw=turn();
    const p = groundAnchor("stick",i,length*0.9);
    if (!p) continue;
    place("stick", ...p, [length,range(stickSize.thickness-.04,stickSize.thickness+.04),range(stickSize.thickness-.04,stickSize.thickness+.04)],
      [Math.PI/2 + range(-0.16,0.16),yaw,range(-0.05,0.05)]);
  }
  for (let i = 0; i < profiles.stone.count; i++) {
    const size = range(0.26,0.53), width = size*range(0.8,1.25), depth = size*range(0.75,1.2);
    const p = groundAnchor("stone",i,size*0.75);
    if (!p) continue;
    place("stone", ...p, [width,size*range(0.55,1.25),depth],
      [range(-0.16,0.16),turn(),range(-0.16,0.16)], mineral());
  }
  for (let i = 0; i < profiles.mushroom.count; i++) {
    const center = anchor(clearingRadius+0.55, i<7 ? 7.5 : 12, 0.40);
    if (!center) continue;
    const count = random()<0.54 ? 2 : 1, direction = turn();
    const [x,z] = center;
    for (let member=0; member<count; member++) {
      const offset = count===1 ? 0 : (member-0.5)*0.36;
      const size = member===0 ? range(0.28,0.43) : range(0.19,0.31);
      // Yaw remains random; tilt sets the cap plane while lean varies the stem separately.
      place("mushroom", x+Math.cos(direction)*offset,z+Math.sin(direction)*offset,
        [size,size*range(0.87,1.15),size], [range(-0.18,0.18),turn(),range(-0.18,0.18)]);
    }
  }

  const potSpot=[[-2.25,2.75],[-.2,2.15],[.6,2.2]].find(([x,z])=>occupied.every(([px,pz,r])=>(x-px)**2+(z-pz)**2>(r+.62)**2))||anchor(1.8,clearingRadius-.5,.62)||[-2.4,.6];
  place("pot",...potSpot,[potSize,potSize,potSize],[0,0,0]);

  const mineralMaterial = new BABYLON.StandardMaterial("scattered minerals", scene);
  mineralMaterial.diffuseColor = BABYLON.Color3.White();
  mineralMaterial.specularColor = BABYLON.Color3.Black();
  const scale = new BABYLON.Vector3(), position = new BABYLON.Vector3(), vertex = new BABYLON.Vector3();
  const quaternion = new BABYLON.Quaternion(), matrix = new BABYLON.Matrix();
  function batch(mesh, kind) {
    const items = placements[kind], profile = profiles[kind];
    if (!items.length) { mesh.dispose(); return null; }
    const matrices = new Float32Array(items.length*16);
    const records=[];let activeCount=items.length;
    const colors = profile.colors ? new Float32Array(items.length*4) : null;
    const vertices = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    function buildPlacement(item){
      scale.set(...item.scale);
      BABYLON.Quaternion.RotationYawPitchRollToRef(item.rotation[1],item.rotation[0],item.rotation[2],quaternion);
      position.set(item.x,0,item.z);
      BABYLON.Matrix.ComposeToRef(scale,quaternion,position,matrix);
      if(item.lean){
        const m=matrix.m;
        for(let axis=0;axis<3;axis++)m[4+axis]+=item.lean[0]*m[axis]+item.lean[1]*m[8+axis];
      }
      const [minY,maxY]=transformedYRange(vertices,matrix,vertex),height=maxY-minY;
      const surface=groundY+(Math.hypot(item.x,item.z)<clearingRadius*.90?clearingLift:0);
      matrix.setTranslationFromFloats(item.x,surface-minY-.002-height*item.burial,item.z);
      const [rx,rz,strength]=profile.shadow,offset=height*(1-item.burial)*.16;
      return {matrix:matrix.clone(),x:item.x,z:item.z,y:surface+height*(1-item.burial)*.76,surface,
        contact:[item.x-offset,item.z-offset,scale.x*rx,scale.z*rz,strength,item.rotation[1]]};
    }
    items.forEach((item,i)=>{
      const placement=buildPlacement(item);
      placement.matrix.copyToArray(matrices,i*16);
      if(colors)colors.set([item.color.r,item.color.g,item.color.b,1],i*4);
      contacts.push(placement.contact);
      if(kind!=="pebble"){
        const record={id:kind+"-"+i,kind,index:i,x:placement.x,z:placement.z,y:placement.y,surface:placement.surface,
          scale:item.scale,color:item.color,rotation:item.rotation,active:true,contact:placement.contact,matrix:placement.matrix};
        records.push(record);collectibles.push(record);
      }
    });
    mesh.thinInstanceSetBuffer("matrix",matrices,16,kind==="pebble");
    if (colors) mesh.thinInstanceSetBuffer("color",colors,4,kind==="pebble");
    for(const record of records){
      record.take=()=>{
        if(!record.active)return false;
        const i=record.index,last=--activeCount;
        if(i!==last){
          mesh.thinInstanceSetMatrixAt(i,BABYLON.Matrix.FromArray(matrices,last*16),false);
          if(colors)mesh.thinInstanceSetAttributeAt("color",i,Array.from(colors.subarray(last*4,last*4+4)),false);
          records[i]=records[last];records[i].index=i;
        }
        records.pop();record.active=false;mesh.thinInstanceCount=activeCount;
        mesh.thinInstanceBufferUpdated("matrix");if(colors)mesh.thinInstanceBufferUpdated("color");
        if(activeCount===0)mesh.setEnabled(false);
        return true;
      };
      // The same instance record is restored at its new location, never duplicated.
      record.prepareDrop=(x,z,yaw)=>buildPlacement({x,z,scale:record.scale,
        rotation:[record.rotation[0],yaw,record.rotation[2]],burial:0.025});
      record.restore=(placement,visible)=>{
        if(record.active||activeCount>=items.length)return false;
        const i=activeCount++;
        mesh.thinInstanceCount=activeCount;
        mesh.thinInstanceSetMatrixAt(i,placement.matrix,false);
        if(colors)mesh.thinInstanceSetAttributeAt("color",i,[record.color.r,record.color.g,record.color.b,1],false);
        mesh.thinInstanceBufferUpdated("matrix");if(colors)mesh.thinInstanceBufferUpdated("color");
        mesh.thinInstanceRefreshBoundingInfo();
        records.push(record);record.index=i;record.active=true;
        Object.assign(record,{x:placement.x,z:placement.z,y:placement.y,surface:placement.surface,matrix:placement.matrix});
        mesh.setEnabled(visible);return true;
      };
    }
    mesh.isPickable=kind!=="pebble";
    if(mesh.isPickable){mesh.thinInstanceEnablePicking=true;mesh.metadata={collectibleAt:i=>records[i]};}
    mesh.freezeWorldMatrix();
    return mesh;
  }
  const stones=clone(assets.stone,"scattered stones");
  stones.material=setGloss(mineralMaterial.clone("scattered stone finish"));
  return {contacts,collectibles, meshes:[
    batch(createPebble(scene,mineralMaterial), "pebble"),
    batch(clone(assets.stick,"scattered sticks"), "stick"),
    batch(stones, "stone"),
    batch(clone(assets.mushroom,"scattered mushrooms"), "mushroom"),
    batch(clone(assets.pot,"scattered pot"), "pot")
  ].filter(Boolean)};
}
