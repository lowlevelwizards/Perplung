import {pointSpace,forestSpace} from "../src/game/spaces.js";
import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout,surfaceAt} from "../src/game/layout.js";
import {createWorld,joinPlayer,execute,persistentCheckpoint,restoreWorld,tickRate} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {renewableSources,advanceResourceGrowth,scheduleResourceGrowth,renewalRules} from "../src/game/forage-growth.js";
import {itemIndex,itemsChanged,resourceSource} from "../src/game/item-index.js";
import {renewableGroup,basketLootKinds} from "../src/game/catalog.js";
import {craftGround} from "../src/game/crafting.js";
import {fishingHabitat} from "../src/game/fishing.js";
import {mirrorState} from "../src/network/online-client.js";
const layout=generateLayout(0),sources=renewableSources(layout).sources;
const move=(p,i)=>Object.assign(p.motion,createMotion(i.x,i.z));
const command=(w,p,c)=>execute(w,p.id,p.lastSequence+1,c);
const afar=p=>move(p,{x:99,z:99});
function runDue(w,id){
  const due=w.resourceGrowth[id].due;assert(due!=null);
  w.tick=Math.max(w.tick+tickRate,due);
  for(let i=0;i<90;i++){advanceResourceGrowth(w,layout);if(w.resourceGrowth[id]?.due!==due)return;w.tick+=tickRate;}
  assert.fail("due source never evaluated: "+id);
}
function groundFamily(w,source){return itemIndex(w).resourceFamily(source).filter(i=>i.location.type==="ground"&&!i.location.containerId);}
test("depletion schedules a real source; watched locations wait and held items do not disappear",()=>{
  for(const k of ["stick","stone","mushroom","branch","forkedStick"]){
    const w=createWorld(0,layout),p=joinPlayer(w,"explorer"),s=[...sources.values()].find(s=>s.template.kind===k&&s.template.supportId==="ground"),i=w.items[s.id];
    move(p,i);assert(command(w,p,{type:"pickup",id:i.id}).ok);
    const due=w.resourceGrowth[s.id].due,limits=renewalRules[s.group];
    assert(due>=limits[0]*tickRate&&due<=limits[1]*tickRate);
    runDue(w,s.id);assert(w.resourceGrowth[s.id].due>due);assert.equal(groundFamily(w,s.id).length,0);
    afar(p);runDue(w,s.id);
    const fresh=groundFamily(w,s.id)[0];assert(fresh,k+" failed to renew");assert.notEqual(fresh.id,i.id);
    assert.equal(i.location.type,"inventory");assert.equal(fresh.kind,k);assert.equal(fresh.color,i.color);
    assert(Math.hypot(fresh.x-s.template.x,fresh.z-s.template.z)<4.5);
    const copy=restoreWorld(persistentCheckpoint(w));assert.deepEqual(copy.items,w.items);assert.deepEqual(copy.resourceGrowth,w.resourceGrowth);
  }
});
test("a hoarded source has a finite family while a consumed member can be reused",()=>{
  const w=createWorld(0,layout),p=joinPlayer(w,"p"),s=[...sources.values()].find(s=>s.template.kind==="stone"),original=w.items[s.id];afar(p);
  // Move each harvested identity to a pack without destroying it.
  for(let cycle=0;cycle<3;cycle++){
    const i=groundFamily(w,s.id)[0];assert(i);
    scheduleResourceGrowth(w,i,layout);i.location={type:"inventory",playerId:p.id,slot:0};itemsChanged(w,[i.id]);runDue(w,s.id);
  }
  assert.equal(itemIndex(w).resourceFamily(s.id).filter(i=>i.location.type!=="consumed").length,3);
  assert.equal(groundFamily(w,s.id).length,0);
  original.location={type:"consumed"};itemsChanged(w,[original.id]);runDue(w,s.id);
  assert.equal(groundFamily(w,s.id)[0].id,original.id);assert(original.renewalCycle>0);
  assert.equal(itemIndex(w).resourceFamily(s.id).length,3);
});
test("direct ground crafting depletes a source; reused materials can craft again with independent identity",()=>{
  const w=createWorld(0,layout),s=[...sources.values()].find(s=>s.template.kind==="stick"),stick=w.items[s.id];
  const craft=()=>{
    Object.assign(stick,{x:-2.26,z:-1.4,surfaceY:surfaceAt(-2.26,-1.4).y,supportId:"ground",location:{type:"ground"}});
    const cloth=w.items["test-cloth"]={id:"test-cloth",kind:"cloth",x:-2.43,z:-1.45,surfaceY:surfaceAt(-2.43,-1.45).y,supportId:"ground",scale:[.24,.24,.24],rotation:[0,0,0],burial:.025,location:{type:"ground"}};
    itemsChanged(w,[stick.id,cloth.id]);return craftGround(w,[stick.id,cloth.id],layout.solidHulls);
  };
  const first=craft();assert(first);w.tick=60;advanceResourceGrowth(w,layout);assert(w.resourceGrowth[s.id].due);
  runDue(w,s.id);assert.equal(stick.location.type,"ground");assert(stick.renewalCycle);
  const second=craft();assert(second);assert.notEqual(first.id,second.id);assert.equal(w.items[first.id],first);
});
test("an empty basket quietly refills and closes; deposited player items are never overwritten",()=>{
  const w=createWorld(0,layout),p=joinPlayer(w,"p"),basket=Object.values(w.items).find(i=>i.kind==="basket");
  move(p,basket);const open=command(w,p,{type:"pickup",id:basket.id});assert(open.ok);const old=w.items[open.id];
  w.tick=60;advanceResourceGrowth(w,layout);assert(w.resourceGrowth[basket.id].due);
  runDue(w,basket.id);assert.equal(basket.location.type,"consumed");
  afar(p);runDue(w,basket.id);assert.equal(basket.location.type,"ground");
  const stored=itemIndex(w).members(basket.id)[0];assert(stored&&basketLootKinds.includes(stored.kind));assert.notEqual(stored.id,old.id);assert.equal(old.location.type,"ground");
  const save=restoreWorld(persistentCheckpoint(w));assert.deepEqual(save.items,w.items);
  move(p,basket);const find=command(w,p,{type:"pickup",id:basket.id});assert(find.ok&&find.id===stored.id);
  move(p,stored);const pick=command(w,p,{type:"pickup",id:stored.id});assert(pick.ok);
  move(p,basket);assert(command(w,p,{type:"storeBasket",basketId:basket.id+":open",id:stored.id,slot:pick.slot}).ok);
  w.tick+=600*tickRate;afar(p);advanceResourceGrowth(w,layout);
  assert.equal(basket.location.type,"ground");assert.equal(itemIndex(w).members(basket.id)[0].id,stored.id);
});
test("previously empty brambles can grow, but the total crop and same-source count remain bounded",()=>{
  const w=createWorld(0,layout);let initial=0,dormant=[...sources.values()].filter(s=>s.dormant);
  for(const s of sources.values())if(s.group==="berry"&&!s.dormant)initial++;
  assert(dormant.length);
  for(let t=60;t<=600*tickRate;t+=60){w.tick=t;advanceResourceGrowth(w,layout);}
  const berries=itemIndex(w).kind("berry").filter(i=>i.location.type==="ground");
  assert(berries.length>initial&&berries.length<=Math.ceil(initial*1.15)+1);
  assert(berries.some(b=>dormant.some(s=>resourceSource(b.id)===s.id)));
  for(const s of dormant)assert(groundFamily(w,s.id).length<=1);
});
test("four depleted seeded forests refill at least 94% of each original loose-resource family without accumulating identities",()=>{
  for(const seed of [0,7,42,123]){
    const l=seed===0?layout:generateLayout(seed),w=createWorld(seed,l),catalog=renewableSources(l),count0=Object.keys(w.items).length;
    const ids=[];for(const i of Object.values(w.items))if(renewableGroup(i.kind)&&i.kind!=="berry"&&pointSpace(i)===forestSpace){i.location={type:"consumed"};ids.push(i.id);}itemsChanged(w,ids);
    for(let t=60;t<=600*tickRate;t+=60){w.tick=t;advanceResourceGrowth(w,l);}
    for(const group of ["wood","stone","mushroom"]){
      const n=Object.values(w.items).filter(i=>renewableGroup(i.kind)===group&&i.location.type==="ground"&&pointSpace(i)===forestSpace).length;
      assert(n>=catalog.totals.get(group)*.94,seed+" "+group+" "+n);assert(n<=catalog.totals.get(group));
    }
    assert(Object.keys(w.items).length<=count0+6);
  }
});
test("legacy berry timers migrate and replicated new loose objects retain appearance",()=>{
  const w=createWorld(0,layout),p=joinPlayer(w,"p"),berry=Object.values(w.items).find(i=>i.kind==="berry");move(p,berry);assert(command(w,p,{type:"pickup",id:berry.id}).ok);
  const old=persistentCheckpoint(w),job=old.resourceGrowth[berry.id];old.version=81;old.berryGrowth={[berry.id]:job};delete old.resourceGrowth;
  const migrated=restoreWorld(old);assert.equal(migrated.resourceGrowth[berry.id].due,job.due);
  const server=createWorld(0,layout),actor=joinPlayer(server,"a"),stick=Object.values(server.items).find(i=>i.kind==="stick");move(actor,stick);assert(command(server,actor,{type:"pickup",id:stick.id}).ok);afar(actor);runDue(server,stick.id);
  const fresh=groundFamily(server,stick.id)[0];assert(fresh);
  const row={...fresh,yaw:fresh.rotation[1],location:"ground",playerId:"",containerId:"",slot:-1,cooked:false,spec:JSON.stringify({scale:fresh.scale,rotation:fresh.rotation,color:fresh.color,lean:fresh.lean})};
  const mirror=createWorld(0,layout);mirrorState(mirror,{tick:server.tick,itemRevision:server.itemRevision,players:new Map(),items:new Map([[fresh.id,row]]),roasts:[],fuel:[],lit:false,ember:0,potId:"",potYaw:0,ingredients:0,servings:0,stirUntil:0},"observer");
  assert.equal(mirror.items[fresh.id].color,fresh.color);assert.deepEqual(mirror.items[fresh.id].scale,fresh.scale);assert.equal(mirror.items[fresh.id].renewalCycle,fresh.renewalCycle);
});
test("casts at different depths within the same reach cannot change its capacity",()=>{
  const reaches=new Map();
  for(let z=-13;z<44;z+=.4)for(let x=3;x<23;x+=.4){const h=fishingHabitat({x,z});if(!h)continue;
    if(reaches.has(h.key))assert.equal(h.capacity,reaches.get(h.key));else reaches.set(h.key,h.capacity);}
  assert(reaches.size>=7);
});

for(const id of ["cave:mushroom:1","hollow:mushroom:1"])test(id+" renews through the shared bounded queue with underground contacts",()=>{
  const w=createWorld(0,layout),p=joinPlayer(w,"forager"),source=w.items[id];
  assert(source&&sources.get(source.id).cave);
  assert(!sources.has("cave:stone:0")&&!sources.has("cave:relic"));
  move(p,source);assert(command(w,p,{type:"pickup",id:source.id}).ok);
  runDue(w,source.id);assert.equal(groundFamily(w,source.id).length,0);
  move(p,{x:0,z:0});runDue(w,source.id);
  const fresh=groundFamily(w,source.id)[0];assert(fresh&&fresh.id!==source.id);
  assert.equal(pointSpace(fresh),pointSpace(source));assert(Math.hypot(fresh.x-source.x,fresh.z-source.z)<.4);
  assert.equal(source.location.type,"inventory");
  assert.deepEqual(restoreWorld(persistentCheckpoint(w)).items,w.items);
});
