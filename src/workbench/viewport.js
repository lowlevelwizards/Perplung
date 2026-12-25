import { createQuality } from "../environment/render-quality.js";
import { createLighting } from "../environment/lighting.js";
import { createDetailManager,descriptorBounds } from "../environment/lod.js";
import { partitionRegions,sceneResources,regionMesh } from "../environment/regions.js";
import { createPlantMotionSystem,plantBatchLimit,grassBatchLimit } from "../environment/plant-render.js";
import { createWaterRenderer } from "../environment/water-render.js";
import { itemSplashStrength } from "../effects/surface.js";
import { createTerrainRenderer } from "../environment/terrain-render.js";
import { indexHulls,createSpatialIndex,around,chunkAt } from "../game/spatial.js";
import { holdGestureMs } from "../game/actions.js";
import { generateLayout,spawn } from "../game/layout.js";
import { groundY,surfaceAt,terrainNormal } from "../environment/terrain.js";
import { rayItemSurface,rayWaterSurface,groundSupport,waterSupport } from "../game/item-surfaces.js";
import { supportBelow,climbContact } from "../game/collision.js";
import { createOutlines } from "./outline.js";
import { createGrassPatches } from "../environment/grass.js";
import { createBushPatches } from "../environment/bushes.js";
import { createContactShadows,createContactMaterial,createRegionalContactShadows } from "../environment/contact-shadows.js";
import { createOutdoorScatter } from "../environment/scatter.js";
import { createWind } from "../environment/wind.js";
import { createWindTrails } from "../effects/wind-trails.js";
import { createCutaway } from "../environment/cutaway.js";
import { changedItemIdsSince } from "../game/item-index.js";
import { createItemSettling } from "../environment/settle.js";

