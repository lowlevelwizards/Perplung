import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout} from "../src/game/layout.js";
import {dungeonLayout,portalCrossing} from "../src/game/dungeon-layout.js";
import {forestSpace,hollowSpace,pointSpace,hollowSection,hollowOrigin,hollowLength,chartAt,chartContains} from "../src/game/spaces.js";
import {createWorld,createSession,restoreWorld,persistentCheckpoint,advancePlayerMotion,movementMode} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {hollowFloorShape,entranceGeometry,hollowVaultShape} from "../src/environment/hollow-render.js";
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
    assert(art.recess.indices.length>0);
    // The exposed crown should face the sky in Babylon left-handed winding.
    let ny=0;for(let i=0;i<geo.indices.length;i+=3){const [a,b,c]=geo.indices.slice(i,i+3).map(k=>geo.positions.slice(k*3,k*3+3));if(Math.min(a[1],b[1],c[1])<m.y+1.7)continue;ny+=(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);}assert(ny>0);
    for(const g of [geo,art.recess]){
      assert(g.positions.every(Number.isFinite));assert(g.colors.every(Number.isFinite));
      assert.equal(g.colors.length,g.positions.length/3*4);
      assert(g.indices.every(i=>Number.isInteger(i)&&i>=0&&i<g.positions.length/3));
    }
    for(const row of art.rows){const [x,y,z]=row.at(-1)[0];assert(y<=terrainHeight(x,z)-.025);}
    // Side feet are grounded too. The top arch must not be a standing
    // rectangular slab: the bank is buried around the entire far rim.
    for(const row of [art.rows[0],art.rows.at(-1)])for(const [p] of row){
      assert(p[1]<=terrainHeight(p[0],p[2])-.025);
    }
  }
});

test("vault joins the passage, spans every walkable station and does not alter the physical floor",()=>{
  const g=hollowVaultShape(),floor=hollowFloorShape();
  assert.equal(g.positions.length,floor.positions.length);
  assert(g.indices.length<3000);
  for(let i=0;i<g.positions.length;i+=3){
    const [x,y,z]=g.positions.slice(i,i+3),section=hollowSection(x);
    assert.equal(x,floor.positions[i]);assert(y>section.y+2.25);
    assert(Math.abs(z-section.center)<=section.width+.4);
  }
  // Shared physical chart remains independent of the cutaway roof.
  assert.equal(hollowSection(hollowOrigin+5).y,1.2);
});
test("both mouth profiles are terrain matched and have a fully capped curved recess",()=>{
  for(const [x,z,dir,treeX,treeZ] of [[-27.3196,8.1300,1,-23.9196,6.13],[-19.5,19.5,-1,undefined,undefined],[-34.2030,15.5960,1,-30.8030,13.596],[-20,23.5,-1,undefined,undefined]]){
    const y=terrainHeight(x,z),g=entranceGeometry({x,z,y,treeX,treeZ},dir);
    assert(g.rows.every(row=>row.at(-1)[0][1]<terrainHeight(row.at(-1)[0][0],row.at(-1)[0][2])));
    for(let i=0;i<g.shell.positions.length/3;i++){
      assert.equal(g.shell.uvs[i*2],(g.shell.positions[i*3]+100)/200);
      assert.equal(g.shell.uvs[i*2+1],(g.shell.positions[i*3+2]+100)/200);
    }
    assert(g.recess.positions.every(Number.isFinite));
    assert(g.recess.indices.every(i=>i>=0&&i<g.recess.positions.length/3));
  }
});
