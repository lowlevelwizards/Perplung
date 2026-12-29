import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,createSession,joinPlayer,execute,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {grassCatalogMetrics,grassSources,grassSource,grassNear} from "../src/environment/grass-catalog.js";
import {around} from "../src/game/spatial.js";
import {createMotion} from "../src/game/motor.js";
const hash=o=>createHash("sha256").update(JSON.stringify(o)).digest("hex");
const layout=generateLayout(0,40);
test("macro placement does not generate any outer grass; wildlife reads only its actual regions",()=>{
  assert.deepEqual(grassCatalogMetrics(layout.grass),{sources:49,resident:0,builds:0,flattened:false});
  const world=createWorld(0,layout),metrics=grassCatalogMetrics(layout.grass);
  assert(metrics.builds>0&&metrics.builds<24);assert(!metrics.flattened);
  assert.equal(hash(world.wildlife),"9567dd333219e7ed3508c8638941fbac6453cee509060e19cd95fe6bc1210189");
  assert.equal(hash(world.items),"c8c5836f8c626ed0c90ac0cc4b7a6bc6229e96a9ca178a3517499ac81dbf8436");
});
test("cold regions are reproducible in arbitrary order and the recipe cache is bounded",()=>{
  const grass=layout.grass,keys=grassSources(grass).map(s=>s.key);
  const expected=new Map(keys.map(key=>[key,hash(grassSource(grass,key))]));
  for(const key of keys.slice().reverse())assert.equal(hash(grassSource(grass,key)),expected.get(key),key);
  const metrics=grassCatalogMetrics(grass);assert(metrics.resident<=12);assert(!metrics.flattened);
  const flat=grass.tufts;
  for(let x=-47;x<=47;x+=4.7)for(let z=-47;z<=47;z+=5.7){
    const bounds=around(x,z,2.5),wanted=flat.filter(t=>t.x>=bounds.minX&&t.x<=bounds.maxX&&t.z>=bounds.minZ&&t.z<=bounds.maxZ);
    assert.deepEqual(grassNear(grass,bounds),wanted);
    assert.deepEqual(grassNear(grass,bounds,true),wanted.filter(t=>t.rootY==null));
  }
  assert.equal(hash(layout),"c44258a92a5e655b15c2172ca7290c27b1ba07fa9a7dae6362020ec8f3091bf1");
});
test("authoritative items and collisions exist in cold regions and compact checkpoints preserve transfers",()=>{
  const l=generateLayout(42),w=createWorld(42,l),p=joinPlayer(w,"explorer"),s=createSession(w);
  // Pick a remote resource before asking its grass recipe to generate.
  const item=Object.values(w.items).find(i=>i.kind==="stone"&&i.supportId==="ground"&&Math.hypot(i.x,i.z)>25);
  assert(item);const prior=grassCatalogMetrics(l.grass).builds;
  Object.assign(p.motion,createMotion(item.x,item.z,0));assert(execute(w,p.id,1,{type:"pickup",id:item.id}).ok);
  const restored=restoreWorld(persistentCheckpoint(w));assert.deepEqual(restored.items[item.id].location,w.items[item.id].location);
  for(let i=0;i<10;i++)s.tick();assert.equal(grassCatalogMetrics(l.grass).builds,prior);
});
