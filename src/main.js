import {createWildlifeView} from "./animals/wildlife-view.js";
import {createForkedStick,createDiscoveryAssets} from "./objects/dowsing.js";
import {createFeatherAssets} from "./objects/feathers.js";
import {createFishingAssets,createBobber} from "./objects/fishing.js";
import { createPerformanceCapture } from "./workbench/performance.js";
import { createRoomUI } from "./network/room-ui.js";
import { createRemotePlayers } from "./network/remote-players.js";
import { createSession, createWorld, tickSeconds,layoutForWorld } from "./game/world.js";
import { createLocalClient } from "./game/local-client.js";
import { generateLayout } from "./game/layout.js";
import {seedFromUrl} from "./game/world-definition.js";
import { createViewport } from "./workbench/viewport.js";
import { bindControls } from "./workbench/controls.js";
import { createCharacter } from "./character/model.js";
import { createCraftingAssets } from "./objects/crafting.js";
import { createBranch } from "./objects/branch.js";
import { createStick } from "./objects/stick.js";
import { createStone } from "./objects/stone.js";
import { createMushroom } from "./objects/mushroom.js";
import { createBerry } from "./objects/forage.js";
import { createPot } from "./objects/pot.js";
import { allCampfires } from "./game/campfire-state.js";
import { createCampfire } from "./compositions/campfire.js";
import { createWater } from "./effects/water.js";
import { createParticleFactory } from "./effects/particles.js";
import { createTorchEffects } from "./effects/torch.js";
import { createFire,firePrepareDistance } from "./effects/fire.js";
import { createFoodEffects } from "./effects/food.js";
import { createSurfaceEffects } from "./effects/surface.js";
import { createLeafEffects } from "./effects/leaves.js";
import { createHeat } from "./effects/heat.js";

const canvas = document.getElementById("viewport");
// Safari's callout/selection and page-pinch handlers are separate from game
// pointer events. Leave normal clicks, native controls and camera pinch intact.
const editable=target=>target instanceof Element&&!!target.closest('input[type="text"],textarea,[contenteditable="true"]');
for(const type of ["contextmenu","selectstart","dragstart","dblclick"])
  document.addEventListener(type,event=>{if(!editable(event.target))event.preventDefault();});
for(const type of ["gesturestart","gesturechange","gestureend"])
  document.addEventListener(type,event=>{if(!editable(event.target))event.preventDefault();},{passive:false});

