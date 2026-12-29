import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,persistentCheckpoint,restoreWorld,protocolVersion} from "../src/game/world.js";
import {generateRabbits,rabbitHopClear,rabbitSample,advanceRabbits,rabbitRules} from "../src/game/wildlife/rabbit.js";
import {generateFrogs} from "../src/game/wildlife/frog.js";
import {rabbitPose,rabbitEyeFrame,rabbitTailAnchor} from "../src/animals/rabbit.js";
import {terrainHeight,waterAt} from "../src/environment/terrain.js";
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const layouts=[0,7,42].map(seed=>{const layout=generateLayout(seed,40);return {layout,rabbits:Object.values(generateRabbits(layout))};});
test("stable sparse rabbits use grass feeding contacts and connected real cover",()=>{
  for(const {layout,rabbits} of layouts){
    assert(rabbits.length>=5&&rabbits.length<=6);
    assert.deepEqual(Object.values(generateRabbits(layout)),rabbits);
    assert(rabbits.some(f=>dist(f.home,{x:0,z:0})<15));
    for(const f of rabbits){
      assert(f.home.grass&&!f.home.covered);
      assert(f.nodes.length<256);
      assert(f.nodes.some(p=>p.refuge&&layout.bushes.some(b=>dist(p,b)<Math.min(b.width,b.depth)*.28)));
      assert(f.coverSteps[f.node]>=2&&f.coverSteps[f.node]<=5);
      for(const [i,links] of f.links.entries())for(const l of links)assert(rabbitHopClear(layout.solidHulls,f.nodes[i],f.nodes[l.to]));
    }
  }
});
test("approaching from every direction produces committed valid bounds and real refuge, then safe reappearance",()=>{
  let approaches=0;
  for(const {layout,rabbits} of layouts)for(const original of rabbits)for(let dir=0;dir<8;dir++){
    const f=structuredClone(original),p=f.nodes[f.node],pos={x:p.x+1.25*Math.cos(dir*Math.PI/4),y:p.y,z:p.z+1.25*Math.sin(dir*Math.PI/4)};
    const state={tick:0,seed:layout.seed,players:{p:{connected:true,motion:{position:pos,step:{average:3}}}},wildlife:{[f.id]:f}};
    let bounds=0,seenSerial=-1,hidden=false;
    for(let t=0;t<900;t+=6){
      state.tick=t;advanceRabbits(state);
      if(f.action.kind==="bound"&&f.serial!==seenSerial){
        seenSerial=f.serial;bounds++;
        assert(f.links[f.action.from].some(l=>l.to===f.action.to));
        assert(f.coverSteps[f.action.to]>=0);
        for(let k=0;k<=8;k++){
          const sample=rabbitSample(f,f.action.startTick+(f.action.endTick-f.action.startTick)*k/8);
          assert(sample.y>=terrainHeight(sample.x,sample.z)-.001);
          assert((waterAt(sample.x,sample.z)?.depth??0)<=.025);
          assert(Number.isFinite(sample.pitch)&&Number.isFinite(sample.roll));
        }
      }
      if(f.action.kind==="hidden"){hidden=true;break;}
    }
    assert(bounds>=1&&hidden);assert(f.nodes[f.node].refuge);assert.equal(rabbitSample(f,state.tick).opacity,0);
    pos.x=f.nodes[f.node].x;pos.z=f.nodes[f.node].z;pos.y=f.nodes[f.node].y;state.players.p.motion.step.average=0;
    for(let i=0;i<600;i+=6){state.tick+=6;advanceRabbits(state);}
    assert.equal(f.action.kind,"hidden");
    const refuge=f.nodes[f.node],awayX=refuge.x-f.home.x,awayZ=refuge.z-f.home.z,away=Math.hypot(awayX,awayZ)||1;
    pos.x+=7*awayX/away;pos.z+=7*awayZ/away;
    let emerged=false,returned=false;
    for(let i=0;i<2400;i+=6){state.tick+=6;advanceRabbits(state);if(f.action.kind==="emerge")emerged=true;
      if(emerged&&f.habitats.some(h=>dist(f.nodes[f.node],f.nodes[h.homeNode])<.4)){returned=true;break;}}
    assert(emerged&&returned);
    approaches++;
  }
  console.log("verified rabbit approaches",approaches);
});
test("walking can be observed from a respectful distance; running is more startling",()=>{
  const f=structuredClone(layouts[0].rabbits[0]),p=f.nodes[f.node],pos={x:p.x+2.7,y:p.y,z:p.z};
  const state={tick:6,seed:0,players:{p:{connected:true,motion:{position:pos,step:{average:1}}}},wildlife:{[f.id]:f}};
  advanceRabbits(state);assert.equal(f.action.kind,"alert");
  state.tick+=6;state.players.p.motion.step.average=3.2;advanceRabbits(state);assert.equal(f.action.kind,"bound");
});
test("compact checkpoints and legacy full saves preserve frogs and add rabbits without changing items",()=>{
  const {layout}=layouts[0],s=createWorld(layout.seed,layout),cp=persistentCheckpoint(s);
  assert.deepEqual(Object.values(s.wildlife).filter(f=>f.species==="frog"),Object.values(generateFrogs(layout)));
  for(const row of Object.values(cp.wildlife))assert(!row.nodes&&!row.links);
  assert.deepEqual(restoreWorld(cp).wildlife,s.wildlife);
  const old=structuredClone(s);old.version=63;old.wildlife=Object.fromEntries(Object.entries(old.wildlife).filter(([,f])=>f.species==="frog"));
  const upgraded=restoreWorld(old);assert.equal(upgraded.version,protocolVersion);
  assert.deepEqual(upgraded.items,s.items);assert.deepEqual(upgraded.wildlife,s.wildlife);
});
test("pose curves have squash, stretch, planted rest, independent head and painted blink",()=>{
  const rest=rabbitPose("rest",0),bound=rabbitPose("bound",.40,.4),graze=rabbitPose("graze",.5),alert=rabbitPose("alert",.5);
  assert(bound.stretch>.9&&bound.parts.rear[2]>rest.parts.rear[2]+.4);
  assert(graze.parts.head[1]<rest.parts.head[1]-.2&&alert.parts.head[1]>rest.parts.head[1]+.1);
  assert.equal(rest.parts.wrist[1],.070);assert.equal(rest.parts.rear[1],.069);
  assert(rabbitEyeFrame(4.67)>=9);assert(rabbitEyeFrame(.4)<3);
});

