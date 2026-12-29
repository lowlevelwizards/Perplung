import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {generateLayout,surfaceAt} from "../src/game/layout.js";
import {placedWood,treePlacementFacts} from "../src/environment/wood-geometry.js";
import {createWoodBatch} from "../src/environment/deadwood.js";
import {createRockMaterial} from "../src/environment/boulders.js";
import {stonePalette} from "../src/game/catalog.js";
import {vegetationForLayout} from "../src/environment/vegetation-query.js";
import {createDetailManager} from "../src/environment/streaming/lod.js";
import {sceneMeshBounds} from "../src/environment/streaming/mesh-bounds.js";
import {createLocalReceivers} from "../src/environment/local-light.js";
import {qualityProfiles} from "../src/environment/streaming/render-quality.js";
import {torchDisplayTint} from "../src/objects/crafting.js";

const sha=v=>createHash("sha256").update(v).digest("hex");
const layout=generateLayout(0);
test("accepted tree grounding facts produce the exact original contact footprints without geometry",()=>{
  const contacts=[];
  const prior=globalThis.BABYLON;globalThis.BABYLON={};
  try{createWoodBatch({},layout.trees,surfaceAt,contacts,[],layout.placements.mushroom,null,{},0,true,true,new Map());}
  finally{globalThis.BABYLON=prior;}
  const expected=[];
  for(const spec of layout.trees){
    const geo=placedWood(spec,surfaceAt(spec.x,spec.z).y),spread=Math.max(...geo.crowns.map(c=>Math.hypot(c.x-spec.x,c.z-spec.z)+c.width*.45));
    const {birdPerches,birdLimbs,windTree,...placement}=treePlacementFacts(spec);
    assert.deepEqual(placement,{groundLift:geo.groundLift,height:geo.height,spread});
    assert(birdPerches.length<=12&&birdLimbs.length<=64);assert(windTree&&Number.isFinite(windTree.base));
    expected.push([spec.x,spec.z,spec.diameter*.86,spec.diameter*.86,.48,spec.yaw],[spec.x-spec.height*.12,spec.z-spec.height*.12,spread,spread*.87,.36,spec.yaw]);
  }
  assert.deepEqual(contacts,expected);
});
test("rock pigment byte parity for all 24 color/band/moss swatches",()=>{
  let pixels;const original=globalThis.BABYLON;
  globalThis.BABYLON={Color3:class{},StandardMaterial:class{},RawTexture:{CreateRGBATexture(data){pixels=data;return {}}},Texture:{TRILINEAR_SAMPLINGMODE:3,CLAMP_ADDRESSMODE:0}};
  try{createRockMaterial({getEngine:()=>({})},Object.values(stonePalette).flatMap(color=>[0,1,2,3].map(i=>({color,bands:!!(i&1),moss:!!(i&2)}))));}
  finally{globalThis.BABYLON=original;}
  // Baseline from 8504cbf: the accepted mineral-vein art update.
  assert.equal(sha(pixels),"b10c11c9d71e64a708a352dd10c36f59ba01f9bcbbe66bda95af6f835bdf328d");
});
test("shared vegetation bramble query matches linear collision and overlap priority",()=>{
  const brambles=[{id:"one",x:1,z:2,radius:.8},{id:"two",x:1.3,z:2,radius:.7},{id:"three",x:-12,z:9,radius:1}];
  const query=vegetationForLayout({brambles});
  for(const b of brambles)for(let i=0;i<120;i++){
    const x=b.x+Math.sin(i)*i/100,z=b.z+Math.cos(i)*i/100,y=surfaceAt(x,z).y+.006*i;
    const expected=brambles.find(q=>(x-q.x)**2+(z-q.z)**2<q.radius**2&&y<surfaceAt(x,z).y+.38)?.id??null;
    assert.equal(query.brambleAt({x,y,z}),expected);
  }
});
const observable=()=>{const f=new Set();return {add:cb=>(f.add(cb),cb),addOnce:cb=>f.add(cb),remove:cb=>f.delete(cb),emit:v=>{for(const cb of f)cb(v)}}};
const vector=(x,y,z)=>({x,y,z});
function makeMesh(scene,name,x,z,staticMesh=false){
  let enabled=true,reads=0,matrixCalls=0,disposed=false;
  const bounds={minimum:vector(x-.4,-1,z-.4),maximum:vector(x+.4,2,z+.4)};
  const m={name,material:{getClassName:()=>"StandardMaterial"},getBoundingInfo(){reads++;return {boundingBox:bounds}},getTotalVertices:()=>12,
    computeWorldMatrix(){matrixCalls++},isEnabled:()=>enabled,setEnabled:v=>{enabled=v},isDisposed:()=>disposed,
    onDisposeObservable:observable(),get reads(){return reads},get matrixCalls(){return matrixCalls},
    dispose(){disposed=true;scene.meshes.splice(scene.meshes.indexOf(m),1);m.onDisposeObservable.emit(m);scene.onMeshRemovedObservable.emit(m);}};
  scene.meshes.push(m);if(staticMesh)sceneMeshBounds(scene).register(m);return m;
}
const sceneStub=()=>({meshes:[],onDisposeObservable:observable(),onMeshRemovedObservable:observable()});
test("immutable scenery index limits local-light checks; moving meshes and disposal remain live",()=>{
  const scene=sceneStub(),meshes=Array.from({length:625},(_,i)=>makeMesh(scene,"region "+i,(i%25-12)*12,(Math.floor(i/25)-12)*12,true));
  const camp={};const inside=makeMesh(scene,"camp prop",250,250);inside.parent=camp;
  const moving=makeMesh(scene,"actor",2,1),excluded=makeMesh(scene,"pot cavity",0,0);
  const light={position:vector(0,0,0),range:5,includedOnlyMeshes:[]},receivers=createLocalReceivers(scene,light,camp,[excluded]);
  const baseReads=meshes.reduce((n,m)=>n+m.reads,0);
  receivers.update(.2,true);
  assert.deepEqual(new Set(light.includedOnlyMeshes),new Set([meshes[312],inside,moving]));
  const reads=meshes.reduce((n,m)=>n+m.reads,0)-baseReads;
  assert(reads<8,reads);assert.equal(meshes.reduce((n,m)=>n+m.matrixCalls,0),0);
  const original=light.includedOnlyMeshes;receivers.update(.2,true);assert.equal(light.includedOnlyMeshes,original);
  meshes[312].dispose();receivers.update(.2,true);assert(!light.includedOnlyMeshes.includes(meshes[312]));
  const added=makeMesh(scene,"new region",0,0,true);receivers.update(.2,true);assert(light.includedOnlyMeshes.includes(added));
  light.position.x=12;receivers.update(.2,true);assert(light.includedOnlyMeshes.includes(meshes[313]));assert(!light.includedOnlyMeshes.includes(added));
  console.log("Static receiver bounds checks",625,"→",reads);
});
test("settled LOD scans sleep, wake on camera, actor or quality changes, and evict cold detail",()=>{
  const scene=sceneStub(),matrix={m:Array(16).fill(0)},engine={getRenderingCanvas:()=>({clientWidth:600,clientHeight:500})};
  const eye={x:0,y:3,z:0},camera={globalPosition:eye,fov:1,fovMode:0},prior=globalThis.BABYLON;
  scene.getTransformMatrix=()=>matrix;scene.getEngine=()=>engine;scene.getActiveMeshes=()=>({contains:()=>true});
  class AABB{constructor(min,max){this.boundingBox={minimum: min,maximum:max};}isInFrustum(){return false;}}
  globalThis.BABYLON={Vector3:class{constructor(x,y,z){Object.assign(this,{x,y,z})}},BoundingInfo:AABB,Frustum:{GetPlanes:()=>[]},Camera:{FOVMODE_HORIZONTAL_FIXED:0}};
  let profile=qualityProfiles.high;
  try{
    const d=createDetailManager(scene,camera,{x:0,y:0,z:0},()=>profile);
    const e=d.registerDescriptor({min:[0,-1,0],max:[1,2,1]},n=>{const mesh=makeMesh(scene,"LOD "+n,0,0);mesh.material=null;return mesh;});
    d.setEnabled(true);
    for(let i=0;i<80;i++)d.update(.11,[{x:0,z:0}]);
    assert.equal(e.level,0);assert(d.metrics().skippedScans>70);
    eye.x=40;matrix.m[0]=1;
    for(let i=0;i<20;i++)d.update(.11,[{x:40,z:0}]);
    assert.equal(e.level,-1);assert(!e.mesh);
    // An actor walking into a previously cold region gets its detail back.
    d.update(.11,[{x:0,z:0}]);assert.equal(e.level,0);
    const scans=d.metrics().scans;profile=qualityProfiles.economy;d.update(.15,[{x:0,z:0}]);assert(d.metrics().scans>scans);
  }finally{globalThis.BABYLON=prior;}
});
test("torch char presentation uses one bounded color ramp",()=>{
  const item={kind:"torch",burnUntil:5400};
  const samples=Array.from({length:5401},(_,tick)=>torchDisplayTint(item,tick));
  assert.equal(new Set(samples).size,41);assert.equal(samples[0],1);
  assert(Math.abs(samples.at(-1)-.12)<1e-12);assert(samples.every((v,i)=>!i||v<=samples[i-1]));
});
test("staged detail keeps the old mesh until ready, bounds pending work, and discards superseded candidates",()=>{
  const scene=sceneStub(),matrix={m:Array(16).fill(0)},engine={getRenderingCanvas:()=>({clientWidth:600,clientHeight:500})};
  const eye={x:0,y:3,z:0},camera={globalPosition:eye,fov:1,fovMode:0},prior=globalThis.BABYLON;
  let inView=true,ready=false,checks=0;
  scene.getTransformMatrix=()=>matrix;scene.getEngine=()=>engine;scene.getActiveMeshes=()=>({contains:m=>m.isEnabled()});
  class AABB{constructor(min,max){this.boundingBox={minimum:min,maximum:max};}isInFrustum(){return inView;}}
  globalThis.BABYLON={Vector3:class{constructor(x,y,z){Object.assign(this,{x,y,z})}},BoundingInfo:AABB,Frustum:{GetPlanes:()=>[]},Camera:{FOVMODE_HORIZONTAL_FIXED:0}};
  try{
    const d=createDetailManager(scene,camera,{x:0,y:0,z:0},()=>qualityProfiles.high,{ready:()=>{checks++;return ready;}});
    const entries=Array.from({length:5},(_,i)=>d.registerDescriptor({min:[18+i,-1,0],max:[19+i,2,1]},n=>{
      const m=makeMesh(scene,"LOD "+n,18+i,0);m.material=null;return m;
    },{size:1,protect:5}));
    d.setEnabled(true);
    for(let i=0;i<10;i++)d.update(.11,[{x:0,z:0}]);
    assert.equal(d.metrics().preparing,2);assert(entries.every(e=>!e.mesh));assert(scene.meshes.every(m=>!m.isEnabled()));assert(checks<=10);
    for(let i=0;i<16;i++)d.update(.11,[{x:0,z:0}]);
    assert(d.metrics().deferred>0);assert(d.metrics().builds>2);assert(d.metrics().preparing<=2);
    ready=true;
    for(let i=0;i<20;i++)d.update(.11,[{x:0,z:0}]);
    assert(entries.every(e=>e.level===0&&e.mesh.isEnabled()));
    assert.equal(d.metrics().preparing,0);
    // A short reversal does not rebuild already-resident geometry.
    const old=entries[0].mesh,builds=d.metrics().builds;
    inView=false;matrix.m[0]=1;
    for(let i=0;i<18;i++)d.update(.11,[{x:0,z:0}]);
    assert.equal(entries[0].mesh,old);
    inView=true;matrix.m[0]=2;d.update(.11,[{x:0,z:0}]);
    assert.equal(d.metrics().builds,builds);assert(d.metrics().revisits>0);
    // Shrink screen detail while keeping old geometry until a real readiness check succeeds.
    ready=false;eye.x=-180;matrix.m[0]=3;
    d.update(.11,[{x:0,z:0}]);const candidate=entries[0].pending?.mesh??entries.find(e=>e.pending).pending.mesh;
    assert(!candidate.isEnabled());assert(entries.every(e=>e.mesh.isEnabled()));
    // Turning away cancels the staged candidate, not the original mesh's identity.
    inView=false;matrix.m[0]=4;d.update(.11,[{x:0,z:0}]);
    assert(candidate.isDisposed());
    // Teleport into the protected zone retains the immediate interaction guarantee.
    d.update(.11,[{x:18,z:0}]);assert(entries[0].mesh.isEnabled());assert.equal(entries[0].level,0);
  }finally{globalThis.BABYLON=prior;}
});
test("resident off-camera casters survive an orbit and release outside the shadow neighborhood",()=>{
  const scene=sceneStub(),matrix={m:Array(16).fill(0)},engine={getRenderingCanvas:()=>({clientWidth:600,clientHeight:500})};
  const eye={x:0,y:3,z:0},camera={globalPosition:eye,fov:1,fovMode:0},prior=globalThis.BABYLON;
  let inView=true,casts=true;
  scene.getTransformMatrix=()=>matrix;scene.getEngine=()=>engine;scene.getActiveMeshes=()=>({contains:m=>m.isEnabled()});
  class AABB{constructor(min,max){this.boundingBox={minimum:min,maximum:max};}isInFrustum(){return inView;}}
  globalThis.BABYLON={Vector3:class{constructor(x,y,z){Object.assign(this,{x,y,z})}},BoundingInfo:AABB,Frustum:{GetPlanes:()=>[]},Camera:{FOVMODE_HORIZONTAL_FIXED:0}};
  try{
    const d=createDetailManager(scene,camera,{x:0,y:0,z:0},()=>qualityProfiles.high,{keepShadow:()=>casts});
    const e=d.registerDescriptor({min:[19,-1,0],max:[20,2,1]},()=>{
      const m=makeMesh(scene,"canopy",19,0);m.material=null;return m;
    },{size:1,protect:5});
    d.setEnabled(true);d.update(.11,[{x:0,z:0}]);const old=e.mesh;
    inView=false;matrix.m[0]=1;
    for(let i=0;i<80;i++)d.update(.11,[{x:0,z:0}]);
    assert.equal(e.mesh,old);assert(old.isEnabled());
    casts=false;eye.x=-40;matrix.m[0]=2;
    for(let i=0;i<20;i++)d.update(.11,[{x:-40,z:0}]);
    assert(old.isDisposed());assert.equal(e.mesh,null);
  }finally{globalThis.BABYLON=prior;}
});
