import test from "node:test";
import assert from "node:assert/strict";
import { createWorld,createSession,joinPlayer,execute,setInput,snapshot,restoreWorld,disconnectPlayer,retirePlayer } from "../src/game/world.js";
import { consumeTicks } from "../src/game/actions.js";
import { createMotion } from "../src/game/motor.js";
import { generateLayout,firepitId } from "../src/game/layout.js";

const fixture=()=>{const w=createWorld(),a=joinPlayer(w,"a"),b=joinPlayer(w,"b");return {w,a,b,s:createSession(w)};};
const put=(p,x,z,yaw=0)=>Object.assign(p.motion,createMotion(x,z,yaw));
const cmd=(w,p,command)=>execute(w,p.id,p.lastSequence+1,command);
const take=(w,p,item)=>{put(p,item.x,item.z);return cmd(w,p,{type:"pickup",id:item.id});};
const ticks=(s,n)=>{for(let i=0;i<n;i++)s.tick();};
test("stable versioned layouts and distinct seeds",()=>{
  assert.deepEqual(generateLayout(0),generateLayout(0));
  assert.notDeepEqual(generateLayout(0).items,generateLayout(1).items);
  const w=createWorld(),ids=Object.keys(w.items);assert.equal(ids.length,new Set(ids).size);assert.equal(w.items["pot-0"].x,-2.25);
});
test("only one player can take an item; reach, sequence and ownership are validated",()=>{
  const {w,a,b}=fixture(),item=w.items["stick-0"];
  put(a,20,20);assert(!cmd(w,a,{type:"pickup",id:item.id}).ok);
  put(b,item.x,item.z);assert(take(w,a,item).ok);assert(!cmd(w,b,{type:"pickup",id:item.id}).ok);
  assert(!execute(w,a.id,a.lastSequence,{type:"select",slot:1}).ok);
  assert(!cmd(w,b,{type:"drop",slot:0,id:item.id,point:{x:3,z:3}}).ok);
});
test("timed transfers survive snapshots and do not depend on a camera or render loop",()=>{
  const {w,a,s}=fixture(),stick=w.items["stick-0"];assert(take(w,a,stick).ok);
  put(a,1,0,-Math.PI/2);const r=cmd(w,a,{type:"drop",id:stick.id,slot:0,pitId:firepitId});
  assert(r.ok);assert.equal(stick.location.type,"transfer");assert.equal(a.slots[0],null);
  const copy=createSession(restoreWorld(snapshot(w)));ticks(s,100);ticks(copy,100);
  assert.deepEqual(s.snapshot(),copy.snapshot());assert.equal(stick.location.type,"fuel");assert.equal(w.campfire.fuel[0].id,stick.id);
  assert(cmd(w,a,{type:"takeFuel",pitId:firepitId}).ok);assert.equal(a.slots[0],stick.id);
});
test("pot needs two hands, nearby facing and one reservation; leave returns items",()=>{
  const {w,a,b,s}=fixture(),pot=w.items["pot-0"];
  assert(take(w,a,pot).ok);assert.equal(a.slots[4],pot.id);
  put(a,1,0,-Math.PI/2);assert(!cmd(w,a,{type:"drop",id:pot.id,slot:4,pitId:firepitId}).ok);
  put(a,1,0,Math.PI/2);assert(!cmd(w,a,{type:"drop",id:pot.id,slot:4,pitId:"wrong"}).ok);assert(cmd(w,a,{type:"drop",id:pot.id,slot:4,pitId:firepitId}).ok);
  // Demonstrate competing pot reservations using a second authored fixture.
  w.items["pot-1"]={...pot,id:"pot-1",location:{type:"ground"}};assert(take(w,b,w.items["pot-1"]).ok);
  put(b,-1,0,-Math.PI/2);assert(!cmd(w,b,{type:"drop",id:"pot-1",slot:4,pitId:firepitId}).ok);
  disconnectPlayer(w,b.id);assert(!cmd(w,b,{type:"takePot",pitId:firepitId}).ok);
  retirePlayer(w,b.id);assert.equal(w.items["pot-1"].location.type,"ground");assert(!w.players.b);
  ticks(s,100);assert.equal(w.campfire.potId,pot.id);assert.equal(pot.location.containerId,firepitId);
  put(a,.8,0,-Math.PI/2);assert(cmd(w,a,{type:"takePot",pitId:firepitId}).ok);assert.equal(a.slots[4],pot.id);
});
test("same fixed ticks and inputs reproduce movement; disconnected input expires",()=>{
  const {w,a,s}=fixture();
  for(let i=0;i<60;i++){if(i%8===0)setInput(w,a.id,{x:.8,z:-.6});s.tick();}
  const replica=createSession(restoreWorld(snapshot(w)));
  for(let i=0;i<120;i++){
    if(i%8===0){s.input(a.id,{x:-1,z:0});replica.input(a.id,{x:-1,z:0});}
    s.tick();replica.tick();
  }
  assert.deepEqual(s.snapshot(),replica.snapshot());
  disconnectPlayer(w,a.id);ticks(s,120);assert(!a.motion.walking);
  assert(!setInput(w,a.id,{x:1,z:0}));assert.equal(a.motion.lastSpeed,0);
});

