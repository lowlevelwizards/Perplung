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
  for(const f of Object.values(w.items).filter(i=>i.kind==="stick").slice(0,3)){f.location={type:"fuel",containerId:firepitId};w.campfire.fuel.push({id:f.id,remaining:1,exposure:0});}
  assert(take(w,a,item).ok);put(a,1,0,Math.PI/2);
  assert(!cmd(w,a,{type:"drop",slot:0,id:item.id,pitId:firepitId}).ok);
  assert(cmd(w,a,{type:"light",pitId:firepitId}).ok);
  assert(cmd(w,a,{type:"drop",slot:0,id:item.id,pitId:firepitId}).ok);
  ticks(s,60);assert.equal(item.location.type,"roast");
  const copy=createSession(restoreWorld(snapshot(w)));
  ticks(s,240);ticks(copy,240);assert.deepEqual(s.snapshot(),copy.snapshot());
  assert.equal(item.location.type,"ground");assert.equal(item.cooked,true);
  a.vitality.cap=88;a.vitality.current=70;assert(take(w,a,item).ok);assert(cmd(w,a,{type:"eatMushroom",id:item.id}).ok);
  assert.deepEqual(a.foodAction,{kind:"mushroom",id:item.id,hand:"R",startTick:w.tick});
  assert(!cmd(w,a,{type:"eatMushroom",id:item.id}).ok);assert.equal(item.location.type,"consumed");
});
test("soup reserves the third ingredient, protects the pot, and yields exactly four servings",()=>{
  const {w,a,b,s}=fixture(),pot=w.items["pot-0"];
  pot.location={type:"pot",containerId:firepitId};w.campfire.potId=pot.id;
  for(const f of Object.values(w.items).filter(i=>i.kind==="stick").slice(0,3)){f.location={type:"fuel",containerId:firepitId};w.campfire.fuel.push({id:f.id,remaining:1,exposure:0});}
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
    const diner=i%2?a:b;diner.vitality.current=60;assert(cmd(w,diner,{type:"serveSoup",pitId:firepitId}).ok);
    assert.deepEqual(diner.foodAction,{kind:"soup",id:null,hand:"R",startTick:w.tick});
    assert(!cmd(w,diner,{type:"serveSoup",pitId:firepitId}).ok);ticks(s,consumeTicks);
  }
  assert(!cmd(w,a,{type:"serveSoup",pitId:firepitId}).ok);assert.equal(w.campfire.servings,0);
  assert(cmd(w,a,{type:"takePot",pitId:firepitId}).ok);
});

test("four matching items stack; one or all can be tossed and a pile is recovered without duplication",async()=>{
  const {slotItems,pileMembers}=await import("../src/game/items.js");
  const {w,a,b,s}=fixture(),sticks=Object.values(w.items).filter(i=>i.kind==="stick").slice(0,5);
  for(const i of sticks)assert(take(w,a,i).ok);
  assert.equal(slotItems(w,a,0).length,4);assert.equal(slotItems(w,a,1).length,1);
  // The woodland layout may legitimately scatter other sticks here.
  // Isolate this four-item pile from naturally occurring items.
  const point=[{x:2.9,z:2.5},{x:2.9,z:-2.5},{x:-2.9,z:2.5},{x:-2.9,z:-2.5}]
    .find(p=>Object.values(w.items).every(i=>i.kind!=="stick"||i.location.type!=="ground"||Math.hypot(i.x-p.x,i.z-p.z)>.85));
  assert(point);put(a,point.x-.4,point.z);
  const single=cmd(w,a,{type:"drop",slot:0,id:a.slots[0],point});
  assert(single.ok);assert.equal(single.transfer.ids.length,1);assert.equal(slotItems(w,a,0).length,3);
  ticks(s,90);
  const bunch=cmd(w,a,{type:"drop",slot:0,id:a.slots[0],point,all:true});
  assert(bunch.ok);assert.equal(bunch.transfer.ids.length,3);assert.equal(a.slots[0],null);
  ticks(s,90);
  const ground=sticks.slice(0,4),group=ground[0].location.containerId;
  assert(group?.startsWith("pile:"));assert(ground.every(i=>i.location.type==="ground"&&i.location.containerId===group));
  assert.equal(pileMembers(w,ground[0]).length,4);
  assert.equal(new Set(ground.map(i=>i.x+","+i.z)).size,4);
  assert(ground.every(i=>Math.abs(i.rotation[1]-ground[0].rotation[1])<.26));
  put(b,ground[0].x,ground[0].z);put(a,ground[0].x,ground[0].z);
  const first=cmd(w,b,{type:"pickup",id:ground[0].id});
  assert(first.ok);assert.equal(first.ids.length,1);assert.equal(slotItems(w,b,0).length,1);
  const recovered=cmd(w,b,{type:"pickup",id:ground[1].id,all:true});
  assert(recovered.ok);assert.equal(recovered.ids.length,3);
  assert(!cmd(w,a,{type:"pickup",id:ground[1].id}).ok);
  assert.equal(slotItems(w,b,0).length,4);assert.equal(slotItems(w,a,1).length,1);
  assert.deepEqual(restoreWorld(snapshot(w)),snapshot(w));
  retirePlayer(w,b.id);assert(ground.every(i=>i.location.type==="ground"));
});

