import {defaultSeed,parseWorldSeed,previewWorldUrl} from "../game/world-definition.js";

// Seed selection is a deliberate fresh *local* workbench session. A
// networked player can inspect the room seed but cannot reroll its world.
export function bindWorldSeedControl(client){
  const form=document.getElementById("world-seed-control"),input=document.getElementById("world-seed"),
    random=document.getElementById("world-seed-random"),reference=document.getElementById("world-seed-reference"),
    open=document.getElementById("world-seed-open"),help=document.getElementById("world-seed-help");
  const {seed,layoutVersion}=client.world();
  input.value=String(seed);document.getElementById("world-seed-version").textContent="v"+layoutVersion;
  if(client.online){
    input.readOnly=true;random.disabled=reference.disabled=open.disabled=true;
    help.textContent="This room’s seed is set by its server.";
  }
  function setSeed(value){input.value=String(value);input.setCustomValidity("");}
  input.addEventListener("input",()=>input.setCustomValidity(""));
  random.addEventListener("click",()=>setSeed(crypto.getRandomValues(new Uint32Array(1))[0]));
  reference.addEventListener("click",()=>setSeed(defaultSeed));
  form.addEventListener("submit",event=>{
    event.preventDefault();if(client.online)return;
    const value=parseWorldSeed(input.value);
    if(value===null){input.setCustomValidity("Use a number from 0 to 4294967295.");input.reportValidity();return;}
    location.assign(previewWorldUrl(location.href,value).href);
  });
  return form;
}
