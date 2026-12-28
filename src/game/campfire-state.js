import {isFish,fishUnits} from "./catalog.js";
import { canLightTorch } from "./crafting.js";
import { randomStream } from "../environment/generation.js";
// Serializable campfire rules: no scene, meshes, UI, or wall-clock dependence.
// Local play calls these directly; a future host can execute the same rules.
export const allCampfires=world=>[world.campfire,...Object.values(world.campfires??{})];
export const campfireById=(world,id)=>id===world.campfire.id?world.campfire:Object.hasOwn(world.campfires??{},id)?world.campfires[id]:null;
export const completeRing=camp=>!camp.stones||camp.stones.every(Boolean);
export function addStone(camp,id,index){
  if(!camp.stones||camp.stones[index]!==null||typeof id!=="string")return false;
  camp.stones[index]=id;return true;
}
// Shared availability for both authoritative reservations and visual prompts.
// Position/facing checks belong to the command owner, not the hint.
export function dropAvailability(camp,item,pending=[]){
  const deny=reason=>({ok:false,reason}),count=kind=>pending.filter(t=>t.destination===kind).length;
  if(!completeRing(camp))return item?.kind==="stone"&&camp.stones.filter(s=>!s).length>count("stone")?{ok:true,destination:"stone"}:deny("Restore the stone ring first");
  if(!item||!["stick","forkedStick","pot","mushroom"].includes(item.kind)&&!isFish(item.kind))return deny("Not for the firepit");
  if(item.kind==="pot"){
    if(camp.potId||count("pot"))return deny("Firepit already has a pot");
    if(camp.roasts.length||count("roast"))return deny("Wait for the food to finish");
    return {ok:true,destination:"pot"};
  }
  if(item.kind==="stick"||item.kind==="forkedStick")return camp.fuel.length+count("fuel")<5?{ok:true,destination:"fuel"}:deny("Firepit full");
  if(item.cooked)return deny("Already cooked");
  if(!camp.lit&&camp.ember>0)return deny("Wait for a flame");
  if(camp.potId){
    return !camp.servings&&!camp.stirUntil&&camp.ingredients+pending.filter(t=>t.destination==="soup").reduce((n,t)=>n+(t.units??1),0)+fishUnits(item)<=recipe.mushrooms?{ok:true,destination:"soup"}:deny("Soup pot full");
  }
  if(!camp.lit)return deny("Light the fire first");
  if(count("pot"))return deny("Wait for the pot");
  return camp.roasts.length+count("roast")<recipe.maxRoasts?{ok:true,destination:"roast"}:deny("Firepit busy");
}
// Per-item reservations, including whole stacks. Once impact commits
// accepted items they are counted in the actual container instead.
export const pendingDrops=(world,pitId=world.campfire.id)=>Object.values(world.players).flatMap(p=>{
  const t=p.transfer;if(t?.pitId!==pitId||t.impacted)return [];
  return (t.pitItems??[t]).filter(entry=>entry.destination!=="bounce");
});
export function planPitItems(camp,items,pending=[]){
  const reserved=[...pending],result=[];
  for(const item of items){
    const availability=dropAvailability(camp,item,reserved);
    if(!availability.ok){result.push({id:item.id,destination:"bounce",index:result.length,reason:availability.reason});continue;}
    const destination=availability.destination,count=reserved.filter(t=>t.destination===destination).length;
    let index=0;
    if(destination==="stone")index=camp.stones.findIndex((s,i)=>!s&&!reserved.some(r=>r.destination==="stone"&&r.index===i));
    if(destination==="fuel")index=camp.fuel.length+count;
    if(destination==="soup")index=camp.ingredients+reserved.filter(t=>t.destination==="soup").reduce((n,t)=>n+(t.units??1),0);
    if(destination==="roast")index=[0,1,2].find(i=>!camp.roasts.some(r=>r.slot===i)&&!reserved.some(r=>r.destination==="roast"&&r.index===i))??0;
    const entry={id:item.id,destination,index,...(destination==="soup"&&isFish(item.kind)?{units:fishUnits(item)}:{})};result.push(entry);reserved.push(entry);
  }
  return result;
}
export function createCampfireState(stones=Array(8).fill(true)){
  return {stones:[...stones],fuel:[],lit:false,ember:0,potId:null,potYaw:0,ingredients:0,servings:0,stirUntil:0,roasts:[]};
}
export function addFuel(state,id){
  if(!completeRing(state)||typeof id!=="string"||state.fuel.length>=5||state.fuel.some(f=>f.id===id))return false;
  state.fuel.push({id,remaining:1,exposure:0});
  // One stick is enough on genuinely hot coals. Preserve their existing
  // heat as a carryover while the new wood warms.
  if(!state.lit&&state.ember>0)state.lit=true;
  return true;
}
export const canTakeFuel=state=>!state.lit&&state.fuel.length>0&&state.fuel.length<3;
export function takeFuel(state){
  if(!canTakeFuel(state))return null;
  return state.fuel.pop().id;
}
export function placePot(state,id,yaw){
  if(state.potId!==null||typeof id!=="string"||!Number.isFinite(yaw))return false;
  state.potId=id;state.potYaw=yaw;return true;
}
export function takePot(state){
  const id=state.potId;state.potId=null;return id;
}
export const canLight=state=>completeRing(state)&&!state.lit&&state.fuel.length>=3;
export function light(state){
  if(!canLight(state))return false;
  state.lit=true;state.ember=0;return true;
}
export function toggle(state){
  if(!state.lit)return light(state);
  state.lit=false;state.ember=1;return true;
}
// Advance by simulation elapsed time. Return the exact consumed item ID so
// the world can remove it and the presentation can settle the remaining stack.
export const emberSeconds=20;
export function advance(state,dt){
  state.ember=Math.max(0,state.ember-dt/emberSeconds);
  if(state.ember<1e-8)state.ember=0;
  if(!state.lit)return null;
  for(const f of state.fuel)f.exposure=Math.min(1,f.exposure+dt/45);
  const first=state.fuel[0];
  first.remaining=Math.max(0,first.remaining-dt/24);
  if(first.remaining>1e-6)return null;
  state.fuel.shift();
  if(!state.fuel.length){state.lit=false;state.ember=1;}
  return first.id;
}
// A full stick contributes exactly one third of the three-stick
// reference fire. Consumption is linear, including at stick boundaries.
export const strength=state=>Math.max(0,state.fuel.reduce((n,f)=>n+f.remaining,0)/3);
// Char and ash are not instantly incandescent. Reuse the already
// serialized exposure of the fuel instead of starting a second timer.
// Coals remain warm after the final flame and cool on the ember clock.
export function retainedEmber(ember){
  const t=Math.max(0,Math.min(1,ember/.22));
  return (.76+.24*ember)*t*t*(3-2*t);
}
export function coalStrength(state){
  const exposure=state.fuel.length?state.fuel.reduce((max,f)=>Math.max(max,f.exposure),0):1;
  const warm=Math.max(0,Math.min(1,exposure/.22)),maturity=.08+.92*warm*warm*(3-2*warm);
  const hotBed=.58*retainedEmber(state.ember);
  // Coals keep nearly all their glow until the final few seconds.
  // Relighting warms fresh logs without instantly extinguishing the bed.
  return state.lit?Math.max(hotBed,(.58+.42*Math.min(1,strength(state)))*maturity):state.fuel.length?hotBed*maturity:hotBed;
}

