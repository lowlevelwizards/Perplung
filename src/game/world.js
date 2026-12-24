import { dropProfile, pickupReach } from "./actions.js";
import { createMotion, advanceMotion, walkDefaults } from "./motor.js";
import { generateLayout, layoutVersion, spawn, firepitId, firepitRadius } from "./layout.js";
import { angleDelta } from "../math.js";
import * as fire from "./campfire-state.js";

export const tickRate=60,tickSeconds=1/tickRate,protocolVersion=2;
const clone=value=>JSON.parse(JSON.stringify(value));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z),origin={x:0,z:0};
const finitePoint=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.abs(p.x)<=100&&Math.abs(p.z)<=100;
const slotNumber=i=>Number.isInteger(i)&&i>=0&&i<5;
const reject=reason=>({ok:false,reason});
const accept=(extra={})=>({ok:true,...extra});
const emptySlot=p=>p.selected<4&&!p.slots[p.selected]?p.selected:p.slots.slice(0,4).indexOf(null);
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
    transfer:null,lastSequence:0,input:{x:0,z:0,faceOnly:false,tick:state.tick},connected:true};
}
function receive(state,p,item,slot){
  p.slots[slot]=item.id;if(slot===4&&p.selected<4)p.lastPocket=p.selected;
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
  const item=state.items[p.slots[cmd.slot]],point=cmd.pitId===firepitId?state.campfire:cmd.point;
  if(!item||item.id!==cmd.id||item.location.type!=="inventory"||item.location.playerId!==p.id||item.location.slot!==cmd.slot)return reject("Item no longer available");
  if(p.slots[4]&&cmd.slot!==4)return reject("Set the pot down first");
  if(cmd.pitId!=null&&cmd.pitId!==firepitId)return reject("Unknown firepit");
  if(!finitePoint(point))return reject("Aim at the ground");
  const pos=p.motion.position,pot=item.kind==="pot",pit=cmd.pitId===firepitId,profile=dropProfile(item.kind,pos,p.motion.yaw,point);
  if(pit){
    if(item.kind!=="stick"&&!pot)return reject("Not for the firepit");
    if(profile.reach>1.35)return reject("Move closer to the firepit");
    if(pot&&profile.reach>.08&&Math.abs(angleDelta(p.motion.yaw,Math.atan2(pos.x,pos.z)))>.30)return reject("Face the firepit");
    const pending=Object.values(state.players).map(other=>other.transfer).filter(t=>t?.pitId===firepitId);
    if(pot&&(state.campfire.potId!==null||pending.some(t=>state.items[t.id].kind==="pot")))return reject("Firepit already has a pot");
    if(!pot&&state.campfire.fuel.length+pending.filter(t=>state.items[t.id].kind==="stick").length>=5)return reject("Firepit full · 5/5");
  }else{
    if(profile.reach>(pot?.70:4.5))return reject("Too far away");
    if(distance(point,origin)<firepitRadius+.10)return reject("Choose clear ground");
  }
  const transfer={id:item.id,slot:cmd.slot,pitId:pit?firepitId:null,point:{x:point.x,z:point.z},...profile,startTick:state.tick,
    releaseTick:state.tick+ticks(profile.release),finishTick:state.tick+ticks(profile.duration)+1};
  p.transfer=transfer;p.slots[cmd.slot]=null;
  if(p.selected===cmd.slot)p.equipped=false;
  if(pot){p.selected=Number.isInteger(cmd.nextSlot)&&cmd.nextSlot>=0&&cmd.nextSlot<4?cmd.nextSlot:p.lastPocket;p.equipped=cmd.nextSlot===p.selected&&!!p.slots[p.selected];}
  item.location={type:"transfer",playerId:p.id};state.itemRevision++;
  return accept({transfer:clone(transfer)});
}
function finishDrop(state,p){
  const t=p.transfer,item=state.items[t.id];p.transfer=null;
  if(t.pitId){
    const pot=item.kind==="pot";
    const ok=pot?fire.placePot(state.campfire,item.id,t.yaw):fire.addFuel(state.campfire,item.id);
    if(ok){item.location={type:pot?"pot":"fuel",containerId:t.pitId};state.itemRevision++;return;}
    // An unexpected changed destination returns the original item to its slot.
    receive(state,p,item,t.slot);return;
  }
  Object.assign(item,{x:t.point.x,z:t.point.z,rotation:[item.rotation[0],t.yaw,item.rotation[2]],burial:.025,location:{type:"ground"}});
  state.itemRevision++;
}
// Authenticated player identity is provided by the host, never in a command.
export function execute(state,id,sequence,cmd){
  const p=Object.hasOwn(state.players,id)?state.players[id]:null;
  if(!p||!p.connected||!Number.isSafeInteger(sequence)||sequence<=p.lastSequence)return reject("Stale or unknown player command");
  p.lastSequence=sequence;
  if(!cmd||typeof cmd!=="object")return reject("Invalid command");
  if(p.transfer)return reject("Item transfer in progress");
  const pos=p.motion.position;
  switch(cmd.type){
    case "select":return setSelection(p,cmd.slot);
    case "pickup":{
      const item=typeof cmd.id==="string"&&Object.hasOwn(state.items,cmd.id)?state.items[cmd.id]:null;
      if(!ground(item))return reject("Item no longer available");
      if(p.slots[4])return reject("Set the pot down first");
      if(distance(pos,item)>pickupReach)return reject("Move a little closer");
      const slot=item.kind==="pot"?4:emptySlot(p);
      if(slot<0)return reject("Hotbar full");
      return receive(state,p,item,slot);
    }
    case "drop":return beginDrop(state,p,cmd);
    case "takeFuel":{
      if(cmd.pitId!==firepitId)return reject("Unknown firepit");
      if(distance(pos,origin)>1.35)return reject("Move closer to the firepit");
      if(p.slots[4])return reject("Set the pot down first");
      const slot=emptySlot(p);if(slot<0)return reject("Hotbar full");
      const itemId=fire.takeFuel(state.campfire);if(itemId===null)return reject("No retrievable fuel");
      return receive(state,p,state.items[itemId],slot);
    }
    case "takePot":{
      if(cmd.pitId!==firepitId)return reject("Unknown firepit");
      if(distance(pos,origin)>.98)return reject("Move closer to the pot");
      if(p.slots[4])return reject("Hands occupied");
      const itemId=fire.takePot(state.campfire);if(itemId===null)return reject("Pot no longer available");
      return receive(state,p,state.items[itemId],4);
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
    const item=state.items[p.slots[i]];if(!item)continue;
    const angle=p.motion.yaw+i*1.25,position=p.motion.position;
    let x=position.x+.48*Math.sin(angle),z=position.z+.48*Math.cos(angle);
    const d=Math.hypot(x,z),r=firepitRadius+.12;
    if(d<r){x=d>1e-6?x/d*r:r;z=d>1e-6?z/d*r:0;}
    Object.assign(item,{x,z,rotation:[item.rotation[0],angle,item.rotation[2]],burial:.025,location:{type:"ground"}});
    p.slots[i]=null;state.itemRevision++;
  }
  if(!p.transfer)delete state.players[id];
}