test("cooked and raw mushrooms stay separate; feeding a stack reserves every fitting item",async()=>{
  const {slotItems}=await import("../src/game/items.js");
  const {w,a,s}=fixture(),food=Object.values(w.items).filter(i=>i.kind==="mushroom");
  food[1].cooked=true;assert(take(w,a,food[0]).ok);assert(take(w,a,food[1]).ok);
  assert.equal(slotItems(w,a,0).length,1);assert.equal(slotItems(w,a,1).length,1);
  food[2].cooked=true;assert(take(w,a,food[2]).ok);
  assert.equal(slotItems(w,a,1).length,2);
  a.vitality.current=60;assert(cmd(w,a,{type:"eatMushroom",id:a.slots[1]}).ok);
  assert.equal(slotItems(w,a,1).length,1);assert(a.equipped);ticks(s,consumeTicks+1);
  const sticks=Object.values(w.items).filter(i=>i.kind==="stick").slice(0,3);
  for(const i of sticks)assert(take(w,a,i).ok);
  put(a,1,0,Math.PI/2);const slot=a.selected;
  assert.equal(slotItems(w,a,slot).length,3);
  const result=cmd(w,a,{type:"drop",id:a.slots[slot],slot,pitId:firepitId,all:true});
  assert(result.ok);assert.equal(result.transfer.ids.length,3);ticks(s,90);
  assert.equal(slotItems(w,a,slot).length,0);assert.equal(w.campfire.fuel.length,3);
});

test("holding a pile collects into all available slots, without overfilling or losing remainder",async()=>{
  const {slotItems,pileMembers}=await import("../src/game/items.js");
  const {w,a,b,s}=fixture(),sticks=Object.values(w.items).filter(i=>i.kind==="stick").slice(0,8);
  for(const item of sticks)assert(take(w,a,item).ok);
  put(a,2.5,2.5);const point={x:3,z:2.5};
  for(let slot=0;slot<2;slot++){
    assert(cmd(w,a,{type:"drop",id:a.slots[slot],slot,all:true,point}).ok);ticks(s,80);
  }
  assert.equal(pileMembers(w,sticks[0]).length,8);
  put(b,sticks[0].x,sticks[0].z);
  const all=cmd(w,b,{type:"pickup",id:sticks[0].id,all:true});
  assert.equal(all.ids.length,8);assert.equal(slotItems(w,b,0).length,4);assert.equal(slotItems(w,b,1).length,4);
  put(b,2.5,2.5);
  for(let slot=0;slot<2;slot++){
    assert(cmd(w,b,{type:"drop",id:b.slots[slot],slot,all:true,point}).ok);ticks(s,80);
  }
  const stones=Object.values(w.items).filter(i=>i.kind==="stone").slice(0,12);
  for(const item of stones)assert(take(w,a,item).ok);
  const extra=Object.values(w.items).filter(i=>i.kind==="stick"&&!sticks.includes(i)).slice(0,3);
  for(const i of extra)assert(take(w,a,i).ok);
  put(a,sticks[0].x,sticks[0].z);
  const partial=cmd(w,a,{type:"pickup",id:sticks[0].id,all:true});
  assert(partial.ok);assert.equal(partial.ids.length,1);assert.equal(sticks.filter(i=>i.location.type==="ground").length,7);
  assert.equal(slotItems(w,a,3).length,4);
});


