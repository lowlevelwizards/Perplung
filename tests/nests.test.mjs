import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,joinPlayer,persistentCheckpoint,restoreWorld,advanceWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {generateBirds,birdHabitat,birdPathClear,advanceBirds,birdSample,birdTravel} from "../src/game/wildlife/bird.js";
import {roostHours,roostTime} from "../src/game/wildlife/roosts.js";
import {distance} from "../src/game/wildlife/common.js";
import {daySettings,tickRate,worldHour} from "../src/game/day-clock.js";
import {birdPose} from "../src/animals/bird.js";
import {nestGeometry} from "../src/animals/nests.js";
const layout=generateLayout(0),habitat=birdHabitat(layout),rows=Object.values(generateBirds(layout));
const atHour=h=>Math.ceil(((h-daySettings.startHour+24)%24)/24*daySettings.durationSeconds*tickRate/6)*6;
const birds=w=>Object.values(w.wildlife).filter(f=>f.species==="bird");
const calm={connected:true,motion:{position:{x:999,y:0,z:999},idleTime:5}};
function nightState(f){return {seed:0,tick:atHour(21),players:{p:calm},wildlife:{[f.id]:f},items:{},wildlifeOffers:{}};}
function settleNight(f,state){
  f.action.endTick=state.tick;
  for(let i=0;i<50;i++){
    advanceBirds(state,layout);
    if(f.action.kind==="roost")return true;
    if(birdTravel(f.action.kind)){const a=f.nodes[f.action.from],b=f.nodes[f.action.to],l=f.links[f.action.from].find(l=>l.to===f.action.to);assert(birdPathClear(habitat,a,b,l));}
    state.tick=Math.ceil(f.action.endTick/6)*6;
  }
  return false;
}
test("rare nests fit real branch contacts without altering routes or population",()=>{
  const sites=rows.filter(f=>f.nest);
  assert(sites.length>=3&&sites.length<=6);
  const trees=new Set();
  for(const f of sites){
    const p=f.nodes[f.nest.node];assert.equal(f.nest.node,f.roostNode);assert(p.branch!=null&&p.branchRadius>.05&&p.windTree);
    assert(habitat.perches.some(q=>q.supportId===p.supportId&&q.branch===p.branch&&distance(q,p)<1e-8));
    assert(!trees.has(p.supportId));trees.add(p.supportId);
    assert(sites.every(g=>g===f||distance(p,g.nodes[g.nest.node])>=4.5));
    assert(f.roostSteps.every((n,i)=>!f.links[i].length||n>=0));
  }
});
test("all birds return from alternate territories at dusk, sleep, then wake and depart",()=>{
  for(const orig of rows){
    const f=structuredClone(orig),state=nightState(f),node=f.habitats.at(-1).homeNode;
    f.node=node;f.action={kind:"rest",from:node,to:node,startTick:state.tick-6,endTick:state.tick};
    assert(settleNight(f,state),f.id);assert.equal(f.node,f.roostNode);
    const sleep=birdSample(f,state.tick+30);assert(sleep.perched&&!sleep.airborne);assert(roostTime(f,worldHour(state.tick)));
    state.tick=Math.ceil(f.action.endTick/6)*6;advanceBirds(state,layout);assert.equal(f.action.kind,"wake",f.id);
    state.tick=Math.ceil(f.action.endTick/6)*6;advanceBirds(state,layout);assert(birdTravel(f.action.kind),f.id);assert.notEqual(f.action.to,f.roostNode);
  }
});
test("a visitor can disturb a sleeping bird, but it can return safely when left alone",()=>{
  const f=structuredClone(rows[0]),state=nightState(f);
  assert(settleNight(f,state));const p=f.nodes[f.roostNode];
  state.players={p:{connected:true,motion:{position:{x:p.x+.1,y:p.y,z:p.z},step:{average:2.6},lastSpeed:2.6}}};
  state.tick+=6;advanceBirds(state,layout);assert.notEqual(f.action.kind,"roost");
  assert(f.calmUntil>state.tick);
  state.players={p:calm};state.tick=Math.ceil(Math.max(f.calmUntil,f.action.endTick)/6)*6;
  assert(settleNight(f,state));assert.equal(f.node,f.roostNode);
});
test("sleep decisions, nesting identity and feather inventory survive compact/full restoration",()=>{
  const world=createWorld(0,layout);joinPlayer(world,"p").motion=createMotion(30,25);
  world.tick=atHour(21);const f=birds(world)[0],s=nightState(f);s.tick=world.tick;assert(settleNight(f,s));world.tick=s.tick;
  const restored=restoreWorld(persistentCheckpoint(world));assert.deepEqual(restored.wildlife[f.id],f);
  assert.deepEqual(restored.items,world.items);
  const legacy=structuredClone(world);legacy.version=74;for(const b of birds(legacy)){delete b.nest;delete b.roostNode;delete b.roostSteps;}
  const upgraded=restoreWorld(legacy);assert.deepEqual(upgraded.wildlife[f.id].nest,f.nest);
});
test("sleeping pose puffs and settles; wake stretches with finite animation; nest mesh is closed",()=>{
  const sleep=birdPose("roost",.5,0,1);assert(sleep.crouch>.10&&sleep.puff>.10&&sleep.spread===0);
  const wake=birdPose("wake",.5,0,1);assert(wake.spread>.5);
  const {positions,indices,colors}=nestGeometry();assert(positions.every(Number.isFinite));assert.equal(colors.length,positions.length/3*4);
  const edges=new Map();
  for(let i=0;i<indices.length;i+=3){const [a,b,c]=indices.slice(i,i+3);assert(a!==b&&a!==c&&b!==c);
    for(const [x,y] of [[a,b],[b,c],[c,a]]){const k=[x,y].sort((a,b)=>a-b).join(":");edges.set(k,(edges.get(k)??0)+1);}}
  assert([...edges.values()].every(n=>n===2));assert(indices.length/3<800);
});
