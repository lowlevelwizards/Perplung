import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout} from "../src/game/layout.js";
import {dungeonLayout,portalCrossing} from "../src/game/dungeon-layout.js";
import {forestSpace,hollowSpace,pointSpace,hollowSection,hollowOrigin,hollowLength,chartAt,chartContains} from "../src/game/spaces.js";
import {createWorld,createSession,restoreWorld,persistentCheckpoint,advancePlayerMotion,movementMode} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {hollowFloorShape,entranceGeometry,bankMoss} from "../src/environment/hollow-render.js";
import {resolveItemSurface,pickupReachable} from "../src/game/item-surfaces.js";
import {renewableSources} from "../src/game/forage-growth.js";
import {terrainHeight} from "../src/environment/terrain.js";
import {supportBelow} from "../src/game/collision.js";
const layout=generateLayout(0),d=dungeonLayout(layout),h=d.hollow;
test("root hollow is an actual shortcut with two checked forest anchors and exact physical floor",()=>{
  assert(h);assert(h.surfaceDistance>=28);assert(h.upper.y-h.lower.y>2.7);
  assert.equal(h.portals.length,2);
  for(const p of h.portals){assert.equal(pointSpace(p.out),forestSpace);assert.equal(pointSpace(p.inside),hollowSpace);}
  const floor=hollowFloorShape();
  for(let i=0;i<floor.positions.length;i+=3){const [x,y,z]=floor.positions.slice(i,i+3);assert(Math.abs(y-hollowSection(x).y)<1e-8);assert(chartContains(chartAt(x,z),x,z,-1e-7));}
  assert(!resolveItemSurface(d.hulls,{x:hollowOrigin+8,z:5,supportId:"ground"},"stick"));
  assert.equal(supportBelow(d.hulls,169,-1.1,2)?.id,"hollow:bridge");
  const old=generateLayout(0,43);assert.deepEqual(layout.placements,old.placements);
  assert.deepEqual(layout.items.filter(i=>pointSpace(i)!==hollowSpace),old.items);
  assert.deepEqual(d.portal,dungeonLayout(old).portal);
  const saved=persistentCheckpoint(createWorld(0,old));saved.version=85;
  const migrated=restoreWorld(saved);assert.equal(migrated.layoutVersion,44);
  assert.equal(migrated.items["hollow:mushroom:0"].location.type,"ground");
  assert.equal(migrated.items["cave:relic"].location.type,"ground");
});
test("oriented crossing preserves lateral position and rotates actual heading",()=>{
  const portal={id:"test",out:{x:0,z:0,y:0,nx:0,nz:1},inside:{x:hollowOrigin+1,z:0,y:hollowSection(hollowOrigin+1).y,nx:-1,nz:0}};
  const a={x:.2,z:-.1,y:0},b={x:.2,z:.1,y:0},hit=portalCrossing(portal,a,b,{supportId:"ground",yaw:Math.PI});
  assert(hit);assert.equal(hit.spaceId,hollowSpace);assert(Math.abs(hit.z+.2)<1e-8);
  assert(Math.abs(Math.sin(hit.yaw)+1)<1e-8);
  assert(!portalCrossing(portal,b,a,{supportId:"ground"}));
});
const step=(s,p,x,z,until,n=2400)=>{let i=0;for(;i<n&&!until();i++){s.input(p.id,{x,z});s.tick();}assert(until(),JSON.stringify(p.motion.position));return i;};
test("walk both ways and keep a carried item through crossings, prediction and reconnect",()=>{
  const w=createWorld(0,layout),s=createSession(w),p=s.join("p"),q=s.join("q"),stick=w.items["stick-0"];
  p.motion=createMotion(stick.x,stick.z,0);assert(s.command(p.id,p.lastSequence+1,{type:"pickup",id:stick.id}).ok);
  p.motion=createMotion(h.upper.x-1.6,h.upper.z,-Math.PI/2);
  step(s,p,.65,0,()=>pointSpace(p.motion.position)===hollowSpace);
  assert.equal(p.slots[0],stick.id);const predict=structuredClone(p.motion);
  advancePlayerMotion(predict,1/60,{x:.65,z:0},movementMode(w,p));s.input(p.id,{x:.65,z:0});s.tick();assert.deepEqual(p.motion,predict);
  step(s,p,.65,0,()=>pointSpace(p.motion.position)===forestSpace);
  assert(Math.hypot(p.motion.position.x-h.lower.x,p.motion.position.z-h.lower.z)<1);
  step(s,p,-.65,0,()=>pointSpace(p.motion.position)===hollowSpace,300);
  const copy=restoreWorld(persistentCheckpoint(w));assert.equal(pointSpace(copy.players.p.motion.position),hollowSpace);assert.equal(copy.players.p.slots[0],stick.id);
  assert(!pickupReachable(q.motion.position,w.items["hollow:mushroom:0"],d.hulls));
  step(s,p,-.65,0,()=>pointSpace(p.motion.position)===forestSpace);
  assert(Math.hypot(p.motion.position.x-h.upper.x,p.motion.position.z-h.upper.z)<1);
  assert.equal(p.motion.spaceSerial,4);assert.equal(pointSpace(q.motion.position),forestSpace);
});
test("new mushrooms use shared renewal source budget and preserve existing cave resources",()=>{
  const c=renewableSources(layout),items=layout.items.filter(i=>pointSpace(i)===hollowSpace);
  assert.equal(items.length,2);
  for(const item of items){assert.equal(c.sources.get(item.id).space,hollowSpace);assert.equal(resolveItemSurface(d.hulls,item,item.kind).supportId,"ground");}
  assert.equal(c.totals.get("root-hollow:mushroom"),2);
  assert.equal(c.totals.get("limestone-cave:mushroom"),3);
});

test("root mouths use a continuous grounded bank and mineral cliff instead of closure boxes",()=>{
  for(const [m,dir] of [[h.upper,1],[h.lower,-1]]){
    const art=entranceGeometry(m,dir),geo=art.shell;
    assert.equal(Boolean(art.cliff),dir===-1);
    assert(geo.indices.length/3<400);
    for(const g of [geo,dir===1?bankMoss(art.rows):art.recess]){
      assert(g.positions.every(Number.isFinite));assert(g.colors.every(Number.isFinite));
      assert.equal(g.colors.length,g.positions.length/3*4);
      assert(g.indices.every(i=>Number.isInteger(i)&&i>=0&&i<g.positions.length/3));
    }
    for(const row of art.rows){const [x,y,z]=row.at(-1)[0];assert(y<=terrainHeight(x,z)-.025);}
    // Side feet are grounded too. The top arch must not be a standing
    // rectangular slab: the bank is buried around the entire far rim.
    if(dir===1)for(const row of [art.rows[0],art.rows.at(-1)])for(const [p] of row){
      assert(p[1]<=terrainHeight(p[0],p[2])-.025);
    }
  }
});
