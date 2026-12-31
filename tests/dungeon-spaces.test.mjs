import test from "node:test";
import assert from "node:assert/strict";
import {generateLayout} from "../src/game/layout.js";
import {dungeonLayout,portalCrossing} from "../src/game/dungeon-layout.js";
import {caveSpace,forestSpace,pointSpace,caveFloor,caveContains,sameSpace} from "../src/game/spaces.js";
import {createWorld,createSession,restoreWorld,persistentCheckpoint,protocolVersion,movementMode,advancePlayerMotion} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {surfaceAt,terrainHeight,localGroundProfile,groundSurface} from "../src/environment/terrain.js";
import {resolveItemSurface,pickupReachable} from "../src/game/item-surfaces.js";
import {hullContains,supportBelow,ceilingLimit,bodyRadius,climbContact} from "../src/game/collision.js";
const layout=generateLayout(0),d=dungeonLayout(layout),o=d.portal.out;
const move=(s,p,x,z,count,stop=()=>false)=>{for(let i=0;i<count&&!stop();i++){s.input(p.id,{x,z});s.tick();}};
const place=(p,x,z,yaw)=>p.motion=createMotion(x,z,yaw);
const fixture=()=>{const w=createWorld(0,layout),s=createSession(w),p=s.join("p"),q=s.join("q");return {w,s,p,q};};
const command=(s,p,cmd)=>s.command(p.id,p.lastSequence+1,cmd);
test("cave geometry is a separate chart; outdoor layout and item facts remain unchanged",()=>{
  assert.equal(dungeonLayout(layout),d);
  assert.equal(layout.solidHulls.length,381);assert.equal(layout.items.filter(i=>pointSpace(i)===forestSpace).length,165);assert.equal(layout.items.filter(i=>pointSpace(i)===caveSpace).length,6);
  assert.equal(d.outdoor.length,4);assert(d.interior.length>12);
  assert.equal(pointSpace(o),forestSpace);assert.equal(pointSpace(d.portal.inside),caveSpace);
  assert(!sameSpace(o,d.portal.inside));assert.equal(surfaceAt(104,0).y,caveFloor(104));
  assert.equal(surfaceAt(104,0).kind,"dirt");
  assert.equal(terrainHeight(o.x,o.z),o.y);
  assert(caveContains(104,0));
  assert(!resolveItemSurface(d.hulls,{x:104,z:5,supportId:"ground"},"stick"));
  assert(!resolveItemSurface(d.hulls,{x:70,z:0,supportId:"ground"},"stick"));
  assert(!d.outdoor.some(h=>hullContains(h,o.x+.4,o.z,.25)&&!h.overhead));
  assert(d.outdoor.some(h=>h.overhead));
});
test("normal walking enters, explores and exits; another player stays in the forest",()=>{
  const {w,s,p,q}=fixture();const qStart={...q.motion.position};
  place(p,o.x+1.8,o.z,Math.PI/2);
  move(s,p,-.44,0,180,()=>pointSpace(p.motion.position)===caveSpace);
  assert.equal(p.motion.spaceId,caveSpace);assert.equal(p.motion.spaceSerial,1);
  assert.equal(p.motion.supportId,"ground");assert(p.motion.feet.L.grounded&&p.motion.feet.R.grounded);
  assert.deepEqual(q.motion.position,qStart);
  const predicted=structuredClone(p.motion);advancePlayerMotion(predicted,1/60,{x:-.44,z:0},movementMode(w,p));
  s.input(p.id,{x:-.44,z:0});s.tick();assert.deepEqual(p.motion,predicted);
  move(s,p,-.44,0,500,()=>p.motion.position.x<103);
  assert(p.motion.position.x<103&&caveContains(p.motion.position.x,p.motion.position.z));
  assert(Math.abs(p.motion.position.y-caveFloor(p.motion.position.x))<.02);
  move(s,p,.44,0,550,()=>pointSpace(p.motion.position)===forestSpace);
  assert.equal(p.motion.spaceId,forestSpace);assert.equal(p.motion.spaceSerial,2);
  assert(Math.abs(p.motion.position.x-o.x)<1);
  assert.equal(pointSpace(q.motion.position),forestSpace);
});
test("portal requires a grounded, correctly directed and aligned crossing; jump ceiling and walls constrain",()=>{
  const before={x:o.x+.1,z:o.z,y:o.y},after={x:o.x-.1,z:o.z,y:o.y},m={supportId:"ground"};
  assert(portalCrossing(d.portal,before,after,m));assert(!portalCrossing(d.portal,after,before,m));
  assert(!portalCrossing(d.portal,before,{...after,z:o.z+2},m));
  assert(!portalCrossing(d.portal,before,after,{...m,traversal:{kind:"air"}}));
  const {s,p}=fixture();place(p,104,0,0);
  move(s,p,0,-1,250);
  assert(caveContains(p.motion.position.x,p.motion.position.z,.10),JSON.stringify(p.motion.position));
  const start={x:108,y:caveFloor(108),z:0},end={...start,y:start.y+1.5};
  assert(ceilingLimit(d.hulls,start,end)<end.y);
  const shelf=d.interior.find(h=>h.traversable);
  assert.equal(supportBelow(d.hulls,shelf.x,shelf.z,1)?.id,shelf.id);
  place(p,100.2,-.7,0);move(s,p,0,-.44,180,()=>p.motion.supportId===shelf.id);assert.equal(p.motion.supportId,shelf.id);
});
test("carried items persist, drop on the cave floor and cannot be collected across spaces",()=>{
  const {w,s,p,q}=fixture(),stick=w.items["stick-0"];
  place(p,stick.x,stick.z,0);assert(command(s,p,{type:"pickup",id:stick.id}).ok);
  place(p,o.x+1.8,o.z,Math.PI/2);
  move(s,p,-.44,0,180,()=>pointSpace(p.motion.position)===caveSpace);
  move(s,p,-.44,0,150);
  s.input(p.id,{x:0,z:0});for(let i=0;i<80;i++)s.tick();
  assert.equal(p.slots[0],stick.id);
  assert(!command(s,p,{type:"drop",slot:0,id:stick.id,point:{x:0,z:0}}).ok);
  const a=p.motion.position,r=command(s,p,{type:"drop",slot:0,id:stick.id,point:{x:a.x-.40,z:a.z,supportId:"ground"}});
  assert(r.ok,JSON.stringify(r));for(let i=0;i<100;i++)s.tick();
  assert.equal(stick.location.type,"ground");assert.equal(pointSpace(stick),caveSpace);
  assert(!pickupReachable(q.motion.position,stick,d.hulls));assert(!command(s,q,{type:"pickup",id:stick.id}).ok);
  const copy=restoreWorld(persistentCheckpoint(w));
  assert.equal(copy.version,protocolVersion);assert.equal(pointSpace(copy.players.p.motion.position),caveSpace);
  assert.equal(copy.items[stick.id].x,stick.x);assert.equal(copy.items[stick.id].surfaceY,stick.surfaceY);
  place(copy.players.p,stick.x,stick.z,0);copy.players.p.motion.spaceId=caveSpace;
  assert(command(createSession(copy),copy.players.p,{type:"pickup",id:stick.id}).ok);
});
test("legacy E4 checkpoint still loads without moving outdoor belongings",()=>{
  const {w}=fixture(),save=persistentCheckpoint(w);save.version=83;
  const copy=restoreWorld(save);assert.equal(copy.version,protocolVersion);
  assert.deepEqual(copy.items,w.items);assert.deepEqual(copy.players,w.players);
});