test("upright is held through alert action boundaries and the tail stays attached to the rear",()=>{
  for(const t of [0,.15,.5,.99,1]){
    const p=rabbitPose("alert",t,0,1.1),tail=rabbitTailAnchor(p);
    assert(p.bodyPitch>1&&p.parts.head[1]>.92);
    assert(Math.abs(p.parts.wrist[1]-.60)<.02);
    assert(tail[1]>=.139&&tail[1]<p.parts.body[1]-.30);
    assert(Math.hypot(tail[1]-p.parts.body[1],tail[2]-p.parts.body[2])<.49);
  }
  const down=rabbitPose("survey",0),up=rabbitPose("survey",.5);
  assert(down.bodyPitch<.05&&up.bodyPitch>1);
  const r=rabbitPose("rest",.4,0,0),s=rabbitPose("rest",.4,0,1.2);
  assert(Math.abs(r.headYaw-s.headYaw)>.1);
  assert.notEqual(r.parts.head[1],s.parts.head[1]);
  assert.equal(r.parts.rear[1],s.parts.rear[1]);
});
test("a stationary visitor can observe rabbits resume foraging, with frequent idle hops",()=>{
  const f=structuredClone(layouts[0].rabbits[0]),p=f.nodes[f.node],pos={x:p.x+2.8,y:p.y,z:p.z};
  const visitor={connected:true,motion:{position:pos,step:{average:.8}}};
  const state={tick:6,seed:0,players:{p:visitor},wildlife:{[f.id]:f}};
  advanceRabbits(state);assert.equal(f.action.kind,"alert");
  visitor.motion.step.average=0;
  // Keep an observation distance that cannot become a new threat as it moves.
  pos.x=p.x+6;
  const kinds=new Set();let hops=0,serial=-1;
  for(let t=12;t<60*45;t+=6){state.tick=t;advanceRabbits(state);kinds.add(f.action.kind);if(f.action.kind==="hop"&&f.serial!==serial){hops++;serial=f.serial;}}
  assert(hops>=3);assert(kinds.has("sniff")||kinds.has("survey")||kinds.has("graze"));
});

