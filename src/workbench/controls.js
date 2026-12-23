export function bindControls(viewport, models) {
  const { engine, camera } = viewport;
  const { stick, stone, mushroom, pot, campfire, fire, water, heat } = models;
  const cooking = campfire.cooking;
  const tray = document.getElementById("model-controls");
  const trayToggle = document.getElementById("controls-toggle");
  trayToggle.addEventListener("click", () => {
    tray.hidden = !tray.hidden;
    trayToggle.setAttribute("aria-expanded", String(!tray.hidden));
    trayToggle.setAttribute("aria-label", tray.hidden ? "Show controls" : "Hide controls");
    engine.resize();
  });
  const palette = document.getElementById("palette");
  const finish = document.getElementById("finish");
  palette.addEventListener("change", () => stick.applyPalette(palette.value));
  stick.applyPalette(palette.value);

  function applyFinish(target, value) {
    const gloss = Number(value) / 100;
    target.specularColor = new BABYLON.Color3(gloss, gloss, gloss);
    target.specularPower = 8 + gloss * 88;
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
  let potOn = false;
  let waterVisible = false, waterParent = pot.mesh;

  let fireOn = true;
  potToggle.addEventListener("click", () => {
    potOn = !potOn;
    cooking.mesh.setEnabled(potOn);
    potToggle.textContent = potOn ? "Pot: On" : "Pot: Off";
    potToggle.setAttribute("aria-pressed", String(potOn));
    fire.configureCookingFire(potOn);
    updateCookingControls();
  });
  const shading = document.getElementById("shading");
  function applyShading() {
    stick.shade(shading.value);
    stone.shade(shading.value);
    mushroom.shade(shading.value);
    cooking.shade(shading.value);
  }
  shading.addEventListener("change", applyShading);

  const model = document.getElementById("model");
  const environment = document.getElementById("environment");
  const groundColor = document.getElementById("ground-color");
  const skyColor = document.getElementById("sky-color");
  const dirtColor = document.getElementById("dirt-color");
  function updateEnvironment() {
    const camp = model.value === "campfire";
    const active = camp && environment.value === "outdoors";
    document.getElementById("environment-control").hidden = !camp;
    document.getElementById("ground-control").hidden = !active;
    document.getElementById("sky-control").hidden = !active;
    document.getElementById("dirt-control").hidden = !active;
    viewport.setEnvironment(active, groundColor.value, skyColor.value, dirtColor.value);
    engine.resize();
  }
  environment.addEventListener("change", updateEnvironment);
  groundColor.addEventListener("input", updateEnvironment);
  skyColor.addEventListener("input", updateEnvironment);
  dirtColor.addEventListener("input", updateEnvironment);
  const woodPalette = document.getElementById("wood-palette");
  const finishControl = document.getElementById("material-finish");
  const finishValues = { stick: "0", mushroom: "0", pot: "0" };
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
    waterVisible = model.value === "pot" || (model.value === "campfire" && potOn);
    waterParent = model.value === "pot" ? pot.mesh : cooking.mesh;
    waterControl.hidden = !waterVisible;
  }
  function selectModel() {
    const showStick = model.value === "stick";
    const showMushroom = model.value === "mushroom";
    const showCampfire = model.value === "campfire";
    const showPot = model.value === "pot";
    stick.mesh.setEnabled(showStick);
    stone.mesh.setEnabled(model.value === "stone");
    mushroom.mesh.setEnabled(showMushroom);
    campfire.root.setEnabled(showCampfire);
    pot.mesh.setEnabled(showPot);
    fireControl.hidden = !showCampfire;
    potControl.hidden = !showCampfire;
    fire.setFireActive(showCampfire && fireOn);
    woodPalette.hidden = !showStick && !showCampfire;
    finishControl.hidden = !showStick && !showMushroom && !showCampfire && !showPot;
    if (!finishControl.hidden) {
      finish.value = finishValues[showCampfire ? "stick" : model.value];
      applySelectedFinish();
    }
    updateCookingControls();
    camera.radius = showCampfire ? 5.4 : showStick ? 5 : showPot ? 4.1 : 3.2;
    updateEnvironment();
    engine.resize();
  }
  fireToggle.addEventListener("click", () => {
    fireOn = !fireOn;
    fireToggle.textContent = fireOn ? "Fire: On" : "Fire: Off";
    fireToggle.setAttribute("aria-pressed", String(fireOn));
    fire.setFireActive(model.value === "campfire" && fireOn);
  });
  finish.addEventListener("input", applySelectedFinish);
  model.addEventListener("change", selectModel);
  selectModel();
  applyShading();

  let heatVisible = false;
  heatControl.hidden = true;
  function updateWater(dt) {
    water.update({ dt, target: waterTarget, visible: waterVisible, parent: waterParent });
  }

  function updateHeat(dt) {
    const visible = waterVisible && water.mesh.isEnabled();
    if (visible !== heatVisible) {
      heatVisible = visible;
      heatControl.hidden = !visible;
    }
    heat.update({ dt, target: heatTarget, visible });
  }
  return { updateWater, updateHeat };
}