// A small shared recipe, not a crafting tree. Times are authoritative ticks.
export const recipe={mushrooms:3,servings:4,roastTicks:180,stirTicks:54,maxRoasts:3};
export function foodContents(state){return state.ingredients>0||state.servings>0||state.stirUntil>0;}
export function addIngredient(state,units=1){if(!state.potId||!state.lit&&state.ember>0||state.servings||state.stirUntil||state.ingredients+units>recipe.mushrooms)return false;state.ingredients+=units;return true;}
export const addMushroom=state=>addIngredient(state,1);
export const canStir=state=>!!state.potId&&state.lit&&state.ingredients===recipe.mushrooms&&!state.stirUntil&&!state.servings;
export const canTakePot=(state,pending=[])=>!!state.potId&&!foodContents(state)&&!pending.some(t=>t.destination==="soup");
export function beginStir(state,tick){if(!canStir(state))return false;state.stirUntil=tick+recipe.stirTicks;return true;}
export function serve(state){if(!state.servings)return false;state.servings--;return true;}
export function roastFlight(id,tick){
  let seed=(tick^0x8f74de3)>>>0;
  for(const c of id)seed=Math.imul(seed^c.charCodeAt(0),16777619)>>>0;
  const random=randomStream(seed);
  return {angle:random()*Math.PI*2,radius:1.03+random()*.26,ticks:Math.round(26+random()*13)};
}
export function beginRoast(state,id,tick,preferred=null,validLanding=()=>true,cookTicks=recipe.roastTicks){
  if(!state.lit||state.potId||state.roasts.length>=recipe.maxRoasts)return null;
  const open=i=>!state.roasts.some(r=>r.slot===i);
  const slot=Number.isInteger(preferred)&&preferred>=0&&preferred<recipe.maxRoasts&&open(preferred)?preferred:[0,1,2].find(open);
  const flight=roastFlight(id,tick);
  let landing=null;
  // Keep a varied direction and distance while avoiding overlapping roasts
  // and solid scenery. The existing clearing is the natural fallback.
  for(let i=0;i<24&&!landing;i++){
    const a=flight.angle+i*2.399963,rad=i<12?flight.radius:1.08;
    const x=(state.x??0)+Math.cos(a)*rad,z=(state.z??0)+Math.sin(a)*rad;
    if(validLanding(x,z)&&state.roasts.every(r=>Math.hypot(r.x-x,r.z-z)>.23))landing={x,z};
  }
  if(!landing)return null;
  const r={id,slot,startTick:tick,ejectTick:0,landTick:0,...landing,cooked:false,...(cookTicks!==recipe.roastTicks?{cookTicks}:{})};
  state.roasts.push(r);return r;
}
// The world owns item locations; the recipe owns its timing and count.
export function advanceCooking(state,tick){
  if(state.stirUntil&&tick>=state.stirUntil){state.stirUntil=0;state.ingredients=0;state.servings=recipe.servings;}
  const landed=[];
  for(const r of state.roasts){
    const hot=state.lit||state.ember>0;
    if(!r.ejectTick&&(!hot||tick-r.startTick>=(r.cookTicks??recipe.roastTicks))){
      r.cooked=hot&&tick-r.startTick>=(r.cookTicks??recipe.roastTicks);r.ejectTick=tick;r.landTick=tick+roastFlight(r.id,r.startTick).ticks;
    }
    if(r.landTick&&tick>=r.landTick)landed.push(r);
  }
  if(landed.length)state.roasts=state.roasts.filter(r=>!landed.includes(r));
  return landed;
}

// The same rules choose the tap/hover action. Presentation supplies whether
// the player has pocket capacity and whether the pot itself was targeted.
const dropModes={stone:"restore",fuel:"feed",pot:"placePot",roast:"food",soup:"food"};
export function interactionFor(camp,item,pending,canStoreFuel,potTarget=false){
  if(item){
    if(canLightTorch(item,camp))return {mode:"lightTorch",ready:true};
    const a=dropAvailability(camp,item,pending);
    return a.ok?{mode:dropModes[a.destination],ready:false}:null;
  }
  const takePot=canTakePot(camp,pending);
  if(camp.potId){
    if(camp.servings)return {mode:"serveSoup",ready:true};
    if(canStir(camp))return {mode:"stirSoup",ready:true};
    if(takePot&&potTarget)return {mode:"takePot",ready:false};
  }
  if(canLight(camp))return {mode:"light",ready:true};
  if(canTakeFuel(camp)&&canStoreFuel)return {mode:"take",ready:false};
  return takePot?{mode:"takePot",ready:false}:null;
}
