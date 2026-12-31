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
import {terrainHeight,groundSurface,localGroundProfile,terrainStep,terrainTileDescriptors,terrainTileData} from "../src/environment/terrain.js";
import {hollowBankProfile,hollowBankEnvelopes} from "../src/environment/hollow-bank.js";
import {hullContains} from "../src/game/collision.js";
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
  assert.deepEqual(layout.items.filter(i=>pointSpace(i)!==hollowSpace),old.items.map(i=>
    i.supportId==="ground"&&localGroundProfile(d.hulls,i.x,i.z)?{...i,surfaceY:groundSurface(d.hulls,i.x,i.z).y}:i));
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

test("root mouths replace only lattice-aligned terrain cells and join all outside edges",()=>{
  const tiles=terrainTileDescriptors();
  for(const [m,dir] of [[h.upper,1],[h.lower,-1]]){
    const art=entranceGeometry(m,dir),geo=art.shell,b=art.bounds;
    assert.equal(Boolean(art.cliff),dir===-1);
    assert(geo.indices.length/3<1600);
    assert(art.recess.indices.length>0&&art.foundation.indices.length>0&&art.boreFloor.indices.length>0);
    // The entire dark liner stays under the terrain crown. It may not
    // intersect the visible roof and create black polygons from behind.
    for(let i=0;i<art.recess.positions.length;i+=3){
      const [x,y,z]=art.recess.positions.slice(i,i+3);
      assert(art.contact(x,z)>=y-.025);
    }
    for(const k of ["minX","maxX","minZ","maxZ"])assert(Math.abs(b[k]/terrainStep-Math.round(b[k]/terrainStep))<1e-8);
    let removed=0;
    for(const tile of tiles.filter(t=>t.bounds.maxX>b.minX&&t.bounds.minX<b.maxX&&t.bounds.maxZ>b.minZ&&t.bounds.minZ<b.maxZ)){
      removed+=(terrainTileData(tile,1).indices.length-terrainTileData(tile,1,[b]).indices.length)/6;
    }
    assert.equal(removed,(b.maxX-b.minX)*(b.maxZ-b.minZ)/terrainStep**2);
    for(const g of [geo,art.recess,art.face,art.foundation,art.boreFloor]){
      assert(g.positions.every(Number.isFinite));assert(g.colors.every(Number.isFinite));
      assert.equal(g.colors.length,g.positions.length/3*4);
      assert(g.indices.every(i=>Number.isInteger(i)&&i>=0&&i<g.positions.length/3));
    }
    for(const row of [...art.rows,...art.apronRows]){
      for(const [x,y,z] of [row[0][0],row.at(-1)[0]])assert(Math.abs(y-terrainHeight(x,z))<1e-7);
    }
    for(const [p] of [...art.rows.at(-1),...art.apronRows[0]])assert(Math.abs(p[1]-terrainHeight(p[0],p[2]))<1e-7);
    // On the centerline the original walkable approach stays level until
    // the aperture plane; the roof is high, and the bore floor is present.
    assert.equal(art.apronRows[0].length,art.rows[0].length);
    assert(Math.abs(art.contact(art.approach,m.z)-terrainHeight(art.approach,m.z))<1e-6);
    assert(art.contact(art.front,m.z)<m.y+1.35);
    assert(art.aperture.some(q=>Math.abs(q.v)<1e-5&&q.p[1]-art.ground(art.front,m.z)>1.65));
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
test("both mouths remain grounded on other seeded entrance locations",()=>{
  for(const [x,z,dir,treeX,treeZ] of [[-27.3196,8.1300,1,-23.9196,6.13],[-19.5,19.5,-1,undefined,undefined],[-34.2030,15.5960,1,-30.8030,13.596],[-20,23.5,-1,undefined,undefined]]){
    const y=terrainHeight(x,z),m={x,z,y,treeX,treeZ},p=hollowBankProfile(m,dir),g=entranceGeometry(m,dir,p);
    assert(g.rows.at(-1).every(([q])=>Math.abs(q[1]-terrainHeight(q[0],q[2]))<1e-7));
    for(let i=0;i<g.shell.positions.length/3;i++){
      assert.equal(g.shell.uvs[i*2],(g.shell.positions[i*3]+100)/200);
      assert.equal(g.shell.uvs[i*2+1],(g.shell.positions[i*3+2]+100)/200);
    }
    assert(g.recess.positions.every(Number.isFinite));
    assert(g.recess.indices.every(i=>i>=0&&i<g.recess.positions.length/3));
    assert(hollowBankEnvelopes(m,dir,p).length<=3);
  }
});
test("root bank collision envelopes avoid the portal approach and remain bounded",()=>{
  for(const [name,m,dir] of [["upper",h.upper,1],["lower",h.lower,-1]]){
    const bank=h.outdoor.filter(q=>q.id.startsWith("hollow:"+name+":bank:"));
    assert(bank.length<=3);
    for(const q of bank){
      assert(!q.traversable&&!q.render);
      for(const u of [0,.5,1,1.5,2])assert(!hullContains(q,m.x-dir*u,m.z,.25));
    }
  }
});
test("a cliff mouth does not lift unrelated lower ground or bury its nearby loose stone",()=>{
  const m={x:-20,z:-18.5,y:terrainHeight(-20,-18.5)},x=-18.524171554483473,z=-15.823910929262638,
    p=hollowBankProfile(m,-1);
  assert(Math.abs(p.contact(x,z)-terrainHeight(x,z))<.02);
  assert(p.rows.at(-1).every(([q])=>Math.abs(q[1]-terrainHeight(q[0],q[2]))<1e-7));
});

test("entrance is a real descent shared by both authoritative feet and rendering",()=>{
  for(const [m,dir,p] of [[h.upper,1,h.portals[0]],[h.lower,-1,h.portals[1]]]){
    const art=entranceGeometry(m,dir),q=groundSurface(d.hulls,m.x,m.z);
    assert(q.y<terrainHeight(m.x,m.z)-.75);
    assert(Math.abs(q.y-p.out.y)<.01);
    assert(Math.abs(q.y-supportBelow(d.hulls,m.x,m.z,q.y+.05).y)<.01);
    const contact=resolveItemSurface(d.hulls,{x:m.x-dir*1.45,z:m.z,supportId:"ground"},"stick");
    assert(contact);assert(Math.abs(contact.surfaceY-groundSurface(d.hulls,contact.x,contact.z).y)<.01);
    assert(art.contact(art.front,m.z)-terrainHeight(art.front,m.z)<1.35);
    assert(art.ground(art.approach,m.z)>art.ground(m.x,m.z)+.55);
    for(const g of [art.foundation,art.boreFloor])for(let i=0;i<g.positions.length;i+=3){
      const [x,y,z]=g.positions.slice(i,i+3);assert(Math.abs(y-art.ground(x,z))<1e-6);
    }
  }
});

test("both banks have substantial shoulders and the cliff crown connects to rising ground without a tube-like dip",()=>{
  for(const [m,dir] of [[h.upper,1],[h.lower,-1]]){
    const p=hollowBankProfile(m,dir),f=p.front;
    // Material thickness beside the bore; the arch no longer ends in
    // a thin free-standing edge at its feet.
    for(const side of [-1,1]){
      const z=m.z+side*1.20;
      assert(p.contact(f,z)-p.ground(f,z)>.35);
      assert(p.contact(f,z)-terrainHeight(f,z)>.14);
    }
    if(dir<0){
      const crest=Array.from({length:9},(_,i)=>p.contact(f+dir*i*.25,m.z));
      assert(Math.min(...crest)>=crest[0]-.18);
    }
    const art=entranceGeometry(m,dir,p);
    // The dark bore floor is welded; every position has a single vertex
    // rather than four independently lit copies at cell boundaries.
    const keys=new Set();
    for(let i=0;i<art.boreFloor.positions.length;i+=3){
      const key=art.boreFloor.positions.slice(i,i+3).join(":");
      assert(!keys.has(key));keys.add(key);
    }
  }
});
