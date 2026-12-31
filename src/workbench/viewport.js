import {paintCaveApproach} from "../environment/cave-shape.js";
import {dungeonLayout} from "../game/dungeon-layout.js";
import {definitionForLayout} from "../game/world-definition.js";
import {pointSpace,caveSpace,forestSpace,hollowSpace,isUnderground} from "../game/spaces.js";
import {createHollowView,paintHollowApproaches,hollowTerrainPatches} from "../environment/hollow-render.js";
import {createCaveView} from "../environment/cave-render.js";
import {ropeContactAt} from "../game/rope.js";
import { createQuality } from "../environment/streaming/render-quality.js";
import { createLighting } from "../environment/lighting.js";
import { createDetailManager,descriptorBounds } from "../environment/streaming/lod.js";
import {grassSources,grassSource,grassCatalogMetrics} from "../environment/grass-catalog.js";
import { partitionRegions,sceneResources,regionMesh,renderRegionAt,renderRegionSize } from "../environment/streaming/regions.js";
import { createPlantMotionSystem,plantBatchLimit,grassBatchLimit } from "../environment/plant-render.js";
import { createWaterRenderer } from "../environment/water-render.js";
import {reliefDetails,createReliefBatch,continuousReliefPaint} from "../environment/terrain-detail.js";
import { createTerrainRenderer } from "../environment/terrain-render.js";
import { indexHulls,chunkAt } from "../game/spatial.js";
import { generateLayout,spawn,cells } from "../game/layout.js";
import { groundY,groundNormal,localGroundProfile,dirtCoverage,terrainNormal,terrainOrbitLimit,reliefAt } from "../environment/terrain.js";
import { groundSupport } from "../game/item-surfaces.js";
import { supportBelow,climbContact } from "../game/collision.js";
import { createOutlines } from "./outline.js";
import { createGrassPatches } from "../environment/grass.js";
import { createBushPatches } from "../environment/bushes.js";
import { createContactShadows,createContactMaterial,createRegionalContactShadows } from "../environment/contact-shadows.js";
import { createOutdoorScatter } from "../environment/scatter.js";
import { createWind } from "../environment/wind.js";
import { createFireflyEffects } from "../effects/fireflies.js";
import { createWindTrails } from "../effects/wind-trails.js";
import { createCutaway } from "../environment/cutaway.js";
import { createWorldItemView } from "./scene/world-items.js";
import { createScenePicking } from "./scene/picking.js";

