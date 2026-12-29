import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,joinPlayer,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {advanceWildlife,sampleWildlife} from "../src/game/wildlife/index.js";
import {habitatOf,chooseHabitat} from "../src/game/wildlife/habitats.js";
import {distance} from "../src/game/wildlife/common.js";
import {rabbitHopClear} from "../src/game/wildlife/rabbit.js";
import {frogHopClear,frogWater} from "../src/game/wildlife/frog.js";
import {birdHabitat,birdPathClear} from "../src/game/wildlife/bird.js";
import {insectHabitat,insectPathClear} from "../src/game/wildlife/insect-flight.js";
import {installFeedingContact,clearFeedingContact} from "../src/game/wildlife/feeding.js";
import {mirrorState} from "../src/network/online-client.js";
const layout=generateLayout(0),world=createWorld(0,layout),rows=Object.values(world.wildlife);
const groups=["rabbit","frog","bird","dragonfly","butterfly"];
test("resident counts stay bounded while shared physical territories connect whole regions",()=>{
  for(const seed of [0,7,42,123]){
    const l=seed===0?layout:generateLayout(seed),w=seed===0?world:createWorld(seed,l);
    for(const species of groups){
      const animals=Object.values(w.wildlife).filter(f=>f.species===species),graphs=new Set(animals.map(f=>f.nodes));
      assert(animals.length>0&&animals.length<=({rabbit:6,frog:4,bird:6,dragonfly:8,butterfly:8}[species]));
      assert(graphs.size<animals.length);
      const ranges=animals.map(f=>Math.max(...f.habitats.filter(h=>f.habitatSteps[h.id][f.node]>=0).map(h=>distance(f.home,f.nodes[h.homeNode]))));
      assert(ranges.filter(n=>n>=20).length>=Math.ceil(animals.length*.60),seed+" "+species+" "+ranges);
      for(const f of animals){
        assert(f.nodes.length<2400&&f.habitats.length>=2);
        assert.equal(f.nodes[f.node].habitat,habitatOf(f.nodes[f.node]));
        assert(f.links[f.node].length&&f.habitatSteps.some(s=>s[f.node]>=0));
        if(f.species==="bird")assert(f.roostSteps[f.node]>=0);
      }
    }
  }
});
test("every new inter-bank route uses the actual species collision validator",()=>{
  const bh=birdHabitat(layout),ih=insectHabitat(layout);
  for(const species of groups){
    const seen=new Set();
    for(const f of rows.filter(f=>f.species===species)){
      if(seen.has(f.nodes))continue;seen.add(f.nodes);
      let checked=0;
      for(const [i,ls] of f.links.entries())for(const l of ls){
        const a=f.nodes[i],b=f.nodes[l.to];
        if(habitatOf(a)===habitatOf(b)&&habitatOf(a)>=0)continue;
        if(species==="rabbit")assert(rabbitHopClear(layout.solidHulls,a,b));
        else if(species==="frog"){
          if(l.kind==="swim"){for(let j=0,n=Math.ceil(distance(a,b)/.24);j<=n;j++){const t=j/n;assert(frogWater(layout.solidHulls,a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t));}}
          else assert(frogHopClear(layout.solidHulls,a,b,Math.max(.27,.14+Math.abs(a.y-b.y)*.60+distance(a,b)*.09)));
        }else if(species==="bird")assert(birdPathClear(bh,a,b,l));
        else assert(insectPathClear(ih,a,b,l));
        checked++;
      }
      assert(checked>0);
    }
  }
});
test("ten minutes of ordinary play visits new habitats without jumps, population growth or unavailable routes",()=>{
  const w=createWorld(0,layout);joinPlayer(w,"quiet");
  const animals=Object.values(w.wildlife),stats=new Map(animals.map(f=>[f.id,{start:f.nodes[f.node],areas:new Set([habitatOf(f.nodes[f.node])]),max:0,serial:-1,last:null}]));
  for(let tick=0;tick<=600*60;tick+=6){
    w.tick=tick;advanceWildlife(w,layout);
    for(const f of animals){
      const m=stats.get(f.id),a=f.action;
      if(m.serial!==f.serial){
        if(a.from!==a.to)assert(f.links[a.from].some(l=>l.to===a.to),f.id);
        if(m.last&&a.kind!=="emerge")assert(distance(m.last,f.nodes[a.from])<1.51,f.id+" discontinuity");
        m.last=f.nodes[a.to];m.serial=f.serial;
      }
      const p=sampleWildlife(f,tick);assert(Number.isFinite(p.x+p.y+p.z));const h=habitatOf(f.nodes[f.node]);if(h>=0)m.areas.add(h);m.max=Math.max(m.max,distance(m.start,p));
    }
  }
  assert.equal(Object.keys(w.wildlife).length,animals.length);
  assert(animals.filter(f=>f.species==="bird").every(f=>f.node===f.roostNode&&f.action.kind==="roost"),"shared routes must not deadlock at dusk");
  assert(animals.filter(f=>f.species==="dragonfly"||f.species==="butterfly").every(f=>f.action.kind==="perch"));
  for(const species of groups){const m=animals.filter(f=>f.species===species).map(f=>stats.get(f.id));assert(m.filter(v=>v.areas.size>=4&&v.max>=15).length>=Math.ceil(m.length*.60),species);}
});
test("settlement favors unoccupied areas away from repeated disturbance and persists across checkpoint and mirror",()=>{
  const w=createWorld(0,layout),f=Object.values(w.wildlife).find(f=>f.species==="rabbit"&&f.nodes.length>255),here=f.nodes[f.node];
  const target=chooseHabitat(f,[],()=>.55,here,{tick:0,hour:12,players:[]});assert(target!=null);assert(distance(here,f.nodes[f.habitats[target].homeNode])>8);
  const i=f.nodes.findIndex((p,i)=>i>255&&f.links[i].length&&f.habitatSteps[target][i]>0);assert(i>255);
  const l=f.links[i].find(l=>f.habitatSteps[target][l.to]>=0&&f.habitatSteps[target][l.to]<f.habitatSteps[target][i]);assert(l);
  Object.assign(f,{node:i,roamTarget:target,lastHabitat:1,settledUntil:1234,serial:9,action:{kind:"relocate",from:i,to:l.to,startTick:60,endTick:120,yawFrom:f.yaw}});
  const copy=restoreWorld(persistentCheckpoint(w));assert.deepEqual(copy.wildlife[f.id].action,f.action);assert.equal(copy.wildlife[f.id].lastHabitat,1);assert.equal(copy.wildlife[f.id].settledUntil,1234);assert.equal(copy.wildlife[f.id].roamTarget,target);
  const mirror=createWorld(0,layout),row={species:f.species,node:i,serial:9,yaw:f.yaw,yawFrom:f.yaw,calmUntil:0,roamTarget:target,lastHabitat:1,settledUntil:1234,...f.action};
  mirrorState(mirror,{tick:60,itemRevision:0,players:new Map(),wildlife:new Map([[f.id,row]]),roasts:[],fuel:[],lit:false,ember:0,potId:"",potYaw:0,ingredients:0,servings:0,stirUntil:0},"remote");
  assert.equal(mirror.wildlife[f.id].node,i);assert.equal(mirror.wildlife[f.id].roamTarget,target);assert.equal(mirror.wildlife[f.id].lastHabitat,1);
});
test("a feeding contact belongs to one bird and does not mutate neighbors' immutable graph",()=>{
  const birds=rows.filter(f=>f.species==="bird"),f=birds[0],other=birds.find(b=>b!==f&&b.nodes===f.nodes);assert(other);
  const nodes=f.nodes,links=f.links,n=nodes.length,at=f.node,edge=f.links[at][0],plan={index:n,contact:{...nodes[edge.to]},links:[{...edge,to:at}],id:"test",owner:"p"};
  f.feeding=plan;installFeedingContact(f,plan);assert.equal(f.nodes.length,n+1);assert.equal(other.nodes.length,n);assert.equal(other.links[at],links[at]);assert(!other.links[at].some(l=>l.to===n));assert(clearFeedingContact(f));assert.equal(f.nodes,other.nodes);assert.equal(f.links,other.links);
});
test("v41 saves stay on their original routes while new worlds have shared territories",()=>{
  const old=createWorld(0,generateLayout(0,41)),data=persistentCheckpoint(old);data.version=82;
  const copy=restoreWorld(data);assert.equal(copy.layoutVersion,41);assert.deepEqual(copy.wildlife,old.wildlife);assert(!Object.values(copy.wildlife).some(f=>f.livingHabitat));
});
