import { createRoomUI } from "./network/room-ui.js";
import { createRemotePlayers } from "./network/remote-players.js";
import { createSession, createWorld, tickSeconds } from "./game/world.js";
import { createLocalClient } from "./game/local-client.js";
import { generateLayout } from "./game/layout.js";
import { createViewport } from "./workbench/viewport.js";
import { bindControls } from "./workbench/controls.js";
import { createCharacter } from "./character/model.js";
import { createStick } from "./objects/stick.js";
import { createStone } from "./objects/stone.js";
import { createMushroom } from "./objects/mushroom.js";
import { createPot } from "./objects/pot.js";
import { createCampfire } from "./compositions/campfire.js";
import { createWater } from "./effects/water.js";
import { createParticleFactory } from "./effects/particles.js";
import { createFire } from "./effects/fire.js";
import { createFoodEffects } from "./effects/food.js";
import { createSurfaceEffects } from "./effects/surface.js";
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
  const layout=generateLayout(online?.world().seed??0);
  const client=online??createLocalClient(createSession(createWorld(layout.seed,layout)));
  const viewport = createViewport(canvas,layout);
  const { engine, scene } = viewport;
  const stick = createStick(scene);
  const stone = createStone(scene);
  const mushroom = createMushroom(scene);
  const pot = createPot(scene);
  const character = createCharacter(scene);
  const campfire = createCampfire(scene, stick.mesh, stone, stick.material, pot,client.world().campfire,id=>viewport.getRecord(id),mushroom,()=>client.world().tick);
  viewport.buildOutdoorDetails({stick, stone, mushroom, pot}, campfire.groundContacts, [.44,.32,.34]);
  const water = createWater(scene);
  const particles = createParticleFactory(scene, campfire.root.position.y);
  const fire = createFire(scene, campfire, particles,viewport.wind,viewport.fireReceivers);
  const heat = createHeat(scene, particles.fireParticles, water.mesh);
  const surfaceEffects=createSurfaceEffects(scene,particles,viewport.surfaceAt),foodEffects=createFoodEffects(scene,particles);
  viewport.syncWorld(client.world());
  const remotes=online?createRemotePlayers(viewport,client,{stick,stone,mushroom,pot},campfire,surfaceEffects,foodEffects):null;
  const controls = bindControls(viewport, { stick, stone, mushroom, pot, campfire, fire, water, heat, character, surfaceEffects,foodEffects,client });

  let accumulator=0;const vegetationActors=[];
  engine.runRenderLoop(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.05);
    const now=performance.now();
    accumulator=Math.min(.05,accumulator+dt);
    let steps=online?online.frame(now):Math.floor((accumulator+1e-8)/tickSeconds);
    while(steps-->0){
      controls.updateMovement(tickSeconds);
      client.tick();
      viewport.syncWorld(client.world());
      campfire.update(tickSeconds,foodEffects);
      if(!online)accumulator-=tickSeconds;
    }
    controls.presentMovement();
    remotes?.update(dt,now,controls.gameVisible());roomUI.update(remotes?.count()??0);
    vegetationActors.length=0;
    if(controls.gameVisible()){vegetationActors.push(character.root.position);remotes?.appendPositions(vegetationActors);}
    viewport.reactVegetation(dt,vegetationActors,client.world().tick);
    controls.updateFireState();
    fire.update(dt);
    controls.updateWater(dt);
    controls.updateHeat(dt);
    scene.render();
  });
  window.addEventListener("resize", () => engine.resize());
} catch (error) {
  console.error(error);
  document.getElementById("startup-error").hidden=false;
}