export function createViewport(canvas,layout=generateLayout(),start=spawn,startTick=0) {
  indexHulls(layout.solidHulls);
  const itemSpatial=createSpatialIndex(3);
  const engine = new BABYLON.Engine(canvas, true),quality=createQuality(engine);
  const scene = new BABYLON.Scene(engine);
  const wind=createWind(layout.seed);
  const outlines=createOutlines(scene);
  scene.skipPointerMovePicking=true; // Only explicit taps need collectible picking.
  scene.clearColor = new BABYLON.Color4(0.2, 0.2, 0.2, 1);

  const camera = new BABYLON.ArcRotateCamera(
    "inspection", -Math.PI / 3, Math.PI / 3, 5,
    BABYLON.Vector3.Zero(), scene
  );
  camera.lowerRadiusLimit = 1.5;
  camera.upperRadiusLimit = 12;
  camera.panningSensibility = 0;
  camera.useNaturalPinchZoom = true;
  camera.attachControl(canvas, true);
  const cutaway=createCutaway(scene,camera);

  const lighting=createLighting(scene,layout.seed),windTrails=createWindTrails(scene,wind,layout.seed,lighting);
  lighting.update(0,startTick);
  // Default controls leave the painted colors intact; other values tint relative to them.
  function terrainTint(value, baseline) {
    const color = BABYLON.Color3.FromHexString(value);
    const base = BABYLON.Color3.FromHexString(baseline);
    return new BABYLON.Color3(color.r / base.r, color.g / base.g, color.b / base.b);
  }
  const lods=createDetailManager(scene,camera,start,quality.profile),terrain=createTerrainRenderer(scene,lods),waterways=createWaterRenderer(scene,lighting,layout);
  const contacts = [];
  const tapHandlers=[];
  const contactsDown=new Set();
  let tap=null;
  canvas.addEventListener("pointerdown",e=>{
    contactsDown.add(e.pointerId);
    tap=contactsDown.size===1&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY,started:performance.now()}:null;
  });
  canvas.addEventListener("pointermove",e=>{
    if(tap?.id===e.pointerId&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>9)tap=null;
  });
  function endTap(e){
    contactsDown.delete(e.pointerId);
    const ok=e.type==="pointerup"&&tap?.id===e.pointerId&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<=9;
    const held=ok&&performance.now()-tap.started>=holdGestureMs;
    tap=null;
    if(ok)for(const handler of tapHandlers)if(handler(e.clientX,e.clientY,held))break;
  }
  for(const name of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(name,endTap);
  // A camera/viewport snapshot is shared by every point in the same query.
  const identity=BABYLON.Matrix.Identity();
  let projectionData=null,revision=0;
  function projection(rect=canvas.getBoundingClientRect()){
    const w=engine.getRenderWidth(),h=engine.getRenderHeight(),view=camera.getViewMatrix(),proj=camera.getProjectionMatrix();
    const key=[view.updateFlag,proj.updateFlag,w,h,rect.left,rect.top,rect.width,rect.height];
    if(projectionData&&key.every((v,i)=>v===projectionData.key[i]))return projectionData;
    const transform=view.multiply(proj),area=camera.viewport.toGlobal(w,h);
    projectionData={key,revision:++revision,project(point){
      const p=BABYLON.Vector3.Project(point,identity,transform,area);
      return {x:rect.left+p.x/w*rect.width,y:rect.top+p.y/h*rect.height,z:p.z};
    }};
    return projectionData;
  }
  function groundAt(x,y){
    const r=canvas.getBoundingClientRect();
    if(x<r.left||x>r.right||y<r.top||y>r.bottom)return null;
    const ray=scene.createPickingRay(x-r.left,y-r.top,BABYLON.Matrix.Identity(),camera);
    if(ray.direction.y>=-.001)return null;
    const hit=scene.pickWithRay(ray,m=>terrain.isMesh(m));
    const water=hit?.hit?rayWaterSurface(ray.origin,ray.direction,hit.distance):null;
    const prop=rayItemSurface(layout.solidHulls,ray.origin,ray.direction,water?.distance??(hit?.hit?hit.distance:Infinity),cutaway.visible);
    return prop?{...prop,y:prop.surfaceY}:water?{...water,y:water.surfaceY}:hit?.hit?{x:hit.pickedPoint.x,y:hit.pickedPoint.y,z:hit.pickedPoint.z,surfaceY:hit.pickedPoint.y,supportId:groundSupport}:null;
  }
  function pickCollectible(x,y){
    const r=canvas.getBoundingClientRect();
    // Static solid batches are resolved by the shared hull ray below,
    // including the cutaway mask. Never let a hidden render mesh override it.
    const occluder=m=>terrain.isMesh(m)&&m.isEnabled();
    const pick=scene.pick(x-r.left,y-r.top,m=>m.isEnabled()&&(!!m.metadata?.collectibleAt||occluder(m)));
    const exact=pick?.hit?pick.pickedMesh.metadata?.collectibleAt?.(pick.thinInstanceIndex):null;
    if(exact?.active){
      const ray=scene.createPickingRay(x-r.left,y-r.top,BABYLON.Matrix.Identity(),camera);
      if(!rayItemSurface(layout.solidHulls,ray.origin,ray.direction,Math.max(0,pick.distance-.025),cutaway.visible))return exact;
    }
    let best=15,found=null;
    const {project}=projection(r);
    for(const item of collectibles){
      if(!item.active||!item.pool?.mesh?.isEnabled())continue;
      const center=new BABYLON.Vector3(item.x,item.y,item.z),p=project(center);
      const d=Math.hypot(x-p.x,y-p.y);
      if(p.z>=0&&p.z<=1&&d<best){
        // Forgiving tap radius must not select through an opaque rock.
        const dir=center.subtract(camera.globalPosition),distance=dir.length();
        const blocked=scene.pickWithRay(new BABYLON.Ray(camera.globalPosition,dir.normalize(),Math.max(0,distance-.025)),occluder);
        if(!blocked?.hit&&!rayItemSurface(layout.solidHulls,camera.globalPosition,dir,Math.max(0,distance-.025),cutaway.visible)){best=d;found=item;}
      }
    }
    return found;
  }
  const resources=sceneResources(),plants=createPlantMotionSystem();
  let grassMaterial,tuftColor,desiredGrassTint=BABYLON.Color3.White(),outdoor,shadow,referenceShadow,collectibles=[],records=new Map(),lastItemRevision=-1,flushScatter=()=>{};
  const referenceSpot=new BABYLON.Vector3(spawn.x,surfaceAt(spawn.x,spawn.z).y,spawn.z);
  function batches(rows,create,size,extent,cellBatches=false){
    const limit=cellBatches?grassBatchLimit(engine):plantBatchLimit;
    for(const [key,list] of partitionRegions(rows)){
      const groups=new Map();
      for(const row of list){const cell=cellBatches?chunkAt(row.x,row.z):key;let batch=groups.get(cell);if(!batch)groups.set(cell,batch=[]);batch.push(row);}
      for(const group of groups.values())for(let i=0;i<group.length;i+=limit){
        const batch=group.slice(i,i+limit),make=detail=>regionMesh(create(batch,detail),key);
        lods.registerDescriptor(descriptorBounds(batch,extent),make,{size,key,onBuild:(mesh,detail)=>cutaway.attach(mesh,detail===0&&!!mesh.metadata?.cutawayRanges)});
      }
    }
  }
  function buildOutdoorDetails(assets, propContacts, referenceFootprint) {
    outdoor=createOutdoorScatter(scene,assets,layout.placements,surfaceAt,[...layout.deadwood,...layout.trees],layout.solidHulls,wind,resources,lods,(mesh,detail)=>cutaway.attach(mesh,detail===0),layout.bushes,plants);
    collectibles=outdoor.collectibles;flushScatter=outdoor.flushUpdates;
    for(const b of layout.bushes)contacts.push([b.x,b.z,b.width*.56,b.depth*.56,.53,b.yaw]);
    batches([...layout.bushes,...layout.treeCrowns],(rows,detail)=>createBushPatches(scene,groundY,[],rows,[],wind,resources,plants,detail).mesh,.10,
      b=>({x:b.x,z:b.z,y:b.y??surfaceAt(b.x,b.z).y,rx:Math.max(b.width,b.depth)*.85+.5,rz:Math.max(b.width,b.depth)*.85+.5,ry:b.height+1}));
    contacts.push(...layout.grass.contacts);
    batches([...layout.grass.tufts,...outdoor.mossTufts],(rows,detail)=>{
      const {mesh}=createGrassPatches(scene,groundY,[],{tufts:rows,contacts:[]},wind,resources,plants,detail);
      if(mesh){grassMaterial=mesh.material;tuftColor??=grassMaterial.diffuseColor.clone();grassMaterial.diffuseColor=tuftColor.multiply(desiredGrassTint);}return mesh;
    },.055,t=>({x:t.x,z:t.z,y:t.rootY??surfaceAt(t.x,t.z).y,rx:t.width+t.height,rz:t.width+t.height,ry:t.height+.2}),true);
    records=new Map(collectibles.map((record,order)=>{record.spatialOrder=order;return [record.id,record];}));lastItemRevision=-1;
    const receivers=new Map(layout.solidHulls.map(h=>[h.id,h]));
    const receiver=(x,z,c)=>c[6]&&c[6]!==groundSupport?climbContact(receivers.get(c[6]),x,z,.15):surfaceAt(x,z);
    const dynamic=new Set(collectibles.map(item=>item.contact)),shadowMaterial=createContactMaterial(scene);
    lighting.registerContact(shadowMaterial);
    shadow=createRegionalContactShadows(scene,receiver,[...dynamic],shadowMaterial);
    const staticContacts=[...contacts,...propContacts,...outdoor.contacts].filter(c=>!dynamic.has(c));
    for(const [key,rows] of partitionRegions(staticContacts,c=>({x:c[0],z:c[1]}))){
      const make=detail=>{
        const selected=detail?rows.filter(c=>Math.max(c[2],c[3])>=(detail===1?.22:.50)):rows;
        return selected.length?regionMesh(createContactShadows(scene,receiver,selected,shadowMaterial,selected.length,detail),key):null;
      };
      lods.registerDescriptor(descriptorBounds(rows,c=>({x:c[0],z:c[1],y:c[7]??surfaceAt(c[0],c[1]).y,rx:Math.max(c[2],c[3]),rz:Math.max(c[2],c[3]),ry:1})),make,{size:.06,protect:9,key});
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
      batches:all.length,resources:resources.size,detail:lods.metrics()};
  }
  function setEnvironment(active, groundColor, skyColor, dirtColor = "#D4BA8E", characterStudy = false) {
    terrain.setEnabled(active);waterways.setEnabled(active);
    if(!active)windTrails.clear();
    shadow?.setEnabled(active);
    if (!active) referenceShadow?.setEnabled(false);
    outdoor?.setEnabled(active);lods.setEnabled(active);
    lighting.setEnvironment(active,characterStudy,skyColor);
    const grassTint=terrainTint(groundColor, "#AAED71");desiredGrassTint=grassTint;
    terrain.setTint(grassTint,terrainTint(dirtColor, "#D4BA8E"));
    if(grassMaterial)grassMaterial.diffuseColor = tuftColor.multiply(grassTint);
    camera.upperBetaLimit = active ? Math.PI / 2 - 0.025 : null;
    if (active) camera.beta = Math.min(camera.beta, camera.upperBetaLimit);
  }
  const settling=createItemSettling(scene,()=>flushScatter());let splash=null;
  function hideCollectible(item){itemSpatial.remove(item.id);settling.stop(item.id);if(!item.take())return false;shadow?.hideContact(item.contact);return true;}
  function showCollectible(item,placement,changedCook){
    if(placement.supportId!==waterSupport&&item.supportId!==waterSupport)settling.stop(item.id);
    const placed=item.active?item.relocate(placement,changedCook):item.restore(placement,terrain.isEnabled());
    if(placed){if(placement.supportId===waterSupport){if(item.contact[6]!==waterSupport)shadow?.hideContact(item.contact);item.contact.splice(0,item.contact.length,...placement.contact);}else shadow?.moveContact(item.contact,placement.contact);}
    return placed;
  }
  function syncWorld(world){
    if(lastItemRevision===world.itemRevision)return;
    const initial=lastItemRevision<0,ids=initial?null:changedItemIdsSince(world,lastItemRevision);
    const changedRows=ids?ids.map(id=>world.items[id]).filter(Boolean):Object.values(world.items);
    lastItemRevision=world.itemRevision;
    // Renewable fruit may receive a new identity while its previous item
    // remains in inventory. Register it through the same regional pool.
    for(const state of changedRows){
      if(records.has(state.id))continue;
      const record=outdoor?.addItem(state);if(!record)continue;
      record.spatialOrder=collectibles.length-1;records.set(record.id,record);
      if(state.location.type==="ground"){
        itemSpatial.set(record.id,record,around(record.x,record.z),record.spatialOrder);
        if(record.supportId!==waterSupport)shadow?.moveContact(record.contact,[...record.contact]);
      }
    }
    // Keep the pre-confirmed endpoint for incoming props. A late-joining
    // client starts at the already-confirmed pile, not the old world scatter.
    for(const p of Object.values(world.players))for(const l of p.transfer?.landings??[]){
      const r=records.get(l.id);if(!r)continue;
      r.pendingLanding=l;
      if(r.pendingSplash?.startTick!==p.transfer.startTick)r.pendingSplash={startTick:p.transfer.startTick,style:p.transfer.style,originY:p.motion.position.y};
    }
    const joining=new Set();
    if(!initial)for(const state of changedRows){
      const r=records.get(state.id),pile=state.location.type==="ground"?state.location.containerId:null;
      if(r&&pile?.startsWith("pile:")&&(!r.active||r.pileId!==pile))joining.add(pile);
    }
    for(const state of changedRows){
      const record=records.get(state.id);if(!record)continue;
      const onGround=state.location.type==="ground",changedCook=!!record.cooked!==!!state.cooked;
      const pile=onGround?state.location.containerId??null:null,animate=onGround&&joining.has(pile);
      const l=record.pendingLanding,wasFloating=record.active&&record.supportId===waterSupport,nowFloating=state.supportId===waterSupport;
      record.cooked=!!state.cooked;record.pileId=pile;
      if(!onGround){if(record.active)hideCollectible(record);if(state.location.type!=="transfer"){record.pendingLanding=null;record.pendingSplash=null;}continue;}
      const changed=changedCook||!record.active||record.x!==state.x||record.z!==state.z||record.rotation[1]!==state.rotation[1]||record.burial!==state.burial||record.supportId!==state.supportId||Math.abs(record.surfaceY-state.surfaceY)>1e-5;
      let from=null;
      if((nowFloating||wasFloating)&&record.active)from=(record.displayMatrix??record.matrix).clone();
      else if(animate)from=record.active?(record.displayMatrix??record.matrix).clone():l?record.prepareDrop(l.x,l.z,l.yaw,l.burial,l).matrix:null;
      if(changed){
        showCollectible(record,record.prepareDrop(state.x,state.z,state.rotation[1],state.burial,state),changedCook);
        record.rotation=[...state.rotation];
        if(nowFloating||wasFloating)settling.float(record,from,!nowFloating);
        if(!initial&&nowFloating&&l&&terrain.isEnabled()){
          const from=record.pendingSplash;
          splash?.(l.x,l.z,itemSplashStrength(state,from?.style??"place",from?.originY??l.surfaceY,l.surfaceY));
        }
      }
      if(record.active&&(changed||initial))itemSpatial.set(record.id,record,around(record.x,record.z),record.spatialOrder);
      if(animate&&!nowFloating&&!wasFloating&&record.active)settling.start(record,from??record.matrix);
      record.pendingLanding=null;record.pendingSplash=null;
    }
    flushScatter();shadow?.flushContacts();
  }
  function visualSupport(point){
    return supportBelow(layout.solidHulls,point.x,point.z,point.y+.065,false,.25);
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
  setEnvironment(false, "#AAED71", "#7FD4E9");
  return { engine, scene, camera, quality, wind, lighting,terrain,sceneryMetrics, colliders:layout.solidHulls, projection,surfaceAt,groundAt,outlines,pickCollectible,onTap:fn=>tapHandlers.push(fn),setEnvironment, buildOutdoorDetails, referenceSpot,
    getCollectibles:()=>collectibles,nearbyCollectibles:(x,z,r)=>itemSpatial.query(around(x,z,r)),getRecord:id=>records.get(id),syncWorld,setWaterSplash:fn=>{splash=fn;},
    reactVegetation(dt,actors,tick){
      wind.update(dt,tick);lighting.update(dt,tick);waterways.update(dt,actors[0],terrain.isEnabled());
      cutaway.focus(actors[0]??null,dt);
      const active=terrain.isEnabled();
      if(active){lods.update(dt,actors);outdoor?.updateVisibility(dt,camera.globalPosition,actors);shadow?.updateVisibility(dt,camera.globalPosition,actors);plants.react(dt,actors);outdoor?.swayFruit();}
      windTrails.update(dt,actors[0],active);
    },
    createPlayerShadow(){
      const mesh=createContactShadows(scene,0,[[0,0,.44,.32,.34]],shadow.material);
      mesh.unfreezeWorldMatrix();mesh.name="remote character shadow";return mesh;
    },
    setReferenceVisible: visible => referenceShadow?.setEnabled(visible),
    cameraSupportHeight:point=>visualSupport(point)?.y??surfaceAt(point.x,point.z).y,movePlayerShadow,moveReferenceShadow:point=>movePlayerShadow(referenceShadow,point) };
}
