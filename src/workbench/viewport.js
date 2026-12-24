import { generateLayout, groundY, clearingSize, clearingLift, clearingCoverage, surfaceAt, spawn } from "../game/layout.js";
import { createOutlines } from "./outline.js";
import { createGrassPatches, createGrassGroundTexture } from "../environment/grass.js";
import { createBushPatches } from "../environment/bushes.js";
import { createContactShadows } from "../environment/contact-shadows.js";
import { createOutdoorScatter } from "../environment/scatter.js";

export function createViewport(canvas,layout=generateLayout()) {
  const engine = new BABYLON.Engine(canvas, true);
  const scene = new BABYLON.Scene(engine);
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
  const ground = BABYLON.MeshBuilder.CreateGround("study ground", {width: 200, height: 200}, scene);
  ground.position.y = groundY;
  ground.isPickable = false;
  const grass = new BABYLON.StandardMaterial("study grass", scene);
  grass.specularColor = BABYLON.Color3.Black();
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
    const held=ok&&performance.now()-tap.started>=340;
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
    const t=(ground.position.y-ray.origin.y)/ray.direction.y;
    if(t<0)return null;
    return ray.origin.add(ray.direction.scale(t));
  }
  function pickCollectible(x,y){
    const r=canvas.getBoundingClientRect();
    const occluder=m=>!!m.metadata?.rockOccluder&&m.isEnabled();
    const pick=scene.pick(x-r.left,y-r.top,m=>m.isEnabled()&&(!!m.metadata?.collectibleAt||occluder(m)));
    if(pick?.hit&&occluder(pick.pickedMesh))return null;
    const exact=pick?.hit?pick.pickedMesh.metadata.collectibleAt(pick.thinInstanceIndex):null;
    if(exact?.active)return exact;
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
        if(!blocked?.hit){best=d;found=item;}
      }
    }
    return found;
  }
  let grassPatches,tuftColor;
  const bushPatches=createBushPatches(scene,ground.position.y,contacts,layout.bushes);
  // One painted clearing overlay, with a soft irregular alpha boundary.
  const clearing = BABYLON.MeshBuilder.CreateGround("bare earth clearing", {width: clearingSize, height: clearingSize}, scene);
  clearing.position.y = ground.position.y + clearingLift;
  const referenceSpot = new BABYLON.Vector3(spawn.x, clearing.position.y, spawn.z);
  clearing.isPickable = false;
  const dirt = new BABYLON.StandardMaterial("study dirt", scene);
  dirt.specularColor = BABYLON.Color3.Black();
  const dirtSize = 256;
  const dirtTile = terrainTexture("dirt", 0.25 * clearingSize / 4.4);
  const mask = new Uint8Array(dirtSize*dirtSize*4);
  for(let y=0;y<dirtSize;y++) for(let x=0;x<dirtSize;x++) {
    const nx=(x+0.5-dirtSize/2)/(dirtSize/2), ny=(y+0.5-dirtSize/2)/(dirtSize/2);
    const i=(y*dirtSize+x)*4;
    mask.set([255,255,255,Math.round(255*clearingCoverage(nx,ny))],i);
  }
  const dirtMask = BABYLON.RawTexture.CreateRGBATexture(mask,dirtSize,dirtSize,scene,true,false,BABYLON.Texture.BILINEAR_SAMPLINGMODE);
  dirtMask.hasAlpha=true;
  dirtMask.wrapU=dirtMask.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  dirt.diffuseTexture=dirtTile;
  dirt.opacityTexture=dirtMask;
  dirt.transparencyMode=BABYLON.Material.MATERIAL_ALPHABLEND;
  clearing.material=dirt;
  clearing.alphaIndex=0;
  let shadow, referenceShadow, scatter = [],collectibles=[],records=new Map(),lastItemRevision=-1;
  function buildOutdoorDetails(assets, propContacts, referenceFootprint) {
    const outdoor = createOutdoorScatter(scene, assets, layout.placements, surfaceAt);
    scatter = outdoor.meshes;collectibles=outdoor.collectibles;
    grassPatches = createGrassPatches(scene,ground.position.y,contacts,{...layout.grass,tufts:[...layout.grass.tufts,...outdoor.mossTufts]});
    tuftColor=grassPatches.material.diffuseColor.clone();
    grassPatches.setEnabled(ground.isEnabled());
    records=new Map(collectibles.map(record=>[record.id,record]));lastItemRevision=-1;
    // One shadow receiver above both ground layers; no dirt overlay can cover the shadows.
    shadow = createContactShadows(scene, ground.position.y + clearingLift, [...contacts, ...propContacts, ...outdoor.contacts]);
    if (referenceFootprint) {
      referenceShadow = createContactShadows(scene, ground.position.y + clearingLift, [[referenceSpot.x,referenceSpot.z,...referenceFootprint]], shadow.material);
      referenceShadow.name = "character contact shadow";
      referenceShadow.unfreezeWorldMatrix();
      referenceShadow.setEnabled(false);
    }
    for (const mesh of [shadow, ...scatter]) mesh.setEnabled(ground.isEnabled());
  }
  function setEnvironment(active, groundColor, skyColor, dirtColor = "#D4BA8E", characterStudy = false) {
    clearing.setEnabled(active);
    dirt.diffuseColor = terrainTint(dirtColor, "#D4BA8E");
    ground.setEnabled(active);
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
  const settling=new Map(),B=BABYLON;
  function hideCollectible(item){settling.delete(item.id);if(!item.take())return false;shadow?.hideContact(item.contact);return true;}
  function showCollectible(item,placement){if(!item.restore(placement,ground.isEnabled()))return false;shadow?.moveContact(item.contact,placement.contact);return true;}
  function beginSettle(record,from){
    const start=new B.Vector3(),end=new B.Vector3(),s0=new B.Vector3(),s1=new B.Vector3(),q0=new B.Quaternion(),q1=new B.Quaternion();
    from.decompose(s0,q0,start);record.matrix.decompose(s1,q1,end);
    settling.set(record.id,{record,start,end,s0,s1,q0,q1,time:0,
      duration:.49+Math.min(.13,B.Vector3.Distance(start,end)*.21),
      position:new B.Vector3(),scale:new B.Vector3(),rotation:new B.Quaternion(),wiggle:new B.Quaternion(),turned:new B.Quaternion(),matrix:new B.Matrix()});
  }
  // A short presentation-only impulse. Existing thin instances share their
  // original batches; no rigid bodies, clones, or idle animation scans.
  scene.onBeforeRenderObservable.add(()=>{
    if(!settling.size)return;
    const dt=Math.min(.06,engine.getDeltaTime()/1000),dirty=new Set();
    for(const [id,s] of settling){
      const r=s.record;
      if(!r.active){settling.delete(id);continue;}
      s.time+=dt;const t=Math.min(1,s.time/s.duration),ease=t*t*(3-2*t);
      if(t>=1){const mesh=r.present(r.matrix,false);if(mesh)dirty.add(mesh);settling.delete(id);continue;}
      B.Vector3.LerpToRef(s.start,s.end,ease,s.position);
      B.Vector3.LerpToRef(s.s0,s.s1,ease,s.scale);
      const first=Math.sin(Math.PI*Math.min(1,t/.77)),bounce=t>.77?Math.sin(Math.PI*(t-.77)/.23):0;
      s.position.y+=first*first*(r.kind==="stick"?.077:.105)+bounce*bounce*.022;
      const pop=1+.065*first*(1-t);
      s.scale.scaleInPlace(pop);
      B.Quaternion.SlerpToRef(s.q0,s.q1,ease,s.rotation);
      const wobble=Math.sin(t*Math.PI*5)*(1-t)*(1-t);
      B.Quaternion.RotationYawPitchRollToRef(wobble*.21,wobble*.08,-wobble*.10,s.wiggle);
      s.rotation.multiplyToRef(s.wiggle,s.turned);
      B.Matrix.ComposeToRef(s.scale,s.turned,s.position,s.matrix);
      const mesh=r.present(s.matrix);if(mesh)dirty.add(mesh);
    }
    for(const mesh of dirty)mesh.thinInstanceBufferUpdated("matrix");
  });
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
      const changed=changedCook||!record.active||record.x!==state.x||record.z!==state.z||record.rotation[1]!==state.rotation[1]||record.burial!==state.burial;
      let from=null;
      if(animate)from=record.active?(record.displayMatrix??record.matrix).clone():l?record.prepareDrop(l.x,l.z,l.yaw,l.burial).matrix:null;
      if(changed){
        if(record.active)hideCollectible(record);
        showCollectible(record,record.prepareDrop(state.x,state.z,state.rotation[1],state.burial));
        record.rotation=[...state.rotation];
      }
      if(animate&&record.active)beginSettle(record,from??record.matrix);
      record.pendingLanding=null;
    }
  }
  setEnvironment(false, "#AAED71", "#7FD4E9");
  return { engine, scene, camera, projection,surfaceAt,groundAt,outlines,pickCollectible,onTap:fn=>tapHandlers.push(fn),setEnvironment, buildOutdoorDetails, referenceSpot,
    getCollectibles:()=>collectibles,getRecord:id=>records.get(id),syncWorld,
    createPlayerShadow(){
      const mesh=createContactShadows(scene,ground.position.y+clearingLift,[[0,0,.44,.32,.34]],shadow.material);
      mesh.unfreezeWorldMatrix();mesh.name="remote character shadow";return mesh;
    },
    setReferenceVisible: visible => referenceShadow?.setEnabled(visible),
    moveReferenceShadow: point => {
      if(referenceShadow){
        referenceShadow.position.x=point.x-referenceSpot.x;
        referenceShadow.position.z=point.z-referenceSpot.z;
      }
    } };
}