test("a whole fuel stack accepts capacity at contact and bounces overflow without duplicating items",()=>{
  const {w,a,s}=fixture();
  const sticks=Object.values(w.items).filter(i=>i.kind==="stick");
  for(const i of sticks.slice(0,3)){i.location={type:"fuel",containerId:firepitId};w.campfire.fuel.push({id:i.id,remaining:1,exposure:0});}
  const batch=sticks.slice(3,7);for(const i of batch)assert(take(w,a,i).ok);
  put(a,1,0,Math.PI/2);
  const r=cmd(w,a,{type:"drop",slot:a.selected,id:a.slots[a.selected],pitId:firepitId,all:true});
  assert(r.ok);assert.deepEqual(r.transfer.pitItems.map(e=>e.destination),["fuel","fuel","bounce","bounce"]);
  const copy=createSession(restoreWorld(snapshot(w)));
  while(w.tick<r.transfer.impactTick){s.tick();copy.tick();}
  assert(w.campfire.fuel.length===5&&a.transfer.impacted);
  assert(batch.slice(0,2).every(i=>i.location.type==="fuel"));
  assert(batch.slice(2).every(i=>i.location.type==="transfer"));
  while(a.transfer){s.tick();copy.tick();}
  assert.deepEqual(snapshot(w),copy.snapshot());
  assert(batch.slice(2).every(i=>i.location.type==="ground"&&Math.hypot(i.x,i.z)>1));
  assert.notEqual(batch[2].x+","+batch[2].z,batch[3].x+","+batch[3].z);
  assert(a.slots.every(id=>id===null));
});
test("three mushrooms can fill a pot in one toss; extra and rejected items rebound",()=>{
  const {w,a,s}=fixture(),pot=w.items["pot-0"];
  pot.location={type:"pot",containerId:firepitId};w.campfire.potId=pot.id;
  const raw=Object.values(w.items).filter(i=>i.kind==="mushroom").slice(0,4);
  for(const i of raw)assert(take(w,a,i).ok);
  put(a,1,0,Math.PI/2);
  const r=cmd(w,a,{type:"drop",slot:a.selected,id:a.slots[a.selected],pitId:firepitId,all:true});
  assert(r.ok);assert.deepEqual(r.transfer.pitItems.map(e=>e.destination),["soup","soup","soup","bounce"]);
  while(a.transfer)s.tick();
  assert.equal(w.campfire.ingredients,3);assert(raw.slice(0,3).every(i=>i.location.type==="consumed"));
  assert(raw[3].location.type==="ground"&&Math.hypot(raw[3].x,raw[3].z)>1);
  const stone=w.items["stone-0"];assert(take(w,a,stone).ok);put(a,1,0,Math.PI/2);
  assert(!cmd(w,a,{type:"drop",slot:a.selected,id:stone.id,pitId:firepitId}).ok);
  assert(cmd(w,a,{type:"drop",slot:a.selected,id:stone.id,pitId:firepitId,allowReject:true}).ok);
  while(a.transfer)s.tick();
  assert(stone.location.type==="ground"&&Math.hypot(stone.x,stone.z)>1);
  assert.equal(w.campfire.ingredients,3);
});
test("simultaneous stack throws reserve exact capacity and rejected hot-coal mushrooms bounce",()=>{
  const {w,a,b,s}=fixture(),sticks=Object.values(w.items).filter(i=>i.kind==="stick");
  for(const i of sticks.slice(0,4)){i.location={type:"fuel",containerId:firepitId};w.campfire.fuel.push({id:i.id,remaining:1,exposure:0});}
  for(const i of sticks.slice(4,6))assert(take(w,a,i).ok);
  for(const i of sticks.slice(6,8))assert(take(w,b,i).ok);
  put(a,1,0,Math.PI/2);put(b,-1,0,-Math.PI/2);
  const r1=cmd(w,a,{type:"drop",slot:a.selected,id:a.slots[a.selected],pitId:firepitId,all:true});
  const r2=cmd(w,b,{type:"drop",slot:b.selected,id:b.slots[b.selected],pitId:firepitId,all:true});
  assert(r1.ok&&r2.ok);assert.deepEqual(r1.transfer.pitItems.map(e=>e.destination),["fuel","bounce"]);
  assert(r2.transfer.pitItems.every(e=>e.destination==="bounce"));
  while(a.transfer||b.transfer)s.tick();assert.equal(w.campfire.fuel.length,5);
  w.campfire.ember=1;w.campfire.lit=false;
  const raw=w.items["mushroom-0"];assert(take(w,a,raw).ok);put(a,1,0,Math.PI/2);
  assert(cmd(w,a,{type:"drop",slot:a.selected,id:raw.id,pitId:firepitId,allowReject:true}).ok);
  while(a.transfer)s.tick();assert.equal(raw.location.type,"ground");assert.equal(w.campfire.roasts.length,0);
});