export function createViewport(canvas,layout=generateLayout(),start=spawn,startTick=0) {
  const field=definitionForLayout(layout).terrain,dungeon=dungeonLayout(layout),colliders=dungeon.hulls;indexHulls(colliders);
  const dirtMask=field.dirtMaskForLayout(layout),surfaceAt=(x,z)=>field.groundSurface(colliders,x,z,dirtMask);
  const desktop=globalThis.matchMedia?.("(pointer:fine) and (hover:hover)")?.matches??false;
  const engine = new BABYLON.Engine(canvas, true),quality=createQuality(engine,undefined,undefined,desktop?"high":"balanced");
  const scene = new BABYLON.Scene(engine);
  let space=pointSpace(start)??forestSpace,worldEnabled=false,displaySpace=forestSpace,forestView=null,appearance=["#AAED71","#7FD4E9","#D4BA8E",true];
  const wind=createWind(layout.seed);
  const outlines=createOutlines(scene);
  scene.skipPointerMovePicking=true; // Only explicit taps need collectible picking.
  scene.clearColor = new BABYLON.Color4(0.2, 0.2, 0.2, 1);

  const camera = new BABYLON.ArcRotateCamera(
    "inspection", -Math.PI / 3, Math.PI / 3, 5,
    BABYLON.Vector3.Zero(), scene
  );
  const defaultLowerBeta=camera.lowerBetaLimit;
  camera.lowerRadiusLimit = 1.5;
  camera.upperRadiusLimit = desktop?23:12;
  let zoomTarget=null;
  if(desktop){
    camera.angularSensibilityX=1750;camera.angularSensibilityY=1850;
    // Babylon's native wheel inertia depends on accumulated frame inputs.
    // Use one bounded logarithmic target, so a notch is the same size on
    // a 30Hz and a 144Hz monitor. Touch pinch keeps its native input.
    camera.inputs.removeByType("ArcRotateCameraMouseWheelInput");
    canvas.addEventListener("wheel",e=>{
      e.preventDefault();
      const pixels=e.deltaY*(e.deltaMode===1?40:e.deltaMode===2?canvas.clientHeight:1);
      const delta=Math.max(-180,Math.min(180,pixels));
      zoomTarget=Math.max(camera.lowerRadiusLimit,Math.min(camera.upperRadiusLimit,(zoomTarget??camera.radius)*Math.exp(delta*.00065)));
    },{passive:false});
    canvas.addEventListener("pointerdown",()=>{zoomTarget=null;});
    scene.onBeforeRenderObservable.add(()=>{
      if(zoomTarget===null)return;
      camera.radius+=(zoomTarget-camera.radius)*(1-Math.exp(-Math.min(.20,engine.getDeltaTime()/1000)*15));
      if(Math.abs(zoomTarget-camera.radius)<.004){camera.radius=zoomTarget;zoomTarget=null;}
    });
  }
  camera.panningSensibility = 0;
  camera.useNaturalPinchZoom = true;
  camera.attachControl(canvas, true);
  const cutaway=createCutaway(scene,camera);

  const lighting=createLighting(scene,layout.seed,camera,quality,desktop,wind),windTrails=createWindTrails(scene,wind,layout.seed,lighting),fireflies=createFireflyEffects(scene,camera,layout,lighting);
  lighting.update(0,startTick);
  // Default controls leave the painted colors intact; other values tint relative to them.
  function terrainTint(value, baseline) {
    const color = BABYLON.Color3.FromHexString(value);
    const base = BABYLON.Color3.FromHexString(baseline);
    return new BABYLON.Color3(color.r / base.r, color.g / base.g, color.b / base.b);
  }
  const hollowPatches=hollowTerrainPatches(dungeon.hollow),painted=paintHollowApproaches(paintCaveApproach(continuousReliefPaint(layout),dungeon.mouth),dungeon.hollow,hollowPatches),lods=createDetailManager(scene,camera,start,quality.profile,{ready:lighting.detailReady,keepShadow:lighting.keepShadow,changed(mesh){lighting.detailChanged(mesh);if(mesh.metadata?.cutawayRanges)cutaway.invalidate();}}),terrain=createTerrainRenderer(scene,lods,painted.dirt,painted.rock,hollowPatches.map(p=>p.bounds),field),waterways=createWaterRenderer(scene,lighting,layout);
  const cave=createCaveView(scene,dungeon,terrain.cliffTexture,layout),hollow=createHollowView(scene,dungeon.hollow,terrain.dirtTexture,layout,terrain.cliffTexture,terrain.bankMaterial,hollowPatches,terrain.material);
  const interiors=new Map([[caveSpace,cave],[hollowSpace,hollow]]),views=[...interiors.values()];
  for(const mesh of views.flatMap(v=>v.entrance.getChildMeshes()))if(!mesh.metadata?.noShadow)lighting.registerShadowMesh(mesh,true);
  const contacts = [];
  const playableTerrain={isMesh:m=>terrain.isMesh(m)||views.some(v=>v.isFloor(m)),isEnabled:()=>worldEnabled};
  const items=createWorldItemView(scene,playableTerrain);
  const picking=createScenePicking({canvas,scene,engine,camera,terrain:playableTerrain,layout:{...layout,solidHulls:colliders},cutaway:{visible:(x,y,z,h)=>h?.dungeon?(h.id?.startsWith("hollow:")?hollow:cave).visible(h,y):cutaway.visible(x,y,z)},items});
  const resources=sceneResources(),plants=createPlantMotionSystem();
  let grassMaterial,tuftColor,desiredGrassTint=BABYLON.Color3.White(),outdoor,shadow,referenceShadow;
  const referenceSpot=new BABYLON.Vector3(spawn.x,surfaceAt(spawn.x,spawn.z).y,spawn.z);
  function batches(rows,create,size,extent,cellBatches=false,register=lods.registerDescriptor){
    const limit=cellBatches?grassBatchLimit(engine):plantBatchLimit;
    for(const [key,list] of partitionRegions(rows)){
      const groups=new Map();
      for(const row of list){const cell=cellBatches?chunkAt(row.x,row.z):key;let batch=groups.get(cell);if(!batch)groups.set(cell,batch=[]);batch.push(row);}
      for(const group of groups.values())for(let i=0;i<group.length;i+=limit){
        const batch=group.slice(i,i+limit),make=detail=>regionMesh(create(batch,detail),key);
        register(descriptorBounds(batch,extent),make,{size,key,onBuild:(mesh,detail)=>{cutaway.attach(mesh,detail===0&&!!mesh.metadata?.cutawayRanges);lighting.registerShadowMesh(mesh,!cellBatches,true);}});
      }
    }
  }
  function buildOutdoorDetails(assets, propContacts, referenceFootprint) {
    outdoor=createOutdoorScatter(scene,assets,layout.placements,surfaceAt,[...layout.deadwood,...layout.trees],colliders,wind,resources,lods,(mesh,detail)=>{cutaway.attach(mesh,detail===0);lighting.registerShadowMesh(mesh,true);},layout.bushes,plants,layout.ruins??[]);
    const collectibles=outdoor.collectibles;
    for(const b of layout.bushes)contacts.push([b.x,b.z,b.width*.56,b.depth*.56,.53,b.yaw]);
    batches([...layout.bushes,...layout.treeCrowns],(rows,detail)=>createBushPatches(scene,groundY,rows,wind,resources,plants,detail,lighting),.10,
      b=>({x:b.x,z:b.z,y:b.y??surfaceAt(b.x,b.z).y,rx:Math.max(b.width,b.depth)*.85+.5,rz:Math.max(b.width,b.depth)*.85+.5,ry:b.height+1}));
    const relief=reliefDetails(layout,painted.dirt,cells),reliefMaterial=new BABYLON.StandardMaterial("shared exposed roots and stone chips",scene);
    reliefMaterial.diffuseColor=BABYLON.Color3.White();reliefMaterial.specularColor=BABYLON.Color3.Black();reliefMaterial.backFaceCulling=false;
    for(const [key,rows] of partitionRegions([...relief.roots,...relief.rocks])){
      lods.registerDescriptor(descriptorBounds(rows,r=>({x:r.x,z:r.z,y:surfaceAt(r.x,r.z).y,rx:2.2,rz:2.2,ry:3.6})),level=>
        level?null:regionMesh(createReliefBatch(scene,rows,reliefMaterial),key),{size:.06,protect:7,max:1,key});
    }
    // Ground grass comes from a source recipe; mesh batches still use
    // the exact old footprint, uniform budget and LOD policy.
    function grassBatches(rows,register=lods.registerDescriptor){
      batches(rows,(rows,detail)=>{
        const mesh=createGrassPatches(scene,groundY,rows,wind,resources,plants,detail);
        if(mesh){grassMaterial=mesh.material;tuftColor??=grassMaterial.diffuseColor.clone();grassMaterial.diffuseColor=tuftColor.multiply(desiredGrassTint);}return mesh;
      },.055,t=>({x:t.x,z:t.z,y:t.rootY??surfaceAt(t.x,t.z).y,rx:t.width+t.height,rz:t.width+t.height,ry:t.height+.2}),true,register);
    }
    const groundTufts=rows=>rows.filter(t=>{
      if(t.rootY!=null)return true;
      if(dungeon.mouth&&t.x>dungeon.mouth.x-.45&&t.x<dungeon.mouth.x+2.25&&Math.abs(t.z-dungeon.mouth.z)<1.10)return false;
      if(dungeon.hollow&&[dungeon.hollow.upper,dungeon.hollow.lower].some((m,i)=>{
        const dir=i?-1:1,u=(t.x-m.x)*dir;const bank=hollowPatches[i],roof=bank.contact(t.x,t.z),floor=bank.ground(t.x,t.z);return (u>-2.55&&u<.95&&Math.abs(t.z-m.z)<.95)||roof-floor>.06;
      }))return false;
      return dirtCoverage(t.x,t.z,painted.dirt)<.84||dirtCoverage(t.x,t.z,dirtMask)>=.5;
    }).map(t=>t.rootY==null&&localGroundProfile(colliders,t.x,t.z)?{...t,rootY:surfaceAt(t.x,t.z).y-.038,surfaceNormal:groundNormal(colliders,t.x,t.z)}:t);
    const receivers=new Map(colliders.map(h=>[h.id,h]));
    const receiver=(x,z,c)=>c[6]&&c[6]!==groundSupport?climbContact(receivers.get(c[6]),x,z,.15):surfaceAt(x,z);
    const dynamic=new Set(collectibles.map(item=>item.contact)),shadowMaterial=createContactMaterial(scene);
    lighting.registerContact(shadowMaterial);
    shadow=createRegionalContactShadows(scene,receiver,[...dynamic],shadowMaterial);
    items.initialize(outdoor,shadow,assets.basket?.animate);
    const groundContact=(rows,key,register=lods.registerDescriptor)=>{
      if(!rows.length)return;
      const make=detail=>{
        const selected=detail?rows.filter(c=>Math.max(c[2],c[3])>=(detail===1?.22:.50)):rows;
        return selected.length?regionMesh(createContactShadows(scene,receiver,selected,shadowMaterial,selected.length,detail),key):null;
      };
      register(descriptorBounds(rows,c=>({x:c[0],z:c[1],y:c[7]??surfaceAt(c[0],c[1]).y,rx:Math.max(c[2],c[3]),rz:Math.max(c[2],c[3]),ry:1})),make,{size:.06,protect:9,key});
    };
    // A 2x2 render region can combine its independent logical recipes
    // with existing moss, relief and prop contacts in the original batches.
    const groups=new Map();
    function group(key){let g=groups.get(key);if(!g)groups.set(key,g={sources:[],tufts:[],extraTufts:[],contacts:[],extraContacts:[]});return g;}
    const base=grassSource(layout.grass,"camp");
    for(const [key,rows] of partitionRegions(groundTufts(base.tufts)))group(key).tufts.push(...rows);
    for(const [key,rows] of partitionRegions([...outdoor.mossTufts,...relief.grass]))group(key).extraTufts.push(...rows);
    for(const [key,rows] of partitionRegions([...contacts,...base.contacts].filter(c=>!dynamic.has(c)),c=>({x:c[0],z:c[1]})))group(key).contacts.push(...rows);
    for(const [key,rows] of partitionRegions([...propContacts,...outdoor.contacts].filter(c=>!dynamic.has(c)),c=>({x:c[0],z:c[1]})))group(key).extraContacts.push(...rows);
    for(const source of grassSources(layout.grass)){
      if(source.key==="camp")continue;
      const b=source.bounds,key=renderRegionAt((b.minX+b.maxX)*.5,(b.minZ+b.maxZ)*.5);
      group(key).sources.push(source);
    }
    for(const [key,g] of groups){
      if(!g.sources.length){grassBatches([...g.tufts,...g.extraTufts]);groundContact([...g.contacts,...g.extraContacts],key);continue;}
      const [rx,rz]=key.split(":").map(Number),regionSize=renderRegionSize;
      const region={minX:rx*regionSize-regionSize*.5,minZ:rz*regionSize-regionSize*.5,maxX:rx*regionSize+regionSize*.5,maxZ:rz*regionSize+regionSize*.5};
      const bounds=descriptorBounds([region,...g.sources.map(s=>s.bounds)],b=>({x:(b.minX+b.maxX)*.5,z:(b.minZ+b.maxZ)*.5,y:0,rx:(b.maxX-b.minX)*.5+2,rz:(b.maxZ-b.minZ)*.5+2,ry:12}));
      lods.registerSource(bounds,function*(register){
        const tufts=g.tufts.slice(),contacts=g.contacts.slice();
        for(const source of g.sources){
          const data=grassSource(layout.grass,source.key);
          tufts.push(...groundTufts(data.tufts));contacts.push(...data.contacts);
          yield;
        }
        tufts.push(...g.extraTufts);contacts.push(...g.extraContacts);
        grassBatches(tufts,register);groundContact(contacts,key,register);
      },{key});
    }
    if(referenceFootprint){
      referenceShadow=createContactShadows(scene,0,[[0,0,...referenceFootprint]],shadow.material);
      referenceShadow.name="character contact shadow";
      referenceShadow.unfreezeWorldMatrix();movePlayerShadow(referenceShadow,referenceSpot);referenceShadow.setEnabled(false);
    }
    outdoor.setEnabled(terrain.isEnabled());shadow.setEnabled(terrain.isEnabled());lods.setEnabled(terrain.isEnabled());
  }
  function sceneryMetrics(){
    const all=scene.meshes.filter(m=>m.metadata?.renderRegion!=null),active=scene.getActiveMeshes();
    return {resident:new Set(all.map(m=>m.metadata.renderRegion)).size,
      visible:new Set(active.data.slice(0,active.length).filter(m=>m.metadata?.renderRegion!=null).map(m=>m.metadata.renderRegion)).size,
      batches:all.length,resources:resources.size,detail:lods.metrics(),grass:grassCatalogMetrics(layout.grass)};
  }
  function setEnvironment(active, groundColor, skyColor, dirtColor = "#D4BA8E", characterStudy = false) {
    worldEnabled=active;appearance=[groundColor,skyColor,dirtColor,characterStudy];
    displaySpace=characterStudy?space:forestSpace;
    const outside=active&&!isUnderground(displaySpace);
    terrain.setEnabled(outside);waterways.setEnabled(outside);for(const v of views)v.setSpace(displaySpace,active);
    if(!outside){windTrails.clear();fireflies.clear();}
    shadow?.setEnabled(active);
    if (!active) referenceShadow?.setEnabled(false);
    outdoor?.setEnabled(active);lods.setEnabled(outside);
    lighting.setEnvironment(outside,characterStudy,skyColor,active&&isUnderground(displaySpace)?displaySpace:false);
    const grassTint=terrainTint(groundColor, "#AAED71");desiredGrassTint=grassTint;
    terrain.setTint(grassTint,terrainTint(dirtColor, "#D4BA8E"));
    if(grassMaterial)grassMaterial.diffuseColor = tuftColor.multiply(grassTint);
    zoomTarget=null;const underground=isUnderground(displaySpace)&&active;
    camera.lowerRadiusLimit=underground?2.75:1.5;camera.upperRadiusLimit=underground?8.5:desktop&&active?23:12;
    camera.lowerBetaLimit=underground?.30:defaultLowerBeta;camera.upperBetaLimit=underground?.94:active?Math.PI/2-.025:null;
    if (active) camera.beta = Math.min(camera.beta, camera.upperBetaLimit);
  }
  let orbitCache=null;
  function protectTerrainView(actor,traversal=null){
    // Cliff traversal has a physical outward side. Never let the orbit
    // camera move into the wall and show the underside of the terrain.
    if(traversal?.kind==="rope"&&traversal.plan.type==="climb"){
      const contact=ropeContactAt(traversal.plan,traversal.progress),[nx,ny,nz]=contact.normal;
      if(contact.wall>.28&&Math.hypot(nx,nz)>.1){
        const outward=Math.atan2(nz,nx),delta=Math.atan2(Math.sin(camera.alpha-outward),Math.cos(camera.alpha-outward)),
          limit=Math.PI/2-.14;
        if(Math.abs(delta)>limit){camera.alpha=outward+Math.sign(delta)*limit;camera.inertialAlphaOffset=0;}
      }
    }
    const {x,y,z}=camera.target,a=camera.alpha,r=camera.radius;
    const old=orbitCache,fx=actor.x,fy=actor.y,fz=actor.z;
    if(!old||old.x!==x||old.y!==y||old.z!==z||old.a!==a||old.r!==r||old.fx!==fx||old.fy!==fy||old.fz!==fz){
      const needsBodyRay=Math.abs(reliefAt(fx,fz))>.015||Math.abs(reliefAt(x,z))>.015||y-fy>.9;
      orbitCache={x,y,z,a,r,fx,fy,fz,beta:terrainOrbitLimit({x,y,z},a,r,needsBodyRay||localGroundProfile(colliders,fx,fz)?actor:null,colliders)};
    }
    camera.upperBetaLimit=orbitCache.beta;
    if(camera.beta>orbitCache.beta){camera.beta=orbitCache.beta;camera.inertialBetaOffset=0;}
  }
  let supportCache=null;
  function visualSupport(point){
    const {x,y,z}=point;
    if(supportCache&&x===supportCache.x&&y===supportCache.y&&z===supportCache.z)return supportCache.result;
    const result=supportBelow(colliders,x,z,y+.065,false,.25);
    supportCache={x,y,z,result};return result;
  }
  function movePlayerShadow(mesh,point){
    if(!mesh)return;
    const {x,z}=point,support=visualSupport(point),
      y=(support?.y??surfaceAt(x,z).y)+.013;
    const height=Math.max(0,point.y-y);
    mesh.visibility=Math.max(.12,1-height*.65);
    mesh.scaling.setAll(1+Math.min(.6,height*.30));
    if(mesh.position.x===x&&mesh.position.y===y&&mesh.position.z===z)return;
    const normal=support?.normal??terrainNormal(x,z),axis=new BABYLON.Vector3(normal[2],0,-normal[0]);
    mesh.position.set(x,y,z);
    mesh.rotationQuaternion=axis.lengthSquared()>1e-8?BABYLON.Quaternion.RotationAxis(axis,Math.acos(normal[1])):BABYLON.Quaternion.Identity();
  }
  const veil=document.createElement("div");veil.style.cssText="position:fixed;inset:0;z-index:20;pointer-events:none;background:#11131a;opacity:0;transition:opacity 300ms ease-out";document.body.append(veil);
  let fadeFrame=0;
  function syncSpace(actor,game=true){
    const next=pointSpace(actor);
    if(!game||!next||next===space)return false;
    cancelAnimationFrame(fadeFrame);
    veil.style.transition="none";veil.style.opacity="1";
    if(isUnderground(next)){forestView={radius:camera.radius,beta:camera.beta};camera.radius=Math.max(4.9,Math.min(camera.radius,6.1));camera.beta=Math.min(.81,camera.beta);}
    else if(forestView){camera.radius=forestView.radius;camera.beta=forestView.beta;forestView=null;}
    space=next;orbitCache=null;supportCache=null;
    setEnvironment(worldEnabled,...appearance);camera.target.set(actor.x,actor.y+.63,actor.z);
    camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
    fadeFrame=requestAnimationFrame(()=>{fadeFrame=requestAnimationFrame(()=>{veil.style.transition="opacity 300ms ease-out";veil.style.opacity="0";});});
    return true;
  }
  setEnvironment(false, "#AAED71", "#7FD4E9");
  const {initialize:_,...itemAPI}=items;
  return { engine, scene, camera, desktop, quality, wind, lighting,terrain,sceneryMetrics,fireflyMetrics:fireflies.metrics, colliders,space:()=>space,syncSpace, surfaceAt,outlines,setEnvironment, buildOutdoorDetails, referenceSpot,
    ...picking,...itemAPI,waterEntryRipple:waterways.entry,
    reactVegetation(dt,actors,tick,traversal=null,wildlifeContacts=[]){
      wind.update(dt,tick);lighting.update(dt,tick,actors[0]);waterways.update(dt,actors[0],terrain.isEnabled());
      cutaway.focus(isUnderground(displaySpace)?null:actors[0]??null,dt);
      const active=terrain.isEnabled();
      if(worldEnabled&&isUnderground(displaySpace)){interiors.get(displaySpace)?.cutaway(camera.globalPosition,actors[0],Math.min(.25,Math.max(dt,engine.getDeltaTime()/1000)),lighting.frame.daylight);outdoor?.updateVisibility(dt,camera.globalPosition,actors);shadow?.updateVisibility(dt,camera.globalPosition,actors);}
      if(active){if(actors.length){protectTerrainView(actors[0],traversal);for(const v of views)v.exteriorCutaway(camera.globalPosition,actors[0],Math.min(.25,Math.max(dt,engine.getDeltaTime()/1000)));}lods.update(dt,actors);outdoor?.updateVisibility(dt,camera.globalPosition,actors);shadow?.updateVisibility(dt,camera.globalPosition,actors);plants.react(dt,wildlifeContacts.length?actors.concat(wildlifeContacts):actors);outdoor?.swayFruit();}
      // Snapshot shadow casters after regional LOD construction/disposal,
      // so the depth pass sees the same resident geometry as the main pass.
      lighting.updateShadow(dt);
      windTrails.update(dt,actors[0],active);fireflies.update(dt,actors,active);
    },
    createPlayerShadow(){
      const mesh=createContactShadows(scene,0,[[0,0,.44,.32,.34]],shadow.material);
      mesh.unfreezeWorldMatrix();mesh.name="remote character shadow";return mesh;
    },
    setReferenceVisible: visible => referenceShadow?.setEnabled(visible),
    cameraSupportHeight:point=>visualSupport(point)?.y??surfaceAt(point.x,point.z).y,movePlayerShadow,moveReferenceShadow:point=>movePlayerShadow(referenceShadow,point) };
}
