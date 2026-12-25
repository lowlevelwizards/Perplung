import { indexHulls,createSpatialIndex,around } from "../game/spatial.js";
import { holdGestureMs } from "../game/actions.js";
import { generateLayout,spawn } from "../game/layout.js";
import { groundY,clearingLift,surfaceAt,terrainMeshData,terrainExtent,dirtMask,dirtMaskSize,terrainNormal } from "../environment/terrain.js";
import { rayItemSurface,groundSupport } from "../game/item-surfaces.js";
import { supportBelow,climbContact } from "../game/collision.js";
import { createOutlines } from "./outline.js";
import { createGrassPatches, createGrassGroundTexture } from "../environment/grass.js";
import { createBushPatches } from "../environment/bushes.js";
import { createContactShadows } from "../environment/contact-shadows.js";
import { createOutdoorScatter } from "../environment/scatter.js";
import { createWind } from "../environment/wind.js";
import { createWindTrails } from "../effects/wind-trails.js";
import { createCutaway } from "../environment/cutaway.js";
import { createItemSettling } from "../environment/settle.js";

export function createViewport(canvas,layout=generateLayout()) {
  indexHulls(layout.solidHulls);
  const itemSpatial=createSpatialIndex(3);
  const engine = new BABYLON.Engine(canvas, true);
  const scene = new BABYLON.Scene(engine);
  const wind=createWind(layout.seed),windTrails=createWindTrails(scene,wind,layout.seed);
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

  const fill = new BABYLON.HemisphericLight("fill", BABYLON.Vector3.Up(), scene);

  const key = new BABYLON.DirectionalLight(
    "key", new BABYLON.Vector3(-1, -2, -1), scene
  );
  // One reusable sky fill and sun. Keep the neutral studio for asset inspection.
  const neutral = BABYLON.Color3.White(), studioGround = BABYLON.Color3.Black();
  const skyFill = BABYLON.Color3.FromHexString("#E4F0FF");
  const groundBounce = BABYLON.Color3.FromHexString("#B2C3A4");
  const sunlight = BABYLON.Color3.FromHexString("#FFF0D0");
  const characterStudioBounce = BABYLON.Color3.FromHexString("#A8A8A8");
  function setLighting(outdoors, characterStudy) {
    fill.intensity = outdoors ? 0.76 : 0.65;
    fill.diffuse.copyFrom(outdoors ? skyFill : neutral);
    fill.specular.copyFrom(outdoors ? skyFill : neutral);
    fill.groundColor.copyFrom(outdoors ? groundBounce : characterStudy ? characterStudioBounce : studioGround);
    key.direction.set(-1,-2,!outdoors && characterStudy ? 1 : -1);
    key.intensity = outdoors ? 0.60 : 0.7;
    key.diffuse.copyFrom(outdoors ? sunlight : neutral);
    key.specular.copyFrom(outdoors ? sunlight : neutral);
  }
  // A minimal outdoor backdrop for the existing campfire composition.
  const studioColor = scene.clearColor.clone();
  function terrainTexture(name, repeat) {
    const url = new URL("../../assets/textures/" + name + ".webp", import.meta.url);
    const fresh = new URL(import.meta.url).searchParams.get("_fresh");
    if (fresh) url.searchParams.set("_fresh", fresh);
    const texture = name === "grass"
      ? createGrassGroundTexture(scene, url.href)
      : new BABYLON.Texture(url.href, scene, false, true, BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
    texture.wrapU = texture.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
    texture.uScale = texture.vScale = repeat;
    texture.anisotropicFilteringLevel = 4;
    return texture;
  }
  // Default controls leave the painted colors intact; other values tint relative to them.
  function terrainTint(value, baseline) {
    const color = BABYLON.Color3.FromHexString(value);
    const base = BABYLON.Color3.FromHexString(baseline);
    return new BABYLON.Color3(color.r / base.r, color.g / base.g, color.b / base.b);
  }
  function terrainMesh(name,outer){
    const mesh=new BABYLON.Mesh(name,scene),data=new BABYLON.VertexData();
    Object.assign(data,terrainMeshData(outer));data.applyToMesh(mesh);
    mesh.position.y=groundY;mesh.freezeWorldMatrix();return mesh;
  }
  const ground=terrainMesh("study ground",true);
  ground.isPickable=true;
  const grass = new BABYLON.StandardMaterial("study grass", scene);
  grass.specularColor = BABYLON.Color3.Black();grass.backFaceCulling=false;
  const tile = terrainTexture("grass", 12.5);
  grass.diffuseTexture = tile;
  ground.material = grass;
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
    const hit=scene.pickWithRay(ray,m=>m===ground);
    const prop=rayItemSurface(layout.solidHulls,ray.origin,ray.direction,hit?.hit?hit.distance:Infinity,cutaway.visible);
    return prop?{...prop,y:prop.surfaceY}:hit?.hit?{x:hit.pickedPoint.x,y:hit.pickedPoint.y,z:hit.pickedPoint.z,surfaceY:hit.pickedPoint.y,supportId:groundSupport}:null;
  }
  function pickCollectible(x,y){
    const r=canvas.getBoundingClientRect();
    // Static solid batches are resolved by the shared hull ray below,
    // including the cutaway mask. Never let a hidden render mesh override it.
    const occluder=m=>m===ground&&m.isEnabled();
    const pick=scene.pick(x-r.left,y-r.top,m=>m.isEnabled()&&(!!m.metadata?.collectibleAt||occluder(m)));
    const exact=pick?.hit?pick.pickedMesh.metadata?.collectibleAt?.(pick.thinInstanceIndex):null;
    if(exact?.active){
      const ray=scene.createPickingRay(x-r.left,y-r.top,BABYLON.Matrix.Identity(),camera);
      if(!rayItemSurface(layout.solidHulls,ray.origin,ray.direction,Math.max(0,pick.distance-.025),cutaway.visible))return exact;
    }
    let best=15,found=null;
    const {project}=projection(r);
    for(const item of collectibles){
      if(!item.active)continue;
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
  let grassPatches,grassReaction,tuftColor;
  const bushes=createBushPatches(scene,ground.position.y,contacts,layout.bushes,layout.treeCrowns,wind),bushPatches=bushes.mesh;
  cutaway.attach(bushPatches);
  // One continuous dirt mask follows exactly the same terrain triangles.
  const clearing=terrainMesh("bare earth clearing and paths",false);
  clearing.unfreezeWorldMatrix();clearing.position.y=groundY+clearingLift;clearing.freezeWorldMatrix();
  const referenceSpot=new BABYLON.Vector3(spawn.x,surfaceAt(spawn.x,spawn.z).y,spawn.z);
  clearing.isPickable=false;
  const dirt=new BABYLON.StandardMaterial("study dirt",scene);
  dirt.specularColor=BABYLON.Color3.Black();dirt.backFaceCulling=false;
  const dirtTile=terrainTexture("dirt",.25*terrainExtent*2/4.4);
  const mask=new Uint8Array(dirtMaskSize*dirtMaskSize*4);
  for(let i=0;i<dirtMask.length;i++){mask[i*4]=mask[i*4+1]=mask[i*4+2]=255;mask[i*4+3]=dirtMask[i];}
  const dirtTexture=BABYLON.RawTexture.CreateRGBATexture(mask,dirtMaskSize,dirtMaskSize,scene,true,false,BABYLON.Texture.BILINEAR_SAMPLINGMODE);
  dirtTexture.hasAlpha=true;
  dirtTexture.wrapU=dirtTexture.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  dirt.diffuseTexture=dirtTile;
  dirt.opacityTexture=dirtTexture;
  dirt.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND;
  clearing.material=dirt;
  clearing.alphaIndex=0;
  let shadow, referenceShadow, scatter = [],collectibles=[],records=new Map(),lastItemRevision=-1,flushScatter=()=>{};
  function buildOutdoorDetails(assets, propContacts, referenceFootprint) {
    const outdoor = createOutdoorScatter(scene, assets, layout.placements, surfaceAt,[...layout.deadwood,...layout.trees],layout.solidHulls,wind);
    scatter = outdoor.meshes;
    for(const mesh of scatter)if(mesh.metadata?.solidOccluder)cutaway.attach(mesh);
    collectibles=outdoor.collectibles;flushScatter=outdoor.flushUpdates;
    const grass=createGrassPatches(scene,ground.position.y,contacts,{...layout.grass,tufts:[...layout.grass.tufts,...outdoor.mossTufts]},wind);
    grassPatches=grass.mesh;grassReaction=grass.react;
    cutaway.attach(grassPatches,false);
    tuftColor=grassPatches.material.diffuseColor.clone();
    grassPatches.setEnabled(ground.isEnabled());
    records=new Map(collectibles.map((record,order)=>{record.spatialOrder=order;return [record.id,record];}));lastItemRevision=-1;
    // One shadow receiver above both ground layers; no dirt overlay can cover the shadows.
    const receivers=new Map(layout.solidHulls.map(h=>[h.id,h]));
    shadow = createContactShadows(scene,(x,z,c)=>c[6]&&c[6]!==groundSupport?climbContact(receivers.get(c[6]),x,z,.15):surfaceAt(x,z), [...contacts, ...propContacts, ...outdoor.contacts]);
    if (referenceFootprint) {
      referenceShadow = createContactShadows(scene, 0, [[0,0,...referenceFootprint]], shadow.material);
      referenceShadow.name = "character contact shadow";
      referenceShadow.unfreezeWorldMatrix();movePlayerShadow(referenceShadow,referenceSpot);
      referenceShadow.setEnabled(false);
    }
    for (const mesh of [shadow, ...scatter]) mesh.setEnabled(ground.isEnabled());
  }
  function setEnvironment(active, groundColor, skyColor, dirtColor = "#D4BA8E", characterStudy = false) {
    clearing.setEnabled(active);
    dirt.diffuseColor = terrainTint(dirtColor, "#D4BA8E");
    ground.setEnabled(active);
    if(!active)windTrails.clear();
    grassPatches?.setEnabled(active);
    bushPatches.setEnabled(active);
    shadow?.setEnabled(active);
    if (!active) referenceShadow?.setEnabled(false);
    for (const mesh of scatter) mesh.setEnabled(active&&(mesh.metadata?.staticEnvironment||mesh.thinInstanceCount>0));
    setLighting(active, characterStudy);
    grass.diffuseColor = terrainTint(groundColor, "#AAED71");
    if(grassPatches)grassPatches.material.diffuseColor = tuftColor.multiply(grass.diffuseColor);
    const sky = BABYLON.Color3.FromHexString(skyColor);
    scene.clearColor = active ? new BABYLON.Color4(sky.r, sky.g, sky.b, 1) : studioColor.clone();
    camera.upperBetaLimit = active ? Math.PI / 2 - 0.025 : null;
    if (active) camera.beta = Math.min(camera.beta, camera.upperBetaLimit);
  }
  const settling=createItemSettling(scene,()=>flushScatter());
  function hideCollectible(item){itemSpatial.remove(item.id);settling.stop(item.id);if(!item.take())return false;shadow?.hideContact(item.contact);return true;}
  function showCollectible(item,placement,changedCook){
    settling.stop(item.id);
    const placed=item.active?item.relocate(placement,changedCook):item.restore(placement,ground.isEnabled());
    if(placed)shadow?.moveContact(item.contact,placement.contact);
    return placed;
  }
  function syncWorld(world){
    if(lastItemRevision===world.itemRevision)return;
    const initial=lastItemRevision<0;lastItemRevision=world.itemRevision;
    // Keep the pre-confirmed endpoint for incoming props. A late-joining
    // client starts at the already-confirmed pile, not the old world scatter.
    for(const p of Object.values(world.players))for(const l of p.transfer?.landings??[]){
      const r=records.get(l.id);if(r)r.pendingLanding=l;
    }
    const joining=new Set();
    if(!initial)for(const state of Object.values(world.items)){
      const r=records.get(state.id),pile=state.location.type==="ground"?state.location.containerId:null;
      if(r&&pile?.startsWith("pile:")&&(!r.active||r.pileId!==pile))joining.add(pile);
    }
    for(const state of Object.values(world.items)){
      const record=records.get(state.id);if(!record)continue;
      const onGround=state.location.type==="ground",changedCook=!!record.cooked!==!!state.cooked;
      const pile=onGround?state.location.containerId??null:null,animate=onGround&&joining.has(pile);
      const l=record.pendingLanding;
      record.cooked=!!state.cooked;record.pileId=pile;
      if(!onGround){if(record.active)hideCollectible(record);if(state.location.type!=="transfer")record.pendingLanding=null;continue;}
      const changed=changedCook||!record.active||record.x!==state.x||record.z!==state.z||record.rotation[1]!==state.rotation[1]||record.burial!==state.burial||record.supportId!==state.supportId||Math.abs(record.surfaceY-state.surfaceY)>1e-5;
      let from=null;
      if(animate)from=record.active?(record.displayMatrix??record.matrix).clone():l?record.prepareDrop(l.x,l.z,l.yaw,l.burial,l).matrix:null;
      if(changed){
        showCollectible(record,record.prepareDrop(state.x,state.z,state.rotation[1],state.burial,state),changedCook);
        record.rotation=[...state.rotation];
      }
      if(record.active&&(changed||initial))itemSpatial.set(record.id,record,around(record.x,record.z),record.spatialOrder);
      if(animate&&record.active)settling.start(record,from??record.matrix);
      record.pendingLanding=null;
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
  return { engine, scene, camera, wind, fireReceivers:[ground,clearing], colliders:layout.solidHulls, projection,surfaceAt,groundAt,outlines,pickCollectible,onTap:fn=>tapHandlers.push(fn),setEnvironment, buildOutdoorDetails, referenceSpot,
    getCollectibles:()=>collectibles,nearbyCollectibles:(x,z,r)=>itemSpatial.query(around(x,z,r)),getRecord:id=>records.get(id),syncWorld,
    reactVegetation(dt,actors,tick){
      wind.update(dt,tick);
      cutaway.focus(actors[0]??null,dt);
      const active=ground.isEnabled();
      if(active){grassReaction?.(dt,actors);bushes.react(dt,actors);}
      windTrails.update(dt,actors[0],active);
    },
    createPlayerShadow(){
      const mesh=createContactShadows(scene,0,[[0,0,.44,.32,.34]],shadow.material);
      mesh.unfreezeWorldMatrix();mesh.name="remote character shadow";return mesh;
    },
    setReferenceVisible: visible => referenceShadow?.setEnabled(visible),
    cameraSupportHeight:point=>visualSupport(point)?.y??surfaceAt(point.x,point.z).y,movePlayerShadow,moveReferenceShadow:point=>movePlayerShadow(referenceShadow,point) };
}
