import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,joinPlayer,advanceWorld,persistentCheckpoint,restoreWorld,protocolVersion} from "../src/game/world.js";
import {generateFrogs,frogGround,frogWater,frogHopClear,frogSample,frogRules,advanceFrogs} from "../src/game/wildlife/frog.js";
import {frogPose,frogEyePixel,frogEyeFrame} from "../src/animals/frog.js";
import {terrainHeight,waterAt} from "../src/environment/terrain.js";
import {mirrorState} from "../src/network/online-client.js";
const layout=generateLayout(0),world=createWorld(0,layout);
const frogs=Object.values(world.wildlife).filter(f=>f.species==="frog");
const dist=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z);
test("seeded frog territories are sparse, navigable, and share real surfaces",()=>{
  for(const seed of [0,7,42]){
    const l=seed===0?layout:generateLayout(seed),rows=Object.values(generateFrogs(l));
    assert(rows.length>=2&&rows.length<=4,rows.length);
    assert.deepEqual(generateFrogs(l),Object.fromEntries(rows.map(f=>[f.id,f])));
    for(const [i,f] of rows.entries()){
      assert(frogGround(l.solidHulls,f.home.x,f.home.z));
      assert(rows.slice(0,i).every(q=>dist(f.home,q.home)>=frogRules.minSpacing));
      assert.equal(f.waterSteps[0],1);
      assert(f.links[0].some(link=>f.nodes[link.to].wet));
      assert(f.links[1].some(link=>!f.nodes[link.to].wet));
      for(const p of f.nodes){
        if(p.wet)assert(frogWater(l.solidHulls,p.x,p.z));else if(p.supportId==="ground")assert(frogGround(l.solidHulls,p.x,p.z));
      }
      for(const [from,links] of f.links.entries())for(const edge of links){
        const a=f.nodes[from],b=f.nodes[edge.to];assert(edge.to!==from);
        const preview={...f,action:{kind:edge.kind,startTick:0,endTick:100,from,to:edge.to}};
        const start=frogSample(preview,0),end=frogSample(preview,100);
        assert(dist(start,a)<1e-6&&dist(end,b)<1e-6);
        for(let t=0;t<=100;t+=5){
          const q=frogSample(preview,t);
          assert(Number.isFinite(q.x+q.y+q.z));
          if(edge.kind==="swim")assert(waterAt(q.x,q.z)?.depth>=frogRules.swimDepth-.02);
          else assert(q.y>=terrainHeight(q.x,q.z)-.11);
        }
      }
    }
  }
});
test("nearby running startles a frog into a committed valid move; distant frogs are dormant",()=>{
  const s=createWorld(0,layout),p=joinPlayer(s,"visitor"),rows=Object.values(s.wildlife).filter(f=>f.species==="frog"),f=rows[0],far=rows.at(-1);
  p.motion.position={...f.nodes[f.node]};p.motion.step={average:3};
  const initial=f.serial,remote=far.serial;
  for(let i=0;i<6;i++)advanceWorld(s);
  assert(f.serial>initial);assert.equal(f.action.kind,"hop");
  const action={...f.action};
  for(let i=0;i<12;i++)advanceWorld(s);
  assert.deepEqual(f.action,action,"cannot interrupt an airborne action");
  assert.equal(far.serial,remote);
  p.motion.position={x:-2,y:0,z:0};
  while(s.tick<action.endTick+6)advanceWorld(s);
  assert.equal(f.node,action.to);assert.equal(f.action.kind,"diveSwim");
  assert(f.nodes[f.node].wet);
});
test("all nearby approaches swim away while submerging, then wait for a clear bank",()=>{
  for(const seed of [0,7,42])for(const original of seed===0?frogs:Object.values(generateFrogs(generateLayout(seed))))for(let direction=0;direction<8;direction++){
    const f=structuredClone(original),node=f.nodes[f.node],a=direction*Math.PI/4;
    const s={tick:0,seed,wildlife:{[f.id]:f},players:{visitor:{connected:true,motion:{position:{x:node.x+Math.cos(a)*1.25,y:node.y,z:node.z+Math.sin(a)*1.25},step:{average:1.15}}}}};
    // Approach from any side, including between the frog and water.
    f.action.kind="croak";
    s.tick=6;advanceFrogs(s);assert.equal(f.action.kind,"hop");
    let swim=null;
    for(let i=0;i<55&&f.action.kind!=="submerged";i++){
      s.tick+=6;advanceFrogs(s);if(f.action.kind==="diveSwim")swim={...f.action};
      assert.notEqual(f.action.kind,"dive","no separate stationary dive");
    }
    assert(swim,"frog swims and sinks in one committed move");
    assert.notEqual(swim.from,swim.to,"actual outward travel");
    const sampleFrog={...f,action:swim},firstSwim=frogSample(sampleFrog,swim.startTick),lastSwim=frogSample(sampleFrog,swim.endTick);
    assert.equal(lastSwim.motion,2,"two complete kicks");
    assert(dist(firstSwim,lastSwim)>.15);
    const visitor=s.players.visitor.motion.position;
    let clearance=dist(firstSwim,visitor),opacity=1;
    for(let t=swim.startTick;t<=swim.endTick;t++){
      const sample=frogSample(sampleFrog,t),d=dist(sample,visitor);
      assert(d>=clearance-1e-5,"no backward swim toward the player");
      assert(sample.opacity<=opacity+1e-6,"sinks during the movement");
      assert(sample.y>=terrainHeight(sample.x,sample.z)-.02,"not through bed");
      clearance=d;opacity=sample.opacity;
    }
    assert.equal(firstSwim.opacity,1);assert.equal(lastSwim.opacity,0);
    assert(clearance>dist(firstSwim,visitor)+.02);
    assert.equal(f.action.kind,"submerged",f.id+" "+direction);
    assert(f.nodes[f.node].wet);assert.equal(frogSample(f,s.tick).opacity,0);
    const at=f.nodes[f.node];
    s.players.visitor.motion.position={x:at.x+.6,y:at.y,z:at.z};s.players.visitor.motion.step.average=0;
    let surfaced=null;
    for(let i=0;i<90;i++){s.tick+=6;advanceFrogs(s);
      if(f.action.kind==="relocateSubmerged")assert.equal(frogSample(f,s.tick).opacity,0);
      if(f.action.kind==="surface"){assert(dist(f.nodes[f.node],s.players.visitor.motion.position)>frogRules.stillAlarm);surfaced={...f.action};break;}
    }
    s.players.visitor.motion.position={x:at.x+frogRules.runAlarm+2.45,y:at.y,z:at.z};
    for(let i=0;i<360&&!surfaced;i++){s.tick+=6;advanceFrogs(s);if(f.action.kind==="surface")surfaced={...f.action};}
    assert(surfaced,"resurfaces at a clear bank after any concealed relocation");
    const surfaceFrog={...f,action:surfaced},first=frogSample(surfaceFrog,surfaced.startTick),last=frogSample(surfaceFrog,surfaced.endTick);
    assert.equal(first.opacity,0);assert.equal(last.opacity,1);
    assert(first.y<=last.y&&first.y>=terrainHeight(first.x,first.z)-.01);
    assert.equal(first.x,last.x);assert.equal(first.z,last.z);
  }
});
test("dive lowers and fades the frog at the actual water contact without crossing the bed",()=>{
  const f=structuredClone(frogs[0]),n=f.nodes.findIndex(p=>p.wet);
  f.action={kind:"dive",from:n,to:n,startTick:0,endTick:30};
  let previous=1,lastY=Infinity;
  for(let tick=0;tick<=30;tick++){
    const p=frogSample(f,tick);
    assert(p.opacity<=previous+1e-6);assert(p.y<=lastY+1e-6);assert(p.y>=terrainHeight(p.x,p.z)-.01);
    previous=p.opacity;lastY=p.y;
  }
  assert.equal(previous,0);
});
test("checkpoint keeps compact decisions and migrates v60/61/62 without resurrecting removed frogs",()=>{
  const s=createWorld(0,layout),p=joinPlayer(s,"p"),f=Object.values(s.wildlife)[0];
  p.motion.position={...f.nodes[f.node]};for(let i=0;i<6;i++)advanceWorld(s);
  const cp=persistentCheckpoint(s);
  assert(!Object.values(cp.wildlife)[0].nodes);
  assert.deepEqual(restoreWorld(cp).wildlife,s.wildlife);
  const old={...cp,version:60};delete old.wildlife;
  const restored=restoreWorld(old);assert.equal(restored.version,protocolVersion);assert.equal(Object.values(restored.wildlife).filter(f=>f.species==="frog").length,frogs.length);
  const old61={...cp,version:61,wildlife:{...cp.wildlife,"frog:removed":cp.wildlife[f.id]}};
  assert.deepEqual(restoreWorld(old61).wildlife,s.wildlife);
  assert.deepEqual(restoreWorld({...cp,version:62}).wildlife,s.wildlife);
  const full61=structuredClone(s);full61.version=61;full61.wildlife["frog:removed"]={...full61.wildlife[f.id],id:"frog:removed"};
  assert.deepEqual(restoreWorld(full61).wildlife,s.wildlife);
});
test("room patches carry action decisions, not replicated geometry",()=>{
  const s=createWorld(0,layout),f=Object.values(s.wildlife)[0];
  const update={...f,serial:1,node:f.node,yaw:.2,kind:"croak",startTick:1,endTick:67,from:f.node,to:f.node,calmUntil:15};
  const state={tick:1,itemRevision:s.itemRevision,players:new Map(),wildlife:new Map([[f.id,update]]),campfires:[],...s.campfire,roasts:[],fuel:[]};
  mirrorState(s,state,"local");
  assert.equal(f.action.kind,"croak");assert.equal(f.serial,1);assert.equal(f.nodes.length,update.nodes.length);
});
test("rest, hop, swim, croak produce deliberate bounded poses",()=>{
  const rest=frogPose("rest",0,0,0),takeoff=frogPose("hop",.08,0,0),air=frogPose("hop",.36,.3,0),land=frogPose("hop",.91,1,0);
  assert(takeoff.squash>.1);assert(air.extension>.5);assert(land.squash>.1);
  assert(air.parts.ankle[2]>rest.parts.ankle[2]+.20);
  assert(frogPose("swim",.3,.5,0).extension>frogPose("swim",.3,0,0).extension);
  assert(frogPose("croak",.20,0,0).croak>.4);
});

test("eyes switch painted gaze and lid frames without moving geometry; croaks hold two clear peaks",()=>{
  const skin=[115,166,77],top=[164,197,91],sample=(u,v,row,gaze)=>frogEyePixel(skin,top,u,v,row,gaze);
  assert.equal(frogEyeFrame(5.07).row,3);
  assert.equal(frogEyeFrame(1).row,0);
  assert.notEqual(frogEyeFrame(3).gaze,frogEyeFrame(1).gaze);
  assert.deepEqual(sample(.29,.50,0,0),[34,40,31]);
  assert.notDeepEqual(sample(.29,.50,0,2),[34,40,31]);
  assert.notDeepEqual(sample(.50,.57,0,1),sample(.50,.57,3,1));
  assert.equal(frogPose("croak",.18).croak,1);
  assert.equal(frogPose("croak",.24).croak,1);
  assert.equal(frogPose("croak",.48).croak,0);
  assert(frogPose("croak",.68).croak>.9);
  assert.equal(frogPose("croak",1).croak,0);
});
