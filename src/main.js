import { createPerformanceCapture } from "./workbench/performance.js";
import { createRoomUI } from "./network/room-ui.js";
import { createRemotePlayers } from "./network/remote-players.js";
import { createSession, createWorld, tickSeconds,layoutForWorld } from "./game/world.js";
import { createLocalClient } from "./game/local-client.js";
import { generateLayout } from "./game/layout.js";
import { createViewport } from "./workbench/viewport.js";
import { bindControls } from "./workbench/controls.js";
import { createCharacter } from "./character/model.js";
import { createCraftingAssets } from "./objects/crafting.js";
import { createStick } from "./objects/stick.js";
import { createStone } from "./objects/stone.js";
import { createMushroom } from "./objects/mushroom.js";
import { createBerry } from "./objects/forage.js";
import { createPot } from "./objects/pot.js";
import { createCampfire } from "./compositions/campfire.js";
import { createWater } from "./effects/water.js";
import { createParticleFactory } from "./effects/particles.js";
import { createTorchEffects } from "./effects/torch.js";
import { createFire } from "./effects/fire.js";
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
  const started=performance.now(),layout=online?layoutForWorld(online.world()):generateLayout(0),layoutMs=performance.now()-started;
  const client=online??createLocalClient(createSession(createWorld(layout.seed,layout)));
  const viewport = createViewport(canvas,layout,client.motion().position,client.world().tick);
  const { engine, scene } = viewport;
  const stick = createStick(scene);
  const stone = createStone(scene);
  const mushroom = createMushroom(scene);
  const pot = createPot(scene);
  const berry=createBerry(scene),crafting=createCraftingAssets(scene);
  const character = createCharacter(scene);viewport.lighting.registerCharacter(character);
  const campfire = createCampfire(scene, stick.gatheredMesh, stone, stick.material, pot,client.world().campfire,id=>viewport.getRecord(id),mushroom,()=>client.world().tick);
  viewport.buildOutdoorDetails({stick, stone, mushroom, pot,berry,...crafting}, campfire.groundContacts, [.44,.32,.34]);
  const water = createWater(scene);
  const particles = createParticleFactory(scene, campfire.root.position.y,viewport.lighting);
  const leaves=createLeafEffects(scene,particles,layout,viewport.wind,viewport.lighting);
  const fire = createFire(scene, campfire, particles,viewport.wind,viewport.lighting);
  const heat = createHeat(scene, particles.fireParticles, water.mesh,particles.registerAmbient);
  const surfaceEffects=createSurfaceEffects(scene,particles,viewport.surfaceAt,viewport.waterEntryRipple),foodEffects=createFoodEffects(scene,particles);
  viewport.setWaterSplash?.(surfaceEffects.waterImpact);
  viewport.syncWorld(client.world());
  const remotes=online?createRemotePlayers(viewport,client,{stick,stone,mushroom,pot,berry,...crafting},campfire,surfaceEffects,foodEffects):null;
  const torches=createTorchEffects(scene,viewport,particles,client.world,character);
  const controls = bindControls(viewport, { stick, stone, mushroom, pot, berry, ...crafting, campfire, fire, water, heat, character, surfaceEffects,foodEffects,client });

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
    remotes?.update(dt,now,controls.gameVisible());roomUI.update(remotes?.count()??0);
    const presentEnd=perf?performance.now():0;
    vegetationActors.length=0;
    if(controls.gameVisible()){vegetationActors.push(character.root.position);remotes?.appendPositions(vegetationActors);}
    viewport.reactVegetation(dt,vegetationActors,client.world().tick);leaves.update(dt,vegetationActors);surfaceEffects.update(dt,vegetationActors);
    controls.updateTime(dt);particles.updateAmbient();
    controls.updateFireState();
    fire.update(dt);torches.update(dt,controls.gameVisible());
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