try {
  const roomUI=createRoomUI(),online=await roomUI.connect();
  const started=performance.now(),layout=online?layoutForWorld(online.world()):generateLayout(seedFromUrl(location.href)),layoutMs=performance.now()-started;
  const client=online??createLocalClient(createSession(createWorld(layout.seed,layout)));
  const viewport = createViewport(canvas,layout,client.motion().position,client.world().tick);
  const { engine, scene } = viewport;
  const stick = createStick(scene),branch=createBranch(scene);
  const stone = createStone(scene);
  const mushroom = createMushroom(scene);
  const pot = createPot(scene);
  const berry=createBerry(scene),crafting=createCraftingAssets(scene),fishing=createFishingAssets(scene),bobber=createBobber(scene),assets={stick,branch,stone,mushroom,pot,berry,forkedStick:createForkedStick(scene),...createDiscoveryAssets(scene),...crafting,...fishing,...createFeatherAssets(scene)};
  viewport.lighting.registerDayBounce(assets.leafCache.material,[.038,.025,.010]);
  const character = createCharacter(scene);viewport.lighting.registerCharacter(character);
  const ghostMaterial=new BABYLON.StandardMaterial("missing stone preview",scene);
  ghostMaterial.disableLighting=true;ghostMaterial.emissiveColor.set(.88,.96,.92);ghostMaterial.alpha=.65;
  ghostMaterial.opacityFresnelParameters=new BABYLON.FresnelParameters({leftColor:new BABYLON.Color3(.85,.85,.85),rightColor:new BABYLON.Color3(.18,.18,.18),bias:.08,power:1.4});
  ghostMaterial.disableDepthWrite=true;ghostMaterial.backFaceCulling=true;
  const camps=allCampfires(client.world()).map(state=>createCampfire(scene,stick.gatheredMesh,stone,stick.material,pot,state,id=>viewport.getRecord(id),{mushroom,...fishing},()=>client.world().tick,ghostMaterial));
  const campfire=camps[0],byCamp=new Map(camps.map(c=>[c.id,c]));
  for(const c of camps.slice(1))c.root.setEnabled(false);
  // Transfer presenters resolve the committed ID, not the currently nearby pit.
  const campTransfers={nextDrop:(item,transfer)=>byCamp.get(transfer.pitId)?.nextDrop(item,transfer)};
  viewport.buildOutdoorDetails(assets, camps.flatMap(c=>c.groundContacts), [.44,.32,.34]);
  const water = createWater(scene);
  const particles = createParticleFactory(scene, campfire.root.position.y,viewport.lighting);
  const leaves=createLeafEffects(scene,particles,layout,viewport.wind,viewport.lighting);
  const fire = createFire(scene, campfire, particles,viewport.wind,viewport.lighting,viewport.surfaceAt),extraEffects=new Map();
  function updateCamps(dt,gameVisible,actors){
    // Keep the original study view intact, but cull the home fire by the
    // same distance rule as remote camps during actual play.
    if(gameVisible){
      const p=character.root.position,target=viewport.camera.target;
      const visible=Math.hypot(p.x,p.z)<25||Math.hypot(target.x,target.z)<20;
      if(campfire.root.isEnabled()!==visible){campfire.root.setEnabled(visible);campfire.update(0);}
    }
    for(const c of camps.slice(1)){
      const p=character.root.position,q=c.root.position,target=viewport.camera.target;
      const visible=gameVisible&&(Math.hypot(p.x-q.x,p.z-q.z)<25||Math.hypot(target.x-q.x,target.z-q.z)<20);
      if(c.root.isEnabled()!==visible){c.root.setEnabled(visible);c.update(0);}
      if(visible)c.update(dt,foodEffects);
      let effect=extraEffects.get(c.id);
      if(!effect&&visible&&(c.lit||c.ember>0||Math.hypot(p.x-q.x,p.z-q.z)<firePrepareDistance)){effect=createFire(scene,c,particles,viewport.wind,viewport.lighting,viewport.surfaceAt);extraEffects.set(c.id,effect);}
      if(effect){effect.configureCookingFire(c.potVisible);effect.setFireActive(visible&&c.lit,c.lit);effect.update(dt,actors);}
    }
  }
  const heat = createHeat(scene, particles.fireParticles, water.mesh,particles.registerAmbient);
  const surfaceEffects=createSurfaceEffects(scene,particles,viewport.surfaceAt,viewport.waterEntryRipple),foodEffects=createFoodEffects(scene,particles);
  viewport.setWaterSplash?.(surfaceEffects.waterImpact);
  const wildlife=createWildlifeView(viewport,surfaceEffects,leaves);
  viewport.syncWorld(client.world());
  const remotes=online?createRemotePlayers(viewport,client,{...assets,bobber},campTransfers,surfaceEffects,foodEffects):null;
  const torches=createTorchEffects(scene,viewport,particles,client.world,character);
  const controls = bindControls(viewport, { ...assets,bobber, campfire, camps, fire, water, heat, character, surfaceEffects,foodEffects,client,wildlife });

  const perf=createPerformanceCapture(scene,{seed:layout.seed,layoutMs,setupMs:performance.now()-started-layoutMs,solids:layout.solidHulls.length,items:layout.items.length,terrain:viewport.terrain,scenery:viewport.sceneryMetrics,lighting:viewport.lighting,quality:viewport.quality});
  let accumulator=0;const vegetationActors=[];
  engine.runRenderLoop(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    const now=performance.now();let syncMs=0;
    accumulator=Math.min(.05,accumulator+dt);
    let steps=online?online.frame(now):Math.floor((accumulator+1e-8)/tickSeconds);
    while(steps-->0){
      controls.updateMovement(tickSeconds);
      client.tick();
      const syncStart=perf?performance.now():0;
      viewport.syncWorld(client.world());
      if(perf)syncMs+=performance.now()-syncStart;
      campfire.update(tickSeconds,foodEffects);
      if(!online)accumulator-=tickSeconds;
    }
    const simEnd=perf?performance.now():0;
    controls.presentMovement();
    viewport.syncSpace(character.root.position,controls.gameVisible());
    remotes?.update(dt,now,controls.gameVisible());controls.presentRopes();roomUI.update(remotes?.count()??0);
    const presentEnd=perf?performance.now():0;
    vegetationActors.length=0;
    if(controls.gameVisible()){vegetationActors.push(character.root.position);remotes?.appendPositions(vegetationActors);}
    wildlife.update(dt,client.world(),vegetationActors,controls.gameVisible()&&viewport.lighting.isOutdoor(),!!online,accumulator/tickSeconds);controls.updateWildlifeStudy(dt);
    viewport.reactVegetation(dt,vegetationActors,client.world().tick,client.motion().traversal,wildlife.contacts);if(viewport.lighting.isOutdoor())leaves.update(dt,vegetationActors);surfaceEffects.update(dt,vegetationActors);
    controls.updateTime(dt);particles.updateAmbient();
    updateCamps(dt,controls.gameVisible(),vegetationActors);controls.updateFireState(dt);
    fire.update(dt,vegetationActors);torches.update(dt,controls.gameVisible());
    controls.updateWater(dt);
    controls.updateHeat(dt);
    const environmentEnd=perf?performance.now():0;
    scene.render();
    if(perf)perf.frame(now,simEnd-now,presentEnd-simEnd,environmentEnd-presentEnd,performance.now()-environmentEnd,syncMs);
  });
  window.addEventListener("resize", () => engine.resize());
} catch (error) {
  console.error(error);
  document.getElementById("startup-error").hidden=false;
}
