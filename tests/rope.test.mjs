import test from "node:test";
import assert from "node:assert/strict";
import {createWorld,createSession,joinPlayer,execute,restoreWorld,persistentCheckpoint,advancePlayerMotion} from "../src/game/world.js";
import {generateLayout} from "../src/game/layout.js";
import {createMotion} from "../src/game/motor.js";
import {ropeAnchor,ropeCurve,ropeTravelPlan,ropeLength,ropeLimitDrive,pointOnRope} from "../src/game/rope.js";
import {regionalCrossings} from "../src/environment/terrain-relief.js";
import {surfaceAt} from "../src/environment/terrain.js";
const put=(p,x,z,yaw=0)=>Object.assign(p.motion,createMotion(x,z,yaw));
const cmd=(w,p,c)=>execute(w,p.id,p.lastSequence+1,c);
const ticks=(s,n)=>{for(let i=0;i<n;i++)s.tick();};
function fixture(seed=0){const l=generateLayout(seed),w=createWorld(seed,l),p=joinPlayer(w,"test"),s=createSession(w);return {l,w,p,s};}
function take(f){const {w,p}=f,item=w.items["rope-0"];assert(item);put(p,item.x,item.z);assert(cmd(w,p,{type:"pickup",id:item.id}).ok);return item;}
function attach(f,item,anchor){put(f.p,anchor.stand.x,anchor.stand.z);assert(cmd(f.w,f.p,{type:"ropeAttach",id:item.id,slot:f.p.selected,anchorId:anchor.id,side:anchor.side}).ok);}
function travel(f,item,end){
  const {w,p,l,s}=f,plan=ropeTravelPlan(item,l.solidHulls);assert(plan);
  const from=plan[end],to=plan[end==="a"?"b":"a"];put(p,from.x,from.z);
  assert(cmd(w,p,{type:"ropeMount",id:item.id,end}).ok);
  for(let i=0;i<1200&&p.motion.traversal;i++){
    const a=p.motion.traversal,delta=end==="a"?1:-1,b=pointOnRope(a.plan.points,Math.max(0,a.progress-.2)),c=pointOnRope(a.plan.points,Math.min(a.plan.length,a.progress+.2)),len=Math.hypot(c.x-b.x,c.z-b.z)||1;
    s.input(p.id,{x:delta*(c.x-b.x)/len,z:delta*(c.z-b.z)/len});s.tick();
  }
  assert(!p.motion.traversal,"reaches safe dismount");
  assert(Math.hypot(p.motion.position.x-to.x,p.motion.position.z-to.z)<.35);
  assert(Math.abs(p.motion.position.y-to.y)<.10);
}
test("one coil attaches, unspools, falls down the real highwoods cliff, climbs both ways and is recovered",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:high",7);
  attach(f,item,a);assert.equal(p.slots[4],item.id);assert(item.rope.a);assert(!item.rope.b);
  const [x,z]=regionalCrossings.escarpment.upper,[ex,ez]=regionalCrossings.escarpment.lower;put(p,x,z);
  assert(cmd(w,p,{type:"drop",id:item.id,slot:4,point:{x:ex,z:ez,supportId:"ground",surfaceY:surfaceAt(ex,ez).y}}).ok);
  assert(item.rope.fall);assert.equal(item.location.type,"transfer");ticks(s,140);
  assert.equal(item.location.type,"ground");assert(!item.rope.fall);assert(item.rope.grounded);
  assert(ropeCurve(a,item.rope.end,l.solidHulls).length<ropeLength);
  assert.equal(ropeTravelPlan(item,l.solidHulls).type,"climb");
  const saved=restoreWorld(persistentCheckpoint(w));assert.deepEqual(saved.items[item.id].rope,item.rope);
  travel(f,item,"b");travel(f,item,"a");
  put(p,a.stand.x,a.stand.z);assert(cmd(w,p,{type:"ropeUntie",id:item.id,anchorId:a.id}).ok);
  assert(!item.rope&&item.location.type==="inventory"&&p.slots.includes(item.id));
});
test("two ends secure the gorge's real gap and remain one item; competing grabs and unties are rejected",()=>{
  const f=fixture(),{l,w,p}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:north",2),b=ropeAnchor(l.solidHulls,"rope-anchor:south",6);
  attach(f,item,a);put(p,b.stand.x,b.stand.z);
  assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  assert.equal(item.location.type,"rope");assert(!p.slots.includes(item.id));assert.equal(ropeTravelPlan(item,l.solidHulls).type,"balance");
  const other=joinPlayer(w,"other");put(p,a.stand.x,a.stand.z);assert(cmd(w,p,{type:"ropeMount",id:item.id,end:"a"}).ok);put(other,b.stand.x,b.stand.z);
  assert(!cmd(w,other,{type:"ropeUntie",id:item.id,anchorId:b.id}).ok);
  assert(!cmd(w,other,{type:"ropeMount",id:item.id,end:"b"}).ok);
  // Finish the committed traversal, then recover a free end from the second attachment.
  const s=f.s;for(let i=0;i<850&&p.motion.traversal;i++){
    const d=p.motion.traversal,q=pointOnRope(d.plan.points,Math.max(0,d.progress-.2)),r=pointOnRope(d.plan.points,Math.min(d.plan.length,d.progress+.2)),n=Math.hypot(r.x-q.x,r.z-q.z)||1;
    s.input(p.id,{x:(r.x-q.x)/n,z:(r.z-q.z)/n});s.tick();
  }
  assert(!p.motion.traversal);assert(cmd(w,other,{type:"ropeUntie",id:item.id,anchorId:b.id}).ok);
  assert.equal(other.slots[4],item.id);assert(!item.rope.b);assert(item.rope.a);
});
test("tether progressively limits outward movement and permits reeling back",()=>{
  const a={id:"fake",point:{x:0,y:.5,z:0}},r={a};
  const near={x:11.75,z:0,y:surfaceAt(11.75,0).y};
  assert(ropeLimitDrive(r,near,{x:1,z:0},[]).x<.3);
  assert.equal(ropeLimitDrive(r,near,{x:-1,z:0},[]).x,-1);
});