test("roasting returns the same mushroom, cooked after three seconds, then can be eaten once",()=>{
  const {w,a,s}=fixture(),item=w.items["mushroom-0"];
  for(let i=0;i<3;i++){const f=w.items["stick-"+i];f.location={type:"fuel",containerId:firepitId};w.campfire.fuel.push({id:f.id,remaining:1,exposure:0});}
  assert(take(w,a,item).ok);put(a,1,0,Math.PI/2);
  assert(!cmd(w,a,{type:"drop",slot:0,id:item.id,pitId:firepitId}).ok);
  assert(cmd(w,a,{type:"light",pitId:firepitId}).ok);
  assert(cmd(w,a,{type:"drop",slot:0,id:item.id,pitId:firepitId}).ok);
  ticks(s,60);assert.equal(item.location.type,"roast");
  const copy=createSession(restoreWorld(snapshot(w)));
  ticks(s,240);ticks(copy,240);assert.deepEqual(s.snapshot(),copy.snapshot());
  assert.equal(item.location.type,"ground");assert.equal(item.cooked,true);
  assert(take(w,a,item).ok);assert(cmd(w,a,{type:"eatMushroom",id:item.id}).ok);
  assert.deepEqual(a.foodAction,{kind:"mushroom",id:item.id,startTick:w.tick});
  assert(!cmd(w,a,{type:"eatMushroom",id:item.id}).ok);assert.equal(item.location.type,"consumed");
});
test("soup reserves the third ingredient, protects the pot, and yields exactly four servings",()=>{
  const {w,a,b,s}=fixture(),pot=w.items["pot-0"];
  pot.location={type:"pot",containerId:firepitId};w.campfire.potId=pot.id;
  for(let i=0;i<3;i++){const f=w.items["stick-"+i];f.location={type:"fuel",containerId:firepitId};w.campfire.fuel.push({id:f.id,remaining:1,exposure:0});}
  for(let i=0;i<2;i++){
    const item=w.items["mushroom-"+i];assert(take(w,a,item).ok);put(a,1,0,Math.PI/2);
    assert(cmd(w,a,{type:"drop",id:item.id,slot:0,pitId:firepitId}).ok);ticks(s,60);
  }
  assert.equal(w.campfire.ingredients,2);
  assert(!cmd(w,a,{type:"stirSoup",pitId:firepitId}).ok);
  const third=w.items["mushroom-2"],fourth=w.items["mushroom-3"];assert(take(w,a,third).ok);assert(take(w,b,fourth).ok);
  put(a,.9,0,Math.PI/2);put(b,-.9,0,-Math.PI/2);
  assert(cmd(w,a,{type:"drop",id:third.id,slot:0,pitId:firepitId}).ok);
  assert(!cmd(w,b,{type:"drop",id:fourth.id,slot:0,pitId:firepitId}).ok);
  assert(!cmd(w,b,{type:"takePot",pitId:firepitId}).ok);
  ticks(s,60);assert.equal(w.campfire.ingredients,3);
  assert(!cmd(w,a,{type:"stirSoup",pitId:firepitId}).ok);
  assert(cmd(w,a,{type:"light",pitId:firepitId}).ok);
  assert(cmd(w,a,{type:"stirSoup",pitId:firepitId}).ok);
  assert(!cmd(w,a,{type:"stirSoup",pitId:firepitId}).ok);
  assert(!cmd(w,a,{type:"serveSoup",pitId:firepitId}).ok);
  ticks(s,60);assert.equal(w.campfire.servings,4);assert.equal(w.campfire.ingredients,0);
  assert(cmd(w,b,{type:"select",slot:0}).ok); // deselect held mushroom
  for(let i=0;i<4;i++){
    const diner=i%2?a:b;assert(cmd(w,diner,{type:"serveSoup",pitId:firepitId}).ok);
    assert.deepEqual(diner.foodAction,{kind:"soup",id:null,startTick:w.tick});
    assert(!cmd(w,diner,{type:"serveSoup",pitId:firepitId}).ok);ticks(s,consumeTicks);
  }
  assert(!cmd(w,a,{type:"serveSoup",pitId:firepitId}).ok);assert.equal(w.campfire.servings,0);
  assert(cmd(w,a,{type:"takePot",pitId:firepitId}).ok);
});
