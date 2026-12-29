import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,joinPlayer,execute,advanceWorld,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {birdHabitat,birdSample,birdRules} from "../src/game/wildlife/bird.js";
import {featherOpportunity,shedFeather,featherRules,advanceFeatherFalls} from "../src/game/wildlife/feathers.js";
import {featherKinds,featherStyles,dynamicCraftItem} from "../src/game/catalog.js";
import {resolveItemSurface} from "../src/game/item-surfaces.js";
import {changedItemIdsSince} from "../src/game/item-index.js";
import {sameItem} from "../src/game/items.js";
import {featherGeometry} from "../src/objects/feathers.js";
const layout=generateLayout(0),habitat=birdHabitat(layout);
const birds=w=>Object.values(w.wildlife).filter(f=>f.species==="bird");
function attempt(w,f){
  w.tick=14400;f.calmUntil=0;f.shedUntil=0;f.serial+=1;
  for(const i of [f.node,...f.groundNodes,...f.airNodes]){
    f.node=i;f.action={kind:"preen",from:i,to:i,startTick:w.tick-72,endTick:w.tick+28};
    const p=birdSample(f,w.tick),item=shedFeather(w,f,{x:p.x,y:p.y+f.size*.56,z:p.z},habitat,()=>.04);
    if(item)return item;
  }
  return null;
}
test("all three birds shed a distinct, grounded collectible through the revision journal",()=>{
  const w=createWorld(0,layout),revision=w.itemRevision,seen=new Set();
  for(const f of birds(w).slice(0,3)){
    const item=attempt(w,f);assert(item,f.variant);seen.add(item.kind);
    assert(dynamicCraftItem(item.kind));
    assert.equal(resolveItemSurface(habitat.hulls,item,item.kind)?.surfaceY,item.surfaceY);
    assert.equal(item.location.type,"ground");
    assert(item.popFrom.y>item.surfaceY);
    assert(f.shedUntil>w.tick);
    assert.equal(shedFeather(w,f,item.popFrom,habitat,()=>0),null);
  }
  assert.deepEqual([...seen].sort(),[...featherKinds].sort());
  assert.equal(changedItemIdsSince(w,revision).length,3);
  const saved=restoreWorld(persistentCheckpoint(w));
  assert.deepEqual(saved.featherFalls,w.featherFalls);
  for(const f of birds(w))assert.equal(saved.wildlife[f.id].shedUntil,f.shedUntil);
  for(const i of Object.values(w.items).filter(i=>featherKinds.includes(i.kind)))assert.deepEqual(saved.items[i.id],i);
});
test("feather pickup and dropping use regular ownership and matching species stacks",()=>{
  const w=createWorld(0,layout),f=birds(w)[0],item=attempt(w,f);assert(item);
  const a=joinPlayer(w,"a"),b=joinPlayer(w,"b");
  a.motion=createMotion(item.x,item.z);b.motion=createMotion(item.x,item.z);
  assert(!execute(w,a.id,1,{type:"pickup",id:item.id}).ok);
  w.tick=item.settlesAt;const revision=w.itemRevision;advanceFeatherFalls(w);
  assert.deepEqual(w.featherFalls,[]);assert.deepEqual(changedItemIdsSince(w,revision),[item.id]);
  const pick=execute(w,a.id,2,{type:"pickup",id:item.id});assert(pick.ok,pick.reason);
  assert(!execute(w,b.id,1,{type:"pickup",id:item.id}).ok);
  assert(sameItem(item,{...item,id:"another"}));assert(!sameItem(item,{...item,kind:"blackbirdFeather"}));
  const result=execute(w,a.id,3,{type:"drop",id:item.id,slot:pick.slot,point:{x:item.x,z:item.z,supportId:"ground"}});assert(result.ok,result.reason);
  for(let t=0;t<120;t++)advanceWorld(w);
  assert.equal(item.location.type,"ground");assert.equal(w.items[item.id],item);
});
test("fright never creates a feather opportunity, even at a valid action phase",()=>{
  const w=createWorld(0,layout),f=birds(w)[0];f.calmUntil=0;f.shedUntil=0;w.tick=14400;
  for(const kind of ["flee","startled","relocate","foodEat","hop"]){
    f.action={kind,from:f.node,to:f.node,startTick:w.tick-72,endTick:w.tick+28};
    assert.equal(featherOpportunity(f,w.tick,birdRules.decisionTicks),false);
  }
  f.action.kind="preen";f.calmUntil=w.tick+10;assert.equal(featherOpportunity(f,w.tick,6),false);
});
test("local and map-wide limits prevent unattended feather clutter",()=>{
  const w=createWorld(0,layout),f=birds(w)[0],item=attempt(w,f);assert(item);
  f.shedUntil=0;f.serial++;
  assert.equal(shedFeather(w,f,item.popFrom,habitat,()=>0),null);
  for(let i=1;i<featherRules.groundLimit;i++)w.items["test:"+i]={...item,id:"test:"+i};
  assert.equal(attempt(w,birds(w)[1]),null);
});
test("three compact closed feather meshes have finite and nondegenerate geometry",()=>{
  for(const style of Object.values(featherStyles)){
    const {positions,indices,pigments}=featherGeometry(style);
    assert.equal(pigments.length,positions.length/3);assert(positions.every(Number.isFinite));
    assert(indices.length/3<180);
    const edges=new Map();
    for(let i=0;i<indices.length;i+=3){
      const [a,b,c]=indices.slice(i,i+3);
      assert(new Set([a,b,c]).size===3);
      for(const [x,y] of [[a,b],[b,c],[c,a]]){const k=[x,y].sort((a,b)=>a-b).join(":");edges.set(k,(edges.get(k)??0)+1);}
    }
    assert([...edges.values()].every(n=>n===2));
  }
});
