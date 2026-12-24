import { dropProfile, pickupReach, consuming } from "./actions.js";
import { createMotion, advanceMotion, walkDefaults } from "./motor.js";
import { generateLayout, layoutVersion, spawn, firepitId, firepitRadius } from "./layout.js";
import { angleDelta } from "../math.js";
import * as fire from "./campfire-state.js";
import { stackLimit, slotItems, pocketSlot, pileMembers, pileTarget, planGroundDrop, commitGroundDrop } from "./items.js";

export const tickRate=60,tickSeconds=1/tickRate,protocolVersion=5;
const clone=value=>JSON.parse(JSON.stringify(value));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),origin={x:0,z:0};
const finitePoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.abs(p.x)<=100&&Math.abs(p.z)<=100;
const slotNumber=i=>Number.isInteger(i)&&i>=0&&i<5;
const reject=reason=>({ok:false,reason});
const accept=(extra={})=>({ok:true,...extra});
const ground=item=>item?.location.type==="ground";
const ticks=seconds=>Math.ceil(seconds*tickRate);
export function createWorld(seed=0,layout=generateLayout(seed)){
  return {version:protocolVersion,layoutVersion,seed,tick:0,itemRevision:0,players:{},items:Object.fromEntries(layout.items.map(item=>[item.id,{...item,location:{type:"ground"}}])),campfire:{...fire.createCampfireState(),id:firepitId,x:0,z:0}};
}
export function joinPlayer(state,id){
  if(typeof id!=="string"||!id||id.length>128||["__proto__","constructor","prototype"].includes(id))throw Error("Invalid player identifier");
  if(Object.hasOwn(state.players,id))return state.players[id];
  const n=Object.keys(state.players).length;
  return state.players[id]={id,motion:createMotion(spawn.x,spawn.z+n*.55,spawn.yaw),slots:Array(5).fill(null),settings:{...walkDefaults},selected:0,equipped:false,lastPocket:0,
    transfer:null,foodAction:null,lastSequence:0,input:{x:0,z:0,faceOnly:false,tick:state.tick},connected:true};
}
function receive(state,p,item,slot){
  p.slots[slot]??=item.id;if(slot===4&&p.selected<4)p.lastPocket=p.selected;
  p.selected=slot;p.equipped=true;item.location={type:"inventory",playerId:p.id,slot};state.itemRevision++;
  return accept({id:item.id,slot});
}
function setSelection(p,i){
  if(i===4||p.slots[4]||p.transfer)return reject("Set the pot down first");
  if(!slotNumber(i))return reject("Invalid slot");
  p.equipped=i===p.selected&&p.equipped?false:!!p.slots[i];p.selected=i;p.lastPocket=i;
  return accept();
}
function beginDrop(state,p,cmd){
  if(!slotNumber(cmd.slot)||p.transfer)return reject("Item transfer in progress");
  const item=state.items[p.slots[cmd.slot]],requested=cmd.pitId===firepitId?state.campfire:cmd.point;
  if(!item||item.id!==cmd.id||item.location.type!=="inventory"||item.location.playerId!==p.id||item.location.slot!==cmd.slot)return reject("Item no longer available");
  if(p.slots[4]&&cmd.slot!==4)return reject("Set the pot down first");
  if(cmd.pitId!=null&&cmd.pitId!==firepitId)return reject("Unknown firepit");
  if(!finitePoint(requested))return reject("Aim at the ground");
  const pos=p.motion.position,pot=item.kind==="pot",pit=cmd.pitId===firepitId;
  const members=slotItems(state,p,cmd.slot),ids=(!pit&&!pot&&cmd.all===true?members:[item]).map(i=>i.id);
  const point=pit?requested:pileTarget(state,item,requested).point,profile=dropProfile(item.kind,pos,p.motion.yaw,point);
  const plan=pit?null:planGroundDrop(state,ids,requested,profile.yaw);
  let destination=null;
  if(pit){
    if(!["stick","pot","mushroom"].includes(item.kind))return reject("Not for the firepit");
    if(profile.reach>1.35)return reject("Move closer to the firepit");
    if(pot&&profile.reach>.08&&Math.abs(angleDelta(p.motion.yaw,Math.atan2(pos.x,pos.z)))>.30)return reject("Face the firepit");
    const pending=Object.values(state.players).map(other=>other.transfer).filter(t=>t?.pitId===firepitId);
    const camp=state.campfire,count=kind=>pending.filter(t=>t.destination===kind).length;
    destination=pot?"pot":item.kind==="stick"?"fuel":camp.potId?"soup":"roast";
    if(pot&&(camp.potId||count("pot")))return reject("Firepit already has a pot");
    if(pot&&(camp.roasts.length||count("roast")))return reject("Wait for the mushrooms to finish");
    if(destination==="fuel"&&camp.fuel.length+count("fuel")>=5)return reject("Firepit full · 5/5");
    if(item.kind==="mushroom"){
      if(item.cooked)return reject("Already cooked");
      if(destination==="roast"){
        if(!camp.lit)return reject("Light the fire first");
        if(count("pot"))return reject("Wait for the pot");
        if(camp.roasts.length+count("roast")>=fire.recipe.maxRoasts)return reject("Firepit busy");
      }else if(camp.servings||camp.stirUntil||camp.ingredients+count("soup")>=fire.recipe.mushrooms)return reject("Soup pot full");
    }
  }else{
    if(distance(pos,requested)>(pot?.70:4.5)||profile.reach>(pot?.70:4.5))return reject("Too far away");
    if(distance(point,origin)<firepitRadius+.10)return reject("Choose clear ground");
  }
  const transfer={id:item.id,ids,landings:plan?.landings??[],requested:{x:requested.x,z:requested.z},slot:cmd.slot,pitId:pit?firepitId:null,destination,point:{x:point.x,z:point.z},...profile,startTick:state.tick,
    releaseTick:state.tick+ticks(profile.release),finishTick:state.tick+ticks(profile.duration)+1};
  p.transfer=transfer;p.slots[cmd.slot]=members.find(i=>!ids.includes(i.id))?.id??null;
  if(p.selected===cmd.slot)p.equipped=!!p.slots[cmd.slot];
  if(pot){p.selected=Number.isInteger(cmd.nextSlot)&&cmd.nextSlot>=0&&cmd.nextSlot<4?cmd.nextSlot:p.lastPocket;p.equipped=cmd.nextSlot===p.selected&&!!p.slots[p.selected];}
  for(const id of ids)state.items[id].location={type:"transfer",playerId:p.id};state.itemRevision++;
  return accept({transfer:clone(transfer)});
}
function finishDrop(state,p){
  const t=p.transfer,item=state.items[t.id];p.transfer=null;
  if(t.pitId){
    const camp=state.campfire;
    const ok=t.destination==="pot"?fire.placePot(camp,item.id,t.yaw):
      t.destination==="fuel"?fire.addFuel(camp,item.id):
      t.destination==="soup"?fire.addMushroom(camp):fire.beginRoast(camp,item.id,state.tick);
    if(ok){item.location=t.destination==="soup"?{type:"consumed"}:{type:t.destination,containerId:t.pitId};state.itemRevision++;return;}
    // An unexpected changed destination returns the original item to its slot.
    receive(state,p,item,t.slot);return;
  }
  commitGroundDrop(state,planGroundDrop(state,t.ids,t.requested,t.yaw));
}
// Authenticated player identity is provided by the host, never in a command.
export function execute(state,id,sequence,cmd){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;
  if(!p||!p.connected||!Number.isSafeInteger(sequence)||sequence<=p.lastSequence)return reject("Stale or unknown player command");
  p.lastSequence=sequence;
  if(!cmd||typeof cmd!=="object")return reject("Invalid command");
  if(p.transfer)return reject("Item transfer in progress");
  if(consuming(p.foodAction,state.tick))return reject("Finish eating first");
  const pos=p.motion.position;
  switch(cmd.type){
    case "select":return setSelection(p,cmd.slot);
    case "pickup":{
      const item=typeof cmd.id==="string"&&Object.hasOwn(state.items,cmd.id)?state.items[cmd.id]:null;
      if(!ground(item))return reject("Item no longer available");
      if(p.slots[4])return reject("Set the pot down first");
      if(distance(pos,item)>pickupReach)return reject("Move a little closer");
      const slot=item.kind==="pot"?4:pocketSlot(state,p,item);
      if(slot<0)return reject("Hotbar full");
      // Picking up a physical pile fills the current stack, not the whole hotbar.
      const count=slot===4?1:stackLimit-slotItems(state,p,slot).length;
      const picked=pileMembers(state,item).filter(i=>distance(pos,i)<=pickupReach+.18).slice(0,count);
      for(const member of picked)receive(state,p,member,slot);
      return accept({id:item.id,slot,ids:picked.map(i=>i.id)});
    }
    case "drop":return beginDrop(state,p,cmd);
    case "takeFuel":{
      if(cmd.pitId!==firepitId)return reject("Unknown firepit");
      if(distance(pos,origin)>1.35)return reject("Move closer to the firepit");
      if(p.slots[4])return reject("Set the pot down first");
      const next=state.items[state.campfire.fuel.at(-1)?.id];if(!next)return reject("No retrievable fuel");
      const slot=pocketSlot(state,p,next);if(slot<0)return reject("Hotbar full");
      const itemId=fire.takeFuel(state.campfire);if(itemId===null)return reject("No retrievable fuel");
      return receive(state,p,state.items[itemId],slot);
    }
    case "takePot":{
      if(cmd.pitId!==firepitId)return reject("Unknown firepit");
      if(distance(pos,origin)>.98)return reject("Move closer to the pot");
      if(p.slots[4])return reject("Hands occupied");
      if(fire.foodContents(state.campfire)||Object.values(state.players).some(other=>other.transfer?.destination==="soup"))return reject("Finish the soup first");
      const itemId=fire.takePot(state.campfire);if(itemId===null)return reject("Pot no longer available");
      return receive(state,p,state.items[itemId],4);
    }
    case "stirSoup":case "serveSoup":{
      if(cmd.pitId!==firepitId||distance(pos,origin)>1.35)return reject("Move closer to the pot");
      if(p.slots[4]||p.equipped)return reject("Keep your hands free");
      if(!state.campfire.potId)return reject("No pot");
      if(cmd.type==="stirSoup")return fire.beginStir(state.campfire,state.tick)?accept():reject(state.campfire.lit?"Add three mushrooms":"Light the fire first");
      if(!fire.serve(state.campfire))return reject("Soup not ready");
      p.foodAction={kind:"soup",id:null,startTick:state.tick};return accept({servings:state.campfire.servings});
    }
    case "eatMushroom":{
      const item=state.items[p.slots[p.selected]];
      if(!p.equipped||!item||item.id!==cmd.id||item.kind!=="mushroom"||!item.cooked)return reject("Equip a cooked mushroom");
      const remaining=slotItems(state,p,p.selected).filter(i=>i.id!==item.id);item.location={type:"consumed"};p.slots[p.selected]=remaining[0]?.id??null;p.equipped=!!p.slots[p.selected];p.foodAction={kind:"mushroom",id:item.id,startTick:state.tick};state.itemRevision++;return accept();
    }
    case "light":case "toggleFire":{
      if(cmd.pitId!==firepitId)return reject("Unknown firepit");
      if(distance(pos,origin)>1.35)return reject("Move closer to the firepit");
      if(p.slots[4])return reject("Set the pot down first");
      return (cmd.type==="light"?fire.light(state.campfire):fire.toggle(state.campfire))?accept():reject("Three sticks required");
    }
    default:return reject("Unknown command");
  }
}
export function setInput(state,id,input){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;if(!p?.connected||!input||!Number.isFinite(input.x)||!Number.isFinite(input.z))return false;
  const norm=Math.max(1,Math.hypot(input.x,input.z));
  p.input={x:input.x/norm,z:input.z/norm,faceOnly:input.faceOnly===true,tick:state.tick};return true;
}
export function disconnectPlayer(state,id){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;if(!p)return;
  p.connected=false;p.input={x:0,z:0,faceOnly:false,tick:state.tick};
}
export function movementMode(state,p,tick=state.tick){
  const kind=p.slots[4]?"pot":p.transfer&&tick<p.transfer.releaseTick?state.items[p.transfer.id].kind:null;
  return {kind,locked:!!p.transfer?.pitId&&kind==="pot"};
}
export function advancePlayerMotion(motion,dt,input,mode,settings=walkDefaults,view=null){
  const changed=advanceMotion(motion,dt,mode.locked?{x:0,z:0}:input,mode.locked?false:input.faceOnly,mode.kind,settings,view);
  const {x,z}=motion.position;
  if(Math.abs(x)>99||Math.abs(z)>99)Object.assign(motion,createMotion(Math.max(-99,Math.min(99,x)),Math.max(-99,Math.min(99,z)),motion.yaw));
  return changed;
}
export function movePlayer(state,p,view=null){
  const input=p.connected&&state.tick-p.input.tick<=ticks(.30)?p.input:{x:0,z:0,faceOnly:false};
  return advancePlayerMotion(p.motion,tickSeconds,input,movementMode(state,p),p.settings??walkDefaults,view);
}
export function advanceWorld(state){
  state.tick++;
  for(const p of Object.values(state.players)){
    if(p.transfer&&state.tick>=p.transfer.finishTick)finishDrop(state,p);
    if(p.retiring&&!p.transfer)retirePlayer(state,p.id);
  }
  const consumed=fire.advance(state.campfire,tickSeconds);
  if(consumed!==null){state.items[consumed].location={type:"consumed"};state.itemRevision++;}
  for(const r of fire.advanceCooking(state.campfire,state.tick)){
    const item=state.items[r.id];Object.assign(item,{cooked:r.cooked,x:r.x,z:r.z,burial:.025,location:{type:"ground"}});state.itemRevision++;
  }
}
export function snapshot(state){return clone(state);}
export function restoreWorld(data){
  if(data?.version!==protocolVersion||data.layoutVersion!==layoutVersion)throw Error("Incompatible world version");
  return clone(data);
}
// A local session is the same authority a Colyseus room will own. The browser
// may supply presentation callbacks; a server never needs them.
export function createSession(state=createWorld()){
  const moved=new Set();
  return {state,join:id=>joinPlayer(state,id),
    command:(id,sequence,cmd)=>execute(state,id,sequence,cmd),
    input:(id,input)=>setInput(state,id,input),
    move(id,view=null){
      if(moved.has(id)||!Object.hasOwn(state.players,id))return false;
      moved.add(id);return movePlayer(state,state.players[id],view);
    },
    tick(){
      for(const p of Object.values(state.players))if(!moved.has(p.id))movePlayer(state,p);
      advanceWorld(state);moved.clear();
    },
    snapshot:()=>snapshot(state)
  };
}

// Permanent room exit releases pocket items rather than leaving them locked
// to an absent session. In-flight accepted transfers finish normally.
export function retirePlayer(state,id){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;if(!p)return;
  disconnectPlayer(state,id);p.retiring=true;
  for(let i=0;i<p.slots.length;i++){
    const members=slotItems(state,p,i);if(!members.length)continue;
    const angle=p.motion.yaw+i*1.25,position=p.motion.position;
    let x=position.x+.48*Math.sin(angle),z=position.z+.48*Math.cos(angle);
    const d=Math.hypot(x,z),r=firepitRadius+.12;
    if(d<r){x=d>1e-6?x/d*r:r;z=d>1e-6?z/d*r:0;}
    commitGroundDrop(state,planGroundDrop(state,members.map(i=>i.id),{x,z},angle));
    p.slots[i]=null;
  }
  if(!p.transfer)delete state.players[id];
}