test("D3 adds only the authored cave finds; legacy saves migrate without changing forest facts",()=>{
  const old=generateLayout(0,42),caveOnly=generateLayout(0,43),next=layout;
  // Compare the cave release itself: the subsequent hollow release seats
  // nearby exterior items on its real sculpted entrance terrain.
  assert.deepEqual(caveOnly.items.filter(i=>pointSpace(i)===forestSpace),old.items);
  assert.deepEqual(caveOnly.placements,old.placements);
  const before=createWorld(0,old),session=createSession(before),p=session.join("old");
  const stick=before.items["stick-0"];place(p,stick.x,stick.z,0);
  assert(command(session,p,{type:"pickup",id:stick.id}).ok);
  place(p,103,0,0);
  for(const save of [persistentCheckpoint(before),session.snapshot()]){
    save.version=84;
    const migrated=restoreWorld(save);assert.equal(migrated.layoutVersion,next.version);
    for(const [id,item] of Object.entries(before.items)){
      const y=groundSurface(d.hulls,item.x,item.z).y;
      const reseat=item.supportId==="ground"&&item.location.type==="ground"&&localGroundProfile(d.hulls,item.x,item.z)&&
        (save.format==="seed+changes"||Math.abs(y-item.surfaceY)>.001);
      const expected=reseat?{...item,surfaceY:y}:item;
      assert.deepEqual(migrated.items[id],expected);
    }
    assert.deepEqual(migrated.players,before.players);
    assert.equal(Object.keys(migrated.items).length,next.items.length);
    assert.equal(migrated.items["cave:relic"].location.type,"ground");
  }
});
test("the shelf keepsake is reachable on the actual climbable surface, never from the floor or through rock",()=>{
  const {w,s,p,q}=fixture(),item=w.items["cave:relic"],h=d.interior.find(h=>h.id===item.supportId);
  assert.equal(resolveItemSurface(d.hulls,item,item.kind).surfaceY,h.maxY);
  for(let x=item.x-1.1;x<=item.x+1.1;x+=.08)for(let z=item.z-1.1;z<=item.z+1.1;z+=.08){
    if(caveContains(x,z,bodyRadius)&&!d.interior.some(h=>!h.overhead&&hullContains(h,x,z,bodyRadius)))
      assert(!pickupReachable({x,z,y:caveFloor(x)},item,d.hulls),"pickup from floor "+x+","+z);
  }
  place(p,100.2,-.7,0);assert(!command(s,p,{type:"pickup",id:item.id}).ok);
  move(s,p,0,-.44,180,()=>p.motion.supportId===h.id);assert.equal(p.motion.supportId,h.id);
  move(s,p,-.2,-.2,50,()=>pickupReachable(p.motion.position,item,d.hulls));
  assert(pickupReachable(p.motion.position,item,d.hulls),JSON.stringify(p.motion.position));
  assert(command(s,p,{type:"pickup",id:item.id}).ok);
  assert(!command(s,q,{type:"pickup",id:item.id}).ok);
  const copy=restoreWorld(persistentCheckpoint(w));assert.equal(copy.items[item.id].location.playerId,p.id);
  assert.equal(Object.values(copy.items).filter(i=>i.id===item.id).length,1);
});
