import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout } from "../src/game/layout.js";
import { createWorld,createSession,joinPlayer,execute,restoreWorld,snapshot,persistentCheckpoint,layoutForWorld } from "../src/game/world.js";
import { changedItemIdsSince,itemsChanged } from "../src/game/item-index.js";
import { createMotion } from "../src/game/motor.js";
test("seeded checkpoints omit untouched items and reconstruct exact world state",()=>{
  const layout=generateLayout(0),state=createWorld(0,layout),p=joinPlayer(state,"explorer");
  const original=persistentCheckpoint(state);
  assert.equal(Object.keys(original.changes).length,0);
  assert(!Object.hasOwn(original,"items"));
  assert(JSON.stringify(original).length<JSON.stringify(snapshot(state)).length*.05);
  assert.equal(layoutForWorld(state),layout);
  const item=state.items["stick-0"];Object.assign(p.motion,createMotion(item.x,item.z,0));
  assert(execute(state,p.id,1,{type:"pickup",id:item.id}).ok);
  assert.deepEqual(changedItemIdsSince(state,0),[item.id]);
  const c=persistentCheckpoint(state);
  assert.deepEqual(Object.keys(c.changes),[item.id]);assert.equal(c.changes[item.id].location.type,"inventory");
  assert.deepEqual(restoreWorld(c),snapshot(state));
});
test("compact checkpoint preserves piles, cooked state and in-flight transfers across reload",()=>{
  const s=createSession(createWorld()),p=s.join("explorer"),state=s.state;
  const item=Object.values(state.items).find(i=>i.kind==="stick"&&i.id.includes(":")&&i.supportId==="ground");
  Object.assign(p.motion,createMotion(item.x,item.z,0));assert(s.command(p.id,1,{type:"pickup",id:item.id}).ok);
  Object.assign(p.motion,createMotion(23.6,-24,0));
  let accepted=false;
  for(let z=-40;z<40;z+=.5){
    Object.assign(p.motion,createMotion(23.6,z,0));
    if(s.command(p.id,p.lastSequence+1,{type:"drop",id:item.id,slot:0,point:{x:24.4,z,supportId:"ground"}}).ok){accepted=true;break;}
  }
  assert(accepted);const replica=createSession(restoreWorld(s.checkpoint()));
  for(let i=0;i<100;i++){s.tick();replica.tick();}
  assert.deepEqual(replica.snapshot(),s.snapshot());
  const mushroom=state.items["mushroom-0"];mushroom.cooked=true;
  mushroom.location={type:"ground",containerId:"pile:test"};itemsChanged(state,[mushroom.id]);
  const restored=restoreWorld(s.checkpoint());assert.deepEqual(restored.items[mushroom.id],mushroom);
  assert.deepEqual(restored.items[item.id],state.items[item.id]);
});
test("remote observers need not visit an item to preserve it; fuel keeps ticking",()=>{
  const s=createSession(createWorld()),p=s.join("explorer"),state=s.state;
  for(const item of Object.values(state.items).filter(i=>i.kind==="stick").slice(0,3)){
    item.location={type:"fuel",containerId:"campfire-0"};state.campfire.fuel.push({id:item.id,remaining:.01,exposure:0});itemsChanged(state,[item.id]);
  }
  state.campfire.lit=true;
  Object.assign(p.motion,createMotion(40,40,0));
  const save=s.checkpoint(),copy=createSession(restoreWorld(save));
  for(let i=0;i<240;i++){s.tick();copy.tick();}
  assert.deepEqual(s.snapshot(),copy.snapshot());
  assert.equal(state.campfire.fuel.length,0);assert(state.campfire.ember>0);
  assert.equal(state.items["stick-0"].location.type,"consumed");
});
