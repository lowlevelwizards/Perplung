import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,joinPlayer} from "../src/game/world.js";
import {advanceWildlife,wildlifeCheckpoint} from "../src/game/wildlife/index.js";
import {grassCatalogMetrics} from "../src/environment/grass-catalog.js";
import {fireflyPockets,fireflySettings} from "../src/effects/fireflies.js";
import {surfaceAt,dirtMaskForLayout,clearOfSteepTerrain,waterAt} from "../src/environment/terrain.js";
import {hullContains} from "../src/game/collision.js";
import {stepsTo,reverseContacts} from "../src/game/wildlife/common.js";
const hash=o=>createHash("sha256").update(JSON.stringify(o)).digest("hex");
// Captured from the actual E3 release before simplifying route queries.
// Layout version does not change, so exact saved contact indexes matter.
const prior=[
  [0,"6dc55cce5ba436784be3fd18c79e45747a279ba6eda71a26a6b401ea978d4073","4f5c08787dfaebf77c376cd1f652d66c5a5e8d8b3732c0ccbff88c7ef8234bf6","b217451acd7b0d071e1ab81c83cd8f76521018f81a8f024526ccae9970d6547f"],
  [7,"47797566e24ff15988bb273914c1a97d045ed0881f245573c80a7bcd251b7989","bfa34dbc110eb6b6b980cfcd07379773cf79874509b45d451834126a69a405b2","0e5e6387edc6872cfe1c09a30deb30b9cf411d732d1734aac111658ab4e121e4"],
  [42,"7e4d2b9483e058f395af17e821cc2c96771ab12dd3dcc9538eeeccab633f3108","f711aaede4f3603f983b30b6c62e0dbbc51acfa7b9c56fa12d6e00c662191bcf","1f0e0e1c7cc1bca39b9af6504b8e20e17f5615a81f1317c457662c57ee438564"],
  [123,"f5662348baa5770f0d008afec390e50446a2d45cdae113a966d37318968eea17","eb19b4554642f50c702e6a6dc28b12c8214a0402573f6f1b0114fe62164b2552","e959f4cac68cb44bcd800195d18e30b0e52aa0da6d7af2453d1c6a3b8d454237"]
];
test("four seeds preserve every resource, shared graph and ten minutes of regional decisions",()=>{
  for(const [seed,graph,resource,expected] of prior){
    const layout=generateLayout(seed),w=createWorld(seed,layout);
    assert.equal(hash(w.wildlife),graph,seed+" graph");assert.equal(hash(w.items),resource,seed+" items");
    const before=grassCatalogMetrics(layout.grass),pockets=fireflyPockets(layout),mask=dirtMaskForLayout(layout);
    assert.deepEqual(grassCatalogMetrics(layout.grass),before,"dusk must never generate cold grass");
    assert.equal(pockets.length,fireflySettings.groups);assert(pockets.filter(p=>p.wet).length>=2);
    for(const p of pockets){
      assert.equal(surfaceAt(p.x,p.z,mask).kind,"grass");assert(clearOfSteepTerrain(p.x,p.z,.25));
      assert(!(waterAt(p.x,p.z)?.depth>.02));assert(!layout.solidHulls.some(h=>hullContains(h,p.x,p.z,.25)));
    }
    assert.deepEqual(fireflyPockets(layout),pockets);
    assert.deepEqual(grassCatalogMetrics(layout.grass),before);
    joinPlayer(w,"p");const trace=createHash("sha256");
    for(let tick=0;tick<=600*60;tick+=6){w.tick=tick;advanceWildlife(w,layout);trace.update(JSON.stringify(wildlifeCheckpoint(w.wildlife)));}
    assert.equal(trace.digest("hex"),expected,seed+" decision trace");
  }
});
test("eight persistent approaching players preserve the exact frightened wildlife trace",()=>{
  const layout=generateLayout(0),w=createWorld(0,layout),animals=Object.values(w.wildlife),rabbits=animals.filter(f=>f.species==="rabbit"),players=Array.from({length:8},(_,i)=>joinPlayer(w,"p"+i)),trace=createHash("sha256");
  for(let i=0;i<1200;i++){
    w.tick=i*6;
    for(const [j,p] of players.entries()){
      const f=rabbits[j%rabbits.length],a=f.nodes[f.node],angle=i*.07+j*.6,r=1.20+(i%80<45?0:4),x=a.x+Math.cos(angle)*r,z=a.z+Math.sin(angle)*r;
      Object.assign(p.motion.position,{x,z,y:surfaceAt(x,z).y});p.motion.step={average:i%80<45?2.8:.2};p.motion.idleTime=0;
    }
    advanceWildlife(w,layout);trace.update(JSON.stringify(wildlifeCheckpoint(w.wildlife)));
  }
  assert.equal(trace.digest("hex"),"b59231053fbd84f1a342197355a6bd267b1662ca36b4e76bccc75ad256dbd915");
});
test("reverse contact topology is reused for stable networks, but temporary graphs stay mutable",()=>{
  const f={nodes:[{}, {}, {}],links:[[{to:1}],[],[]]};
  assert.deepEqual(stepsTo(f,(_,i)=>i===2),[-1,-1,0]);
  f.links[1].push({to:2});assert.deepEqual(stepsTo(f,(_,i)=>i===2),[2,1,0]);
  const index=reverseContacts(f,true);assert.equal(reverseContacts(f),index);
  const temporary={nodes:[...f.nodes,{}],links:[...f.links.map(ls=>ls.slice()),[]]};temporary.links[2].push({to:3});
  assert.deepEqual(stepsTo(temporary,(_,i)=>i===3),[3,2,1,0]);assert.equal(reverseContacts(f),index);
});
