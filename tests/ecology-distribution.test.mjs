import {pointSpace,forestSpace} from "../src/game/spaces.js";
import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,persistentCheckpoint,restoreWorld} from "../src/game/world.js";
import {pickupReachable} from "../src/game/item-surfaces.js";
import {surfaceAt} from "../src/environment/terrain.js";
import {bodyRadius,hullContains} from "../src/game/collision.js";
import {grassCatalogMetrics} from "../src/environment/grass-catalog.js";
import {around,nearbyHulls} from "../src/game/spatial.js";
const band=p=>Math.min(3,Math.floor(Math.max(Math.abs(p.x),Math.abs(p.z))/12));
const loose=l=>l.items.filter(i=>pointSpace(i)===forestSpace&&["stick","branch","forkedStick","stone","mushroom"].includes(i.kind));
const hash=o=>createHash("sha256").update(JSON.stringify(o)).digest("hex");
test("natural habitat distribution fills the missing woodland band without multiplying populations",()=>{
  let oldCentral=0,newCentral=0;
  for(const seed of [0,7,42,123]){
    const old=generateLayout(seed,40),l=generateLayout(seed),items=loose(l),before=loose(old);
    const a=createWorld(seed,old),w=createWorld(seed,l);
    assert(items.filter(i=>band(i)===1).length>=12);
    assert(items.filter(i=>band(i)===0).length<before.filter(i=>band(i)===0).length);
    assert(items.length<=before.length*1.2&&items.length>=before.length*.85);
    assert.equal(l.items.filter(i=>i.kind==="pot").length,1);
    assert.equal(new Set(l.items.map(i=>i.id)).size,l.items.length);
    for(const k of ["stick","stone","mushroom"]){
      const counts=new Map(),rows=k==="stick"?[...l.placements.stick,...l.placements.branch,...l.placements.forkedStick]:l.placements[k];
      for(const r of rows)if(r.anchorId)counts.set(r.anchorId,(counts.get(r.anchorId)??0)+1);
      assert([...counts.values()].every(n=>n<=(k==="mushroom"?2:1)),k);
    }
    for(const item of items.filter(i=>band(i)===1)){
      const canReach=[.28,.45,.63,.80].some(r=>Array.from({length:16},(_,i)=>i*Math.PI/8).some(t=>{
        const x=item.x+r*Math.cos(t),z=item.z+r*Math.sin(t);
        if(nearbyHulls(l.solidHulls,around(x,z,bodyRadius)).some(h=>hullContains(h,x,z,bodyRadius)))return false;
        return pickupReachable({x,z,y:surfaceAt(x,z).y},item,l.solidHulls);
      }));
      assert(canReach,seed+":"+item.id+" inaccessible");
    }
    const oldAnimals=Object.values(a.wildlife),animals=Object.values(w.wildlife);
    assert(animals.length<=32&&animals.length>=28);
    const metrics=grassCatalogMetrics(l.grass);assert(metrics.builds<16&&!metrics.flattened&&metrics.resident<=12);
    oldCentral+=oldAnimals.filter(f=>band(f.nodes[f.node])===0).length;
    newCentral+=animals.filter(f=>band(f.nodes[f.node])===0).length;
    assert(animals.filter(f=>band(f.nodes[f.node])>=2).length>=10);
    assert.equal(animals.filter(f=>f.species==="dragonfly").length,8);
    for(const f of animals){assert(f.nodes[f.node]);assert(f.links[f.node].length);assert(f.habitats.length>=2);}
    const copy=restoreWorld(persistentCheckpoint(w));assert.deepEqual(copy.items,w.items);assert.deepEqual(copy.wildlife,w.wildlife);
    console.log(seed,"loose",before.length,items.length,"middle",items.filter(i=>band(i)===1).length,"animals",animals.length);
  }
  assert(newCentral<oldCentral*.75);
});
test("v80 saves restore v40 item identities and wildlife graphs without re-seeding",()=>{
  const old=createWorld(0,generateLayout(0,40));
  assert.equal(hash(old.wildlife),"9567dd333219e7ed3508c8638941fbac6453cee509060e19cd95fe6bc1210189");
  const cp=persistentCheckpoint(old);cp.version=80;
  const copy=restoreWorld(cp);assert.equal(copy.layoutVersion,40);assert.deepEqual(copy.items,old.items);assert.deepEqual(copy.wildlife,old.wildlife);
});
