import { craftedMeshKinds,featherKinds,fishKinds,fishScale,fishSizeScale } from "../game/catalog.js";
import { formatHour } from "../game/day-clock.js";
import { defaultGloss, setGloss } from "../materials.js";
import { characterHeight } from "../character/rig.js";
import { bindPoseWorkbench } from "./pose.js";
import { bindMovement } from "./movement.js";
import { bindFirepit } from "./firepit.js";

export function bindControls(viewport, models) {
  const { engine, camera } = viewport;
  const { stick, branch, stone, mushroom, pot, berry, campfire, camps, fire, water, heat, character, surfaceEffects, foodEffects,client,wildlife } = models;
  const cooking = campfire.cooking;
  const tray = document.getElementById("model-controls");
  const trayToggle = document.getElementById("controls-toggle");
  trayToggle.addEventListener("click", () => {
    tray.hidden = !tray.hidden;
    trayToggle.setAttribute("aria-expanded", String(!tray.hidden));
    trayToggle.setAttribute("aria-label", tray.hidden ? "Show controls" : "Hide controls");
    engine.resize();
  });
  const qualitySelect=document.getElementById("graphics-quality");
  qualitySelect.value=viewport.quality.name();
  qualitySelect.addEventListener("change",()=>viewport.quality.set(qualitySelect.value));
  const poseWorkbench = bindPoseWorkbench(viewport,character);
  const firepit=bindFirepit(viewport,camps,character);
  const movement=bindMovement(viewport,character,poseWorkbench,{stick,branch,stone,mushroom,pot,berry,forkedStick:models.forkedStick,...Object.fromEntries(craftedMeshKinds.map(kind=>[kind,models[kind]])),bobber:models.bobber},firepit,surfaceEffects,client,foodEffects);
  const pose=document.getElementById("character-pose");
  document.getElementById("pose-reset").addEventListener("click",()=>movement.reset());
  const outfitToggle = document.getElementById("character-outfit");
  let outfitOn = true;
  outfitToggle.addEventListener("click",()=>{
    outfitOn = !outfitOn;
    character.setOutfit(outfitOn);
    outfitToggle.textContent = outfitOn ? "Outfit: On" : "Outfit: Off";
    outfitToggle.setAttribute("aria-pressed",String(outfitOn));
  });
  const palette = document.getElementById("palette");
  const finish = document.getElementById("finish");
  palette.addEventListener("change", () => stick.applyPalette(palette.value));
  stick.applyPalette(palette.value);

  function applyFinish(target, value) {
    const gloss = Number(value) / 100;
    setGloss(target,gloss);
    finish.setAttribute("aria-valuetext", gloss === 0 ? "Matte" : gloss === 1 ? "Glossy" : value + "% gloss");
  }
  const waterControl = document.getElementById("water-control");
  const waterSlider = document.getElementById("water-level");
  const waterLabel = document.getElementById("water-label");

  let waterTarget = 0;
  waterSlider.addEventListener("input", () => {
    waterTarget = Number(waterSlider.value) / 4;
    waterLabel.textContent = ["Empty", "¼ full", "½ full", "¾ full", "Full"][Number(waterSlider.value)];
  });
  const heatControl = document.getElementById("heat-control");
  const heatSlider = document.getElementById("heat-level");
  const heatLabel = document.getElementById("heat-label");

  let heatTarget = 0;
  heatSlider.addEventListener("input", () => {
    heatTarget = Number(heatSlider.value);
    heatLabel.textContent = ["Cold", "Warm", "Simmering", "Boiling"][heatTarget];
  });
  const fireControl = document.getElementById("fire-control");
  const fireToggle = document.getElementById("fire-toggle");
  const potControl = document.getElementById("pot-control");
  const potToggle = document.getElementById("pot-toggle");
  let previewPotOn=false,lastPotVisible=false;
  let waterVisible = false, waterParent = pot.mesh;
  const liveCooking=()=>model.value==="character"&&environment.value==="outdoors";

  let lastFireState="";
  function updateFireState(dt=0){
    fire.setFireActive(campfire.root.isEnabled()&&campfire.lit,campfire.lit);
    const potVisible=campfire.root.isEnabled()&&campfire.potVisible;
    if(potVisible!==lastPotVisible){lastPotVisible=potVisible;fire.configureCookingFire(potVisible);updateCookingControls();}
    const selected=liveCooking()?firepit.campfire:campfire;
    const state=selected.id+":"+selected.complete+":"+(selected.lit?"on":selected.fuelCount+"/5");
    if(state!==lastFireState){
      lastFireState=state;
      fireToggle.textContent=selected.lit?"Fire: On":selected.fuelCount>=3?"Light fire":`Fire: ${selected.fuelCount}/3 sticks`;
      fireToggle.disabled=!selected.complete||selected.fuelCount<3;
      fireToggle.setAttribute("aria-pressed",String(selected.lit));
    }
    firepit.update(dt);
  }
  potToggle.addEventListener("click", () => {
    previewPotOn=!previewPotOn;campfire.setStudy(true,previewPotOn);
    potToggle.textContent=previewPotOn?"Pot: On":"Pot: Off";
    potToggle.setAttribute("aria-pressed",String(previewPotOn));
    updateFireState();
  });
  const shading = document.getElementById("shading");
  function applyShading() {
    stick.shade(shading.value);
    branch.shade(shading.value);models.forkedStick.shade(shading.value);
    stone.shade(shading.value);
    mushroom.shade(shading.value);
    for(const kind of ["rod",...fishKinds,...featherKinds])models[kind].shade(shading.value);
    cooking.shade(shading.value);
  }
  shading.addEventListener("change", applyShading);

  const model = document.getElementById("model");
  const environment = document.getElementById("environment");
  const groundColor = document.getElementById("ground-color");
  const skyColor = document.getElementById("sky-color");
  const dirtColor = document.getElementById("dirt-color");
  const timeControl=document.getElementById("time-control"),timeSlider=document.getElementById("world-time"),timeLabel=document.getElementById("world-time-label"),timeCycle=document.getElementById("time-cycle");
  const lighting=viewport.lighting;
  let timeRefresh=0,lastTimeText="";
  function refreshTime(force=false){
    if(!force&&(tray.hidden||timeControl.hidden))return;
    const hour=lighting.hour(),label=formatHour(hour)+" · "+lighting.frame.look;
    if(label!==lastTimeText||force){lastTimeText=label;timeLabel.textContent=label;if(!lighting.previewing()||force)timeSlider.value=Math.min(1439,Math.floor(hour*60+1e-7));}
    if(force){timeCycle.setAttribute("aria-pressed",String(lighting.previewing()));timeCycle.textContent=lighting.previewing()?"Resume cycle":"Pause cycle";}
  }
  timeSlider.addEventListener("input",()=>{lighting.setPreview(Number(timeSlider.value)/60);refreshTime(true);});
  timeCycle.addEventListener("click",()=>{lighting.setPreview(lighting.previewing()?null:lighting.hour());refreshTime(true);});
  function updateTime(dt){timeRefresh-=dt;if(timeRefresh<=0){timeRefresh=.25;refreshTime();}}
  function updateEnvironment(resetCamera=false) {
    const camp = model.value === "campfire", person = model.value === "character";
    const active = (camp || person) && environment.value === "outdoors";
    const reference = person && active;
    document.getElementById("environment-control").hidden = !(camp || person);
    document.getElementById("ground-control").hidden = !active;
    document.getElementById("sky-control").hidden = !active;timeControl.hidden=!active;
    document.getElementById("dirt-control").hidden = !active;
    viewport.setEnvironment(active, groundColor.value, skyColor.value, dirtColor.value, person);refreshTime(true);
    if(resetCamera){
      if(reference){character.root.position.copyFrom(viewport.referenceSpot);character.root.position.x=client.motion().position.x;character.root.position.z=client.motion().position.z;character.root.position.y=client.motion().position.y;}
      else character.root.position.set(0,-characterHeight/2,0);
      character.root.rotation.setAll(0);if(reference)character.root.rotation.y=client.motion().yaw;
      viewport.moveReferenceShadow(character.root.position);
    }
    movement.setTraversalPreview(false);
    movement.setActive(person&&pose.value==="walk",reference,resetCamera);
    campfire.root.setEnabled(camp || reference);
    campfire.setStudy(camp,previewPotOn);
    firepit.setActive(reference,camp);
    updateFireState();
    fireControl.hidden = !(camp || reference);
    potControl.hidden = !camp;
    updateCookingControls();
    viewport.setReferenceVisible(reference);
    // Wide desktop windows hold vertical framing rather than magnifying
    // the avatar as aspect ratio increases. Phones keep their familiar view.
    camera.fovMode=reference&&!viewport.desktop?BABYLON.Camera.FOVMODE_HORIZONTAL_FIXED:BABYLON.Camera.FOVMODE_VERTICAL_FIXED;
    camera.fov=reference&&viewport.desktop?.66:.8;
    if(person && resetCamera) {
      camera.radius=reference ? 4.0 : 3.2;
      camera.target.set(reference ? character.root.position.x+.50 : 0,reference ? .55+character.root.position.y-viewport.referenceSpot.y : 0,reference ? character.root.position.z : 0);
    } else if(!person && resetCamera) camera.target.setAll(0);
    movement.setTraversalPreview(person&&pose.value==="traversal");
    engine.resize();
  }
  environment.addEventListener("change", () => updateEnvironment(true));
  pose.addEventListener("change",()=>{
    // Inspect the real obstacle with the same rig. Returning to Walk
    // restores the authoritative actor and camera, not the preview transform.
    if(pose.value==="traversal")environment.value="outdoors";
    updateEnvironment(true);
  });
  groundColor.addEventListener("input", () => updateEnvironment());
  skyColor.addEventListener("input", () => updateEnvironment());
  dirtColor.addEventListener("input", () => updateEnvironment());
  const woodPalette = document.getElementById("wood-palette");
  const finishControl = document.getElementById("material-finish");
  const finishDefault=String(Math.round(defaultGloss*100));
  const finishValues = { stick: finishDefault, mushroom: finishDefault, pot: finishDefault };
  function applySelectedFinish() {
    const finishKey = model.value === "campfire" ? "stick" : model.value;
    const selectedMaterial = finishKey === "stick" ? stick.material :
      finishKey === "mushroom" ? mushroom.material : finishKey === "pot" ? pot.material : null;
    if (!selectedMaterial) return;
    finishValues[finishKey] = finish.value;
    applyFinish(selectedMaterial, finish.value);
    if (finishKey === "pot") applyFinish(cooking.cavityMaterial, finish.value);
  }
  function updateCookingControls() {
    waterVisible = model.value === "pot" || ((model.value === "campfire" || (model.value === "character" && environment.value === "outdoors")) && campfire.potVisible);
    waterParent = model.value === "pot" ? pot.mesh : cooking.mesh;
    waterControl.hidden = !waterVisible||liveCooking();
  }
  const frogColor=document.getElementById("frog-color"),frogPose=document.getElementById("frog-pose");
  const rabbitColor=document.getElementById("rabbit-color"),rabbitPose=document.getElementById("rabbit-pose");
  const birdColor=document.getElementById("bird-color"),birdPose=document.getElementById("bird-pose");
  const dragonflyColor=document.getElementById("dragonfly-color"),dragonflyPose=document.getElementById("dragonfly-pose");
  const animalControls={firefly:[document.getElementById("firefly-color"),document.getElementById("firefly-pose")],butterfly:[document.getElementById("butterfly-color"),document.getElementById("butterfly-pose")],dragonfly:[dragonflyColor,dragonflyPose],frog:[frogColor,frogPose],rabbit:[rabbitColor,rabbitPose],bird:[birdColor,birdPose]};
  const animalStudy=()=>Object.hasOwn(animalControls,model.value);
  function updateWildlifeStudy(dt=0){
    if(animalStudy()){const [color,pose]=animalControls[model.value];wildlife.study(true,color.value,pose.value,dt,model.value);}
  }
  function selectModel() {
    const showStick = model.value === "stick";
    const showMushroom = model.value === "mushroom";
    const showCampfire = model.value === "campfire";
    const showPot = model.value === "pot";
    const showCharacter = model.value === "character";
    character.root.setEnabled(showCharacter);
    poseWorkbench.setVisible(showCharacter);
    document.getElementById("character-pose-control").hidden = !showCharacter;
    document.getElementById("shading-control").hidden = showCharacter||animalStudy();
    for(const name of Object.keys(animalControls))document.getElementById(name+"-controls").hidden=model.value!==name;
    if(animalStudy())updateWildlifeStudy();else wildlife.study(false);
    document.getElementById("character-outfit-control").hidden = !showCharacter;
    stick.mesh.setEnabled(showStick);
    branch.mesh.setEnabled(model.value==="branch");models.forkedStick.mesh.setEnabled(model.value==="forkedStick");
    stone.mesh.setEnabled(model.value === "stone");
    mushroom.mesh.setEnabled(showMushroom);
    pot.mesh.setEnabled(showPot);
    for(const kind of ["thread","rope","rod","relic",...fishKinds,...featherKinds])models[kind].mesh.setEnabled(model.value===kind);
    if(fishKinds.includes(model.value)){const scale=2.3*fishScale[model.value]*fishSizeScale[document.getElementById("fish-size").value];models[model.value].mesh.scaling.setAll(scale);}
    document.getElementById("fish-size-control").hidden=!fishKinds.includes(model.value);
    woodPalette.hidden = !showStick && !showCampfire;
    finishControl.hidden = !showStick && !showMushroom && !showCampfire && !showPot;
    if (!finishControl.hidden) {
      finish.value = finishValues[showCampfire ? "stick" : model.value];
      applySelectedFinish();
    }
    camera.radius = showCampfire ? 5.4 : showStick ? 5 : model.value==="branch"?5: showPot ? 4.1 : model.value==="rope" ? 5.2 : model.value==="thread" ? 3.7 : 3.2;
    updateEnvironment(true);
    if(animalStudy()){camera.alpha=model.value==="rabbit"?-.68:-Math.PI/2+.40;camera.beta=model.value==="rabbit"?1.30:1.12;camera.radius=model.value==="rabbit"?3.6:4.2;camera.target.y=model.value==="rabbit"?.32:.11;}
    if(model.value==="firefly"){camera.alpha=-.70;camera.beta=1.02;camera.radius=3.5;camera.target.y=.18;}
    if(model.value==="butterfly"){camera.alpha=-Math.PI/2+.20;camera.beta=.65;camera.radius=6.7;camera.target.y=.28;}
    if(model.value==="dragonfly"){camera.alpha=-.70;camera.beta=.88;camera.radius=4.7;camera.target.y=.16;}
    if(model.value==="bird"){camera.alpha=-.65;camera.beta=1.35;camera.radius=2.8;camera.target.y=.35;}
    if(model.value==="forkedStick"){camera.alpha=-Math.PI/2;camera.beta=.30;camera.radius=3.0;}
    if(model.value==="thread"||model.value==="rope")camera.target.y=.32;
    if(featherKinds.includes(model.value)){camera.alpha=-Math.PI/2+.22;camera.beta=.48;camera.radius=4.2;}
    if(fishKinds.includes(model.value)||model.value==="rod"){
      camera.alpha=-Math.PI/2+.27;camera.beta=Math.PI/2-.18;
      camera.radius=model.value==="rod"?4.0:Math.max(2.6,16.5*fishScale[model.value]);
    }
  }
  fireToggle.addEventListener("click",()=>{if(model.value==="campfire")campfire.togglePreview();else client.command({type:"toggleFire",pitId:firepit.campfire.id});updateFireState();});
  finish.addEventListener("input", applySelectedFinish);
  document.getElementById("fish-size").addEventListener("change",selectModel);
  model.addEventListener("change", selectModel);
  selectModel();
  applyShading();

  let heatVisible = false;
  heatControl.hidden = true;
  let liquidCamp=null;
  function updateWater(dt) {
    const live=liveCooking();
    liquidCamp=live?camps.find(c=>c.root.isEnabled()&&c.potVisible):null;
    const ingredients=liquidCamp?.ingredients??0,servings=liquidCamp?.servings??0;
    water.update({dt,target:live?(servings?servings/4:ingredients/3):waterTarget,visible:live?!!liquidCamp:waterVisible,parent:liquidCamp?.cooking.mesh??waterParent,broth:live,ingredients:live?(servings?Math.min(3,servings):ingredients):0,stirring:live&&!!liquidCamp?.stirring});
  }

  function updateHeat(dt) {
    const visible = (liveCooking()?!!liquidCamp:waterVisible) && water.mesh.isEnabled();
    if (visible !== heatVisible||heatControl.hidden!==(!visible||liveCooking())) {
      heatVisible = visible;
      heatControl.hidden = !visible||liveCooking();
    }
    heat.update({dt,target:liveCooking()?(liquidCamp?.lit?1.8:0):heatTarget,visible});
  }
  return { updateWildlifeStudy,updateTime, updateWater, updateHeat, updateMovement:movement.update,presentMovement:movement.present,presentRopes:movement.presentRopes, updateFireState,gameVisible:()=>model.value==="character"&&environment.value==="outdoors"&&pose.value==="walk" };
}
