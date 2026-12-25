import test from "node:test";
import assert from "node:assert/strict";
import {createMotion,advanceMotion,jumpSettings} from "../src/game/motor.js";
import {solidHull,hullContains,bodyRadius,supportOn} from "../src/game/collision.js";
import {surfaceAt} from "../src/environment/terrain.js";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,createSession,joinPlayer,setInput,execute,snapshot,restoreWorld} from "../src/game/world.js";

const dt=1/60,base=surfaceAt(0,0).y;
function platform(x,z,rx,rz,height){
  const points=[[-rx,-rz],[rx,-rz],[rx,rz],[-rx,rz]].flatMap(([dx,dz])=>[{x:x+dx,y:base,z:z+dz},{x:x+dx,y:base+height,z:z+dz}]);
  return solidHull(points,x,z,{id:"platform",indices:[1,3,5,1,5,7]});
}
function tick(m,d,jumpId=0,obstacles=[],carrying=null,allowed=true){
  advanceMotion(m,dt,d,false,carrying,undefined,null,obstacles,jumpId,allowed);
}
test("jump responds on the first tick, has a physical apex and one landing per press",()=>{
  const m=createMotion(),zero={x:0,z:0};let peak=m.position.y,landings=0,last=null;
  for(let i=0;i<100;i++){
    tick(m,zero,1);peak=Math.max(peak,m.position.y);
    if(i===0)assert(m.traversal?.kind==="air"&&m.position.y>base);
    if(m.traversal?.kind==="landing"&&last!=="landing")landings++;
    last=m.traversal?.kind;
  }
  assert(Math.abs(peak-base-jumpSettings.velocity**2/(2*jumpSettings.gravity))<.01);
  assert.equal(landings,1);assert.equal(m.position.y,base);assert.equal(m.traversal,null);
  tick(m,zero,2);assert(m.traversal?.kind==="air");
});
test("jump and terrain elevation are authoritative; slope walking keeps world foot heights",()=>{
  const m=createMotion(5.6,2.4,0);const d={x:1,z:0};
  for(let i=0;i<90;i++)tick(m,d,i===0?1:0);
  assert(Math.abs(m.position.y-surfaceAt(m.position.x,m.position.z).y)<1e-8);
  assert(Math.hypot(m.position.x-5.6,m.position.z-2.4)>1);
  for(const f of Object.values(m.feet))assert(Math.abs(f.point.y-surfaceAt(f.point.x,f.point.z).y)<1e-8);
});
test("valid low crown accepts a landing and walk-off fall; tall obstacles still block",()=>{
  for(const height of [.23,1]){
    const h=platform(0,-.9,.58,.48,height),m=createMotion(),d={x:0,z:-1};
    let firstLanding=null,stood=false,walkedOff=false;
    for(let i=0;i<110;i++){
      tick(m,d,1,[h]);
      if(m.traversal?.kind==="landing"&&!firstLanding)firstLanding=m.supportId;
      if(m.supportId===h.id)stood=true;
      if(stood&&m.traversal?.kind==="air"&&!m.traversal.jump)walkedOff=true;
      if(m.supportId==="ground"&&m.position.y<h.maxY-.01)assert(!hullContains(h,m.position.x,m.position.z,bodyRadius-.004));
    }
    assert.equal(firstLanding,height<.5?h.id:"ground");
    if(height<.5){assert(stood&&walkedOff);assert(m.position.z<h.minZ);}
    else assert(m.position.z>h.maxZ-bodyRadius-.005);
  }
});
test("one-shot jump is buffered near landing, not retriggered by held or old input; pot and transfers block it",()=>{
  const m=createMotion(),zero={x:0,z:0};
  tick(m,zero,1,[],"pot");assert(!m.traversal);
  tick(m,zero,1);assert(!m.traversal);tick(m,zero,2,[],null,false);assert(!m.traversal);
  tick(m,zero,3);assert(m.traversal);
  for(let i=0;i<22;i++)tick(m,zero,3);
  tick(m,zero,4);for(let i=0;i<60;i++)tick(m,zero,4);
  assert.equal(m.traversalSerial,1);
  tick(m,zero,5);assert(m.traversal?.kind==="air");
});
test("world session rejects item actions during flight and restores the same jump midair",()=>{
  const w=createWorld(),p=joinPlayer(w,"jumper"),s=createSession(w);
  setInput(w,p.id,{x:0,z:0,jumpId:1});s.tick();
  assert(p.motion.traversal?.kind==="air");assert(!execute(w,p.id,1,{type:"pickup",id:"stick-0"}).ok);
  const copy=restoreWorld(snapshot(w)),replica=createSession(copy);
  for(let i=0;i<70;i++){s.tick();replica.tick();}
  assert.deepEqual(s.snapshot(),replica.snapshot());assert.equal(p.motion.traversal,null);
});

test("a late buffered press launches once on landing; no long horizontal snaps near seeded props",()=>{
  const zero={x:0,z:0},m=createMotion();tick(m,zero,1);
  while(m.traversal?.kind==="air"&&m.traversal.elapsed<.54)tick(m,zero,1);
  tick(m,zero,2);for(let i=0;i<65;i++)tick(m,zero,2);
  assert.equal(m.traversalSerial,2);
  for(let seed=0;seed<4;seed++){
    const l=generateLayout(seed);
    for(const h of l.solidHulls)for(let i=0;i<8;i++){
      const a=i*Math.PI/4,dx=Math.cos(a),dz=Math.sin(a);let distance=Infinity;
      for(const e of h.edges){const d=e.nx*dx+e.nz*dz;if(d>1e-8)distance=Math.min(distance,(e.offset+bodyRadius-e.nx*h.x-e.nz*h.z)/d);}
      const actor=createMotion(h.x+dx*(distance+.25),h.z+dz*(distance+.25),Math.atan2(dx,dz));
      if(l.solidHulls.some(k=>hullContains(k,actor.position.x,actor.position.z,bodyRadius)))continue;
      for(let t=0;t<90;t++){
        const before={...actor.position};tick(actor,{x:-dx,z:-dz},1,l.solidHulls);
        assert(Math.hypot(actor.position.x-before.x,actor.position.z-before.z)<.12);
        if(actor.supportId==="ground")assert(!l.solidHulls.some(k=>hullContains(k,actor.position.x,actor.position.z,bodyRadius-.004)));
      }
    }
  }
});
