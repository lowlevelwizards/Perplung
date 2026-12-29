import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,surfaceAt} from "../src/game/layout.js";
import {createWorld,createSession,joinPlayer,advanceWorld,execute,persistentCheckpoint,restoreWorld,layoutForWorld,tickRate} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {berryGrowthSeconds,berrySource} from "../src/game/forage-growth.js";
import {isBlackberryBush} from "../src/environment/foliage-shape.js";
import {mirrorState} from "../src/network/online-client.js";

const move=(p,item)=>Object.assign(p.motion,createMotion(item.x,item.z));
const command=(w,p,c)=>execute(w,p.id,p.lastSequence+1,c);
const fastForward=(w,source)=>{
  const due=w.resourceGrowth[source].due;for(const p of Object.values(w.players))move(p,{x:99,z:99});w.tick=Math.ceil(due/tickRate)*tickRate-1;advanceWorld(w);
};

test("blackberry yields remain sparse and at most three visible fruits per bush",()=>{
  for(const seed of [0,1,9,17]){
    const l=generateLayout(seed),counts=new Map();
    for(const b of [...l.placements.berry,...l.placements.unripeBerry])counts.set(b.supportId,(counts.get(b.supportId)??0)+1);
    assert([...counts.values()].every(n=>n>=1&&n<=3));
    assert(l.bushes.length-counts.size+[...counts.values()].filter(n=>n===1).length>l.bushes.length*.85);
    assert(l.placements.berry.length>8);
    const berryBushes=l.bushes.filter(isBlackberryBush),shrubs=l.bushes.filter(b=>!isBlackberryBush(b));
    assert(berryBushes.length>0&&shrubs.length>0);
    const fruitSupports=new Set(berryBushes.map(b=>b.supportId));
    assert([...counts.keys()].every(id=>fruitSupports.has(id)));
    assert(Math.min(...berryBushes.map(b=>b.width))>Math.max(...shrubs.map(b=>b.width)));
  }
});
test("harvesting schedules renewal; a held fruit is never duplicated or removed",()=>{
  const w=createWorld(),p=joinPlayer(w,"p"),b=Object.values(w.items).find(i=>i.kind==="berry"),source=b.id;
  move(p,b);assert(command(w,p,{type:"pickup",id:source}).ok);
  assert(w.resourceGrowth[source].due>=berryGrowthSeconds[0]*tickRate);
  assert(w.resourceGrowth[source].due<=berryGrowthSeconds[1]*tickRate);
  const copy=restoreWorld(persistentCheckpoint(w));assert.deepEqual(copy.resourceGrowth,w.resourceGrowth);
  w.tick=w.resourceGrowth[source].due-2;advanceWorld(w);
  assert.equal(Object.values(w.items).filter(i=>berrySource(i.id)===source).length,1);
  fastForward(w,source);fastForward(copy,source);
  assert.deepEqual(copy.items,w.items);
  const fresh=Object.values(w.items).find(i=>i.id!==source&&berrySource(i.id)===source);
  assert(fresh&&fresh.supportId.startsWith("bush:")&&fresh.location.type==="ground");
  assert.equal(w.items[source].location.type,"inventory");assert.equal(p.slots[0],source);
  assert(w.resourceGrowth[source].active===fresh.id);assert.equal(Object.values(w.items).filter(i=>berrySource(i.id)===source&&i.location.type==="ground").length,1);
  const saved=restoreWorld(persistentCheckpoint(w));assert.deepEqual(saved.items,w.items);
  move(p,fresh);assert(command(w,p,{type:"pickup",id:fresh.id}).ok);
  assert(w.resourceGrowth[source]);
});
test("an eaten fruit can be reused at its original branch; no endless identity churn",()=>{
  const w=createWorld(),p=joinPlayer(w,"p"),b=Object.values(w.items).find(i=>i.kind==="berry"),source=b.id,template=layoutForWorld(w).items.find(i=>i.id===source);
  move(p,b);assert(command(w,p,{type:"pickup",id:source}).ok);
  p.vitality.current=50;assert(command(w,p,{type:"eatFood",id:source}).ok);
  assert.equal(b.location.type,"consumed");
  fastForward(w,source);assert.equal(b.location.type,"ground");assert.equal(b.x,template.x);assert.equal(b.z,template.z);assert.equal(b.surfaceY,template.surfaceY);
  assert.equal(Object.values(w.items).filter(i=>berrySource(i.id)===source).length,1);
});
test("new authoritative fruit identity can be mirrored by a connected client",()=>{
  const world=createWorld(),server=restoreWorld(persistentCheckpoint(world)),p=joinPlayer(server,"p"),b=Object.values(server.items).find(i=>i.kind==="berry");
  move(p,b);assert(command(server,p,{type:"pickup",id:b.id}).ok);fastForward(server,b.id);
  const dynamic=Object.values(server.items).find(i=>i.id!==b.id&&berrySource(i.id)===b.id);
  const row=i=>({kind:i.kind,location:i.location.type,playerId:i.location.playerId??"",containerId:"",slot:i.location.slot??-1,x:i.x,z:i.z,burial:i.burial,surfaceY:i.surfaceY,supportId:i.supportId,yaw:i.rotation[1],cooked:false});
  mirrorState(world,{tick:server.tick,itemRevision:server.itemRevision,players:new Map(),items:new Map([[b.id,row(b)],[dynamic.id,row(dynamic)]]),roasts:[],fuel:[],lit:false,ember:0,potId:"",potYaw:0,ingredients:0,servings:0,stirUntil:0},"observer");
  assert.deepEqual(world.items[dynamic.id].location,dynamic.location);assert.deepEqual(world.items[dynamic.id].scale,dynamic.scale);
  assert.equal(world.items[dynamic.id].supportId,dynamic.supportId);
});