test("wildlife reacts continuously to movement speeds and occasionally approaches a patient visitor",async()=>{
  const {alarmRange,senseVisitors,curiosityStep,distance}=await import("../src/game/wildlife/common.js");
  const {frogRules,advanceFrogs}=await import("../src/game/wildlife/frog.js");
  for(const [rules,gen,advance,valid] of [
    [frogRules,generateFrogs,advanceFrogs,(f,p,l)=>!p.wet&&f.waterSteps[l.to]>=0],
    [rabbitRules,generateRabbits,advanceRabbits,(f,p,l)=>!p.covered&&p.grass&&f.coverSteps[l.to]>=0]
  ]){
    const ranges=[0,.3,.7,1.15,1.9,2.6].map(speed=>alarmRange(speed,rules));
    assert(ranges.every((n,i)=>!i||n>ranges[i-1]));
    assert(ranges[5]>4.0&&ranges[0]<.9);
    let possible=0,approached=0;
    for(const {layout} of layouts)for(const original of Object.values(gen(layout)))for(let dir=0;dir<8;dir++){
      const f=structuredClone(original),here=f.nodes[f.node],pos={x:here.x+2.7*Math.cos(dir*Math.PI/4),z:here.z+2.7*Math.sin(dir*Math.PI/4),y:here.y};
      const motion={position:pos,step:{average:2.6},idleTime:0},visitor={connected:true,motion};
      assert(senseVisitors(f,[visitor],rules).threat);
      motion.step.average=.35;assert(!senseVisitors(f,[visitor],rules).threat);
      motion.step=null;motion.idleTime=3;
      const sense=senseVisitors(f,[visitor],rules);
      assert(!sense.threat&&sense.curious);
      if(!curiosityStep(f,[],pos,rules,(p,l)=>valid(f,p,l)))continue;
      possible++;
      const state={tick:0,seed:layout.seed,wildlife:{[f.id]:f},players:{visitor}};
      const start=distance(here,pos);let moved=false;
      for(let t=0;t<=900;t+=6){
        state.tick=t;advance(state);
        assert(!["bound","diveSwim","hidden","submerged"].includes(f.action.kind),"a still visitor is not a threat");
        if(distance(f.nodes[f.action.to],pos)<start-.18){moved=true;break;}
      }
      if(moved)approached++;
    }
    assert(possible>30&&approached/possible>.75,JSON.stringify({possible,approached}));
    console.log("curiosity approaches",possible,approached);
  }
  assert(Math.abs(rabbitPose("curious",.5,0,1).headRoll)>.24);
  assert(Math.abs(rabbitPose("alert",.5,0,1).headRoll)>.20);
});

test("legacy larger wildlife populations are thinned without changing the surviving animal decisions",()=>{
  const {layout}=layouts[0],s=createWorld(layout.seed,layout);
  const rabbit=Object.values(s.wildlife).find(f=>f.species==="rabbit");
  rabbit.serial=9;rabbit.action={...rabbit.action,kind:"sniff",startTick:20,endTick:200};
  const legacy=structuredClone(s);legacy.version=64;
  legacy.wildlife["rabbit:removed"]={...rabbit,id:"rabbit:removed"};
  const frog=Object.values(s.wildlife).find(f=>f.species==="frog");
  legacy.wildlife["frog:removed"]={...frog,id:"frog:removed"};
  const restored=restoreWorld(legacy);
  assert.deepEqual(restored.wildlife,s.wildlife);
  assert.deepEqual(restored.items,s.items);
  const cp=persistentCheckpoint(s);cp.version=64;cp.wildlife["rabbit:removed"]=cp.wildlife[rabbit.id];
  assert.deepEqual(restoreWorld(cp).wildlife,s.wildlife);
});
