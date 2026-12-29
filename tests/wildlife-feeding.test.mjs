import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout,spawn} from "../src/game/layout.js";
import {createWorld,joinPlayer,execute,advanceWorld,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {birdHabitat,birdPathClear,birdSample,birdRules} from "../src/game/wildlife/bird.js";
import {birdPose} from "../src/animals/bird.js";
import {markWildlifeOffers,consumeWildlifeOffer,trustLevel,trustedRules,foodRules} from "../src/game/wildlife/feeding.js";
import {distance,alarmRange} from "../src/game/wildlife/common.js";
import {itemsChanged,changedItemIdsSince} from "../src/game/item-index.js";
const layout=generateLayout(0);
const command=(w,p,c)=>execute(w,p.id,p.lastSequence+1,c);
function fixture(){
  const w=createWorld(0,layout),p=joinPlayer(w,"patient"),f=Object.values(w.wildlife).find(f=>f.species==="bird"),berry=Object.values(w.items).find(i=>i.kind==="berry");
  Object.assign(p.motion,createMotion(berry.x,berry.z));
  assert(command(w,p,{type:"pickup",id:berry.id}).ok);
  Object.assign(p.motion,createMotion(spawn.x,spawn.z,spawn.yaw));
  const here=f.nodes[f.node],req={x:here.x+.45,z:here.z-.22,supportId:"ground"};
  const result=command(w,p,{type:"drop",id:berry.id,slot:p.selected,point:req});
  assert(result.ok,result.reason);return {w,p,f,berry,baseNodes:f.nodes.length};
}
function until(w,condition,limit=1800){
  for(let i=0;i<limit;i++){if(condition())return true;advanceWorld(w);}return condition();
}
test("a real harvested and thrown blackberry attracts a bird, with exact timed consumption and persistent trust",()=>{
  const {w,p,f,berry,baseNodes}=fixture();
  assert(!w.wildlifeOffers[berry.id]);assert.equal(berry.location.type,"transfer");
  assert(until(w,()=>!!w.wildlifeOffers[berry.id],180));assert.equal(berry.location.type,"ground");
  assert(until(w,()=>f.action.kind==="foodInspect",480));
  assert.equal(f.nodes.length,baseNodes+1);
  const plan=f.feeding,contact=f.nodes[plan.index];
  assert(contact.temporaryFood&&distance(contact,berry)<.36);
  const h=birdHabitat(layout);for(const l of f.links[plan.index])assert(birdPathClear(h,contact,f.nodes[l.to],l));
  const saved=restoreWorld(persistentCheckpoint(w)),restored=saved.wildlife[f.id];
  assert.deepEqual(restored.feeding,plan);assert.deepEqual(restored.nodes,f.nodes);assert.deepEqual(restored.action,f.action);
  assert(until(w,()=>f.action.kind==="foodEat",180));assert.equal(berry.location.type,"ground");
  const revision=w.itemRevision,eatStart=f.action.startTick;
  assert(until(w,()=>berry.location.type==="consumed",120));
  assert(w.tick>=eatStart+(f.action.endTick-eatStart)*.52);assert.equal(trustLevel(f,p.id),1);
  assert(!w.wildlifeOffers[berry.id]);assert(changedItemIdsSince(w,revision).includes(berry.id));
  assert.equal(consumeWildlifeOffer(w,f),false);
  assert(until(w,()=>!f.feeding,600),"retire temporary contact only once the bird is off it");
  assert.equal(f.nodes.length,baseNodes);assert.equal(f.links.length,baseNodes);
  assert(!f.links.some(ls=>ls.some(l=>l.to>=baseNodes)));
  const checkpoint=restoreWorld(persistentCheckpoint(w));assert.equal(trustLevel(checkpoint.wildlife[f.id],p.id),1);
  assert.equal(checkpoint.items[berry.id].location.type,"consumed");
});
test("a running visitor interrupts feeding before the bite; food remains on ground",()=>{
  const {w,p,f,berry,baseNodes}=fixture();
  assert(until(w,()=>f.action.kind==="foodInspect",480));
  const point=f.nodes[f.node];
  p.motion.position={x:point.x+1.2,y:point.y,z:point.z};p.motion.step={average:2.6};
  assert(until(w,()=>f.action.kind==="flee"||f.action.kind==="hop",180));
  assert.equal(berry.location.type,"ground");assert.equal(trustLevel(f,p.id),0);
  // Withdraw the offer so normal foraging cannot immediately resume.
  delete w.wildlifeOffers[berry.id];p.motion.position={x:point.x+15,y:point.y,z:point.z};p.motion.step=null;
  assert(until(w,()=>!f.feeding,900));assert.equal(f.nodes.length,baseNodes);
});
test("a second player retrieving the berry cancels that meal without ghost consumption",()=>{
  const {w,f,berry}=fixture();assert(until(w,()=>f.action.kind==="foodInspect",480));
  const other=joinPlayer(w,"other");Object.assign(other.motion,createMotion(berry.x,berry.z));
  const result=command(w,other,{type:"pickup",id:berry.id});assert(result.ok,result.reason);
  assert.equal(berry.location.playerId,"other");assert(!w.wildlifeOffers[berry.id]);
  assert(until(w,()=>!f.feeding,900));assert.equal(berry.location.type,"inventory");assert.equal(trustLevel(f,"patient"),0);
});
test("two birds cannot consume the same berry; distinct meals build bounded, individual trust",()=>{
  const {w,p,f,berry}=fixture();assert(until(w,()=>f.action.kind==="foodEat",480));
  const plan=structuredClone(f.feeding),competitor=structuredClone(f);
  competitor.id="second-bird";
  w.tick=Math.ceil(f.action.startTick+(f.action.endTick-f.action.startTick)*.55);
  assert(consumeWildlifeOffer(w,f));assert(!consumeWildlifeOffer(w,competitor));assert.equal(trustLevel(f,p.id),1);
  assert.equal(trustLevel(competitor,p.id),0);assert.equal(trustLevel(f,"another"),0);
  // Subsequent independent consumed items (not repeated bites at one item).
  const berries=Object.values(w.items).filter(i=>i.kind==="berry"&&i.id!==berry.id).slice(0,6);
  for(const next of berries){
    w.tick+=foodRules.sated;Object.assign(next,{x:plan.food.x,z:plan.food.z,surfaceY:plan.food.y,supportId:"ground",location:{type:"ground"}});
    itemsChanged(w,[next.id]);markWildlifeOffers(w,p,[next.id]);
    f.feeding={...plan,id:next.id,offerTick:w.tick,until:w.tick+120,consumed:false};
    f.action={kind:"foodEat",from:plan.index,to:plan.index,startTick:w.tick-60,endTick:w.tick+10};
    assert(consumeWildlifeOffer(w,f));assert(!consumeWildlifeOffer(w,f));
  }
  assert.equal(trustLevel(f,p.id),foodRules.trustMax);
  const familiar=trustedRules(f,p.id,birdRules);assert(familiar.stillAlarm<birdRules.stillAlarm);assert(familiar.walkAlarm<birdRules.walkAlarm);
  assert.equal(alarmRange(2.6,familiar),alarmRange(2.6,birdRules));
});
test("feeding poses inspect, peck and settle without a broken curve",()=>{
  assert(birdPose("foodEat",.5,0,1).headPitch<-.4);
  for(const kind of ["foodInspect","foodEat","foodSatisfied"])for(let i=0;i<=90;i++)assert(Object.values(birdPose(kind,i/90,0,i/60)).every(Number.isFinite));
});
test("all three bird variants recognize offered fruit from their normal contacts",()=>{
  for(const variant of ["robin","blueTit","blackbird"]){
    const w=createWorld(0,layout),f=Object.values(w.wildlife).find(x=>x.variant===variant),here=f.nodes[f.node],
      g=f.groundNodes.map(i=>f.nodes[i]).sort((a,b)=>distance(a,here)-distance(b,here))[0],p=joinPlayer(w,"patient");
    w.wildlife={[f.id]:f};p.motion=createMotion(g.x+2.6,g.z);
    const berry=Object.values(w.items).find(i=>i.kind==="berry");
    Object.assign(berry,{x:g.x+.18,z:g.z+.15,surfaceY:g.y,supportId:"ground",location:{type:"ground"}});
    itemsChanged(w,[berry.id]);markWildlifeOffers(w,p,[berry.id]);
    assert(until(w,()=>berry.location.type==="consumed",720),variant);
    assert.equal(trustLevel(f,p.id),1);
    assert(trustedRules(f,p.id,birdRules,{resting:true}).stillAlarm<trustedRules(f,p.id,birdRules).stillAlarm);
  }
});
