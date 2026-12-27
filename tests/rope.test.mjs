import test from "node:test";
import assert from "node:assert/strict";
import {createWorld,createSession,joinPlayer,execute,restoreWorld,persistentCheckpoint,advancePlayerMotion} from "../src/game/world.js";
import {generateLayout} from "../src/game/layout.js";
import {createMotion,ropeVerticalDrive,sampleRopeMotion,ropeWallFoot,ropeTangent,ropeBalanceFoot,ropeSpanHand,ropeSpanFoot} from "../src/game/motor.js";
import {ropeAnchor,ropeCurve,ropeTravelPlan,ropeLength,ropeLimitDrive,pointOnRope,ropeDropPlan,ropeGrip,ropeFlightPoint,ropeContactAt,deployedRopeCurve,ropeRadius,liftRopePath,swingRopePoint} from "../src/game/rope.js";
import {regionalCrossings} from "../src/environment/terrain-relief.js";
import {solidHull,hullContains} from "../src/game/collision.js";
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
  assert(item.rope.fall);assert.equal(item.location.type,"transfer");ticks(s,210);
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
  assert.equal(item.location.type,"rope");assert(!p.slots.includes(item.id));assert.equal(ropeTravelPlan(item,l.solidHulls).type,"zipline");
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


test("rope follows the real rock cross-section and a directional throw falls without a destination",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:high",7);
  assert.equal(a.wrap.length,32);assert.deepEqual(a.point,a.wrap[28]);assert(a.wrap.every(q=>Math.abs(q.y-a.point.y)<1e-6));
  assert(Math.max(...a.wrap.map(q=>Math.hypot(q.x-a.center.x,q.z-a.center.z)))<a.radius+.20);
  attach(f,item,a);
  const [x,z]=regionalCrossings.escarpment.upper;put(p,x,z);
  // No surface ID, ground coordinate or height is supplied. Just a
  // direction toward the drop, analogous to a screen drag into empty sky.
  const direction={x:x+3.5,z};
  const result=cmd(w,p,{type:"drop",id:item.id,slot:4,point:direction});
  assert(result.ok,result.reason);assert(item.rope.fall.frames.length>10);
  const frames=item.rope.fall.frames;
  assert(frames.some(q=>q.y>p.motion.position.y+.72));
  assert(frames.at(-1).y<p.motion.position.y-4);
  assert.deepEqual(ropeFlightPoint(frames,1),frames.at(-1));
  assert(Math.abs(item.rope.paid)<=ropeLength+.02);
  ticks(s,235);assert.notEqual(item.location.type,"transfer");
  const plan=ropeTravelPlan(item,l.solidHulls);
  if(plan){const g=ropeGrip(plan,plan.b,l.solidHulls,plan.length);assert(g&&Math.abs(g.progress-plan.length)<.4);}
});
test("natural anchors, not just crossing trailheads, support directional throws",()=>{
  const l=generateLayout(7);
  let tested=0;
  for(const h of l.solidHulls){
    if(!h.id.startsWith("tree")&&!h.id.startsWith("rock"))continue;
    const a=ropeAnchor(l.solidHulls,h.id,0);if(!a)continue;
    const p=a.stand,q=ropeDropPlan({a},p,{x:p.x+2.3,z:p.z+1.4},l.solidHulls);
    if(!q)continue;
    assert(q.frames.length>=5);assert(q.curve.length<=ropeLength+.02);
    assert.deepEqual(q.frames.at(-1),q.end);
    if(++tested>=6)break;
  }
  assert.equal(tested,6);
});

test("render socket coordinates with accessor properties remain finite in the rope solver",()=>{
  const a={id:"anchor",point:{x:0,y:1,z:0}};
  class SocketPosition{get x(){return 1.5}get y(){return 1}get z(){return .5}}
  const route=ropeCurve(a,new SocketPosition(),[]);
  assert(route&&Number.isFinite(route.length));
  assert.deepEqual(route.points.at(-1),{x:1.5,y:1,z:.5});
});


test("two consecutive corners retain the same wrapped side and never lose the moving free end",()=>{
  const make=(id,x,z)=>{const points=[];
    for(const y of [-1,3])for(const dx of [-.65,.65])for(const dz of [-.70,.70])points.push({x:x+dx,y,z:z+dz});
    const h=solidHull(points,x,z,{id,indices:[]});h.traversable=false;return h;};
  const hulls=[make("first",2,0),make("second",4.4,.4)],a={id:"anchor",point:{x:0,y:.7,z:0}};
  let guide=[],previous=0;
  for(const z of [-2,-1.7,-1.4,-1.1,-.9,-.7,-.5,-.25,0,.4,.7,.9,1.2,1.5,1.8,2]){
    const end={x:6,y:.65,z},q=ropeCurve(a,end,hulls,null,guide);
    assert(q,"route must not disappear at a corner");assert.deepEqual(q.points.at(-1),end);
    assert(q.points.every(p=>hulls.every(h=>!hullContains(h,p.x,p.z,.014))));
    if(previous)assert(Math.abs(q.length-previous)<.9);previous=q.length;guide=q.guide;
  }
  assert(guide.some(g=>g.id==="first")&&guide.some(g=>g.id==="second"));
  const clear=ropeCurve(a,{x:.6,y:.7,z:-2},hulls,null,guide);assert(clear&&clear.guide.length===0);
});

test("screen-up and screen-down command smooth climb and rappel, including stop and reverse mid-wall",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:high",7);
  attach(f,item,a);const [x,z]=regionalCrossings.escarpment.upper,[ex,ez]=regionalCrossings.escarpment.lower;put(p,x,z);
  assert(cmd(w,p,{type:"drop",id:item.id,slot:4,point:{x:ex,z:ez}}).ok);ticks(s,220);
  const plan=ropeTravelPlan(item,l.solidHulls);assert(plan?.type==="climb");
  put(p,plan.b.x,plan.b.z);const grip=ropeGrip(plan,p.motion.position,l.solidHulls,plan.length);assert(grip);
  assert(cmd(w,p,{type:"ropeMount",id:item.id,progress:grip.progress}).ok);
  const move=(up,n)=>{for(let i=0;i<n;i++){const t=p.motion.traversal;if(!t)break;s.input(p.id,ropeVerticalDrive(t,up,1));s.tick();}};
  for(let i=0;i<12&&p.motion.position.y<plan.b.y+2;i++)move(1,60);assert(p.motion.traversal?.kind==="rope"&&p.motion.position.y>plan.b.y+1.5);
  assert(p.motion.traversal.rappel<.15);const height=p.motion.position.y;
  for(let i=0;i<40;i++){s.input(p.id,{x:0,z:0});s.tick();}
  assert(Math.abs(p.motion.position.y-height)<.15);
  move(-1,75);assert(p.motion.traversal?.rappel>.80&&p.motion.position.y<height-.40);
  move(1,1200);assert(!p.motion.traversal&&Math.abs(p.motion.position.y-plan.a.y)<.10);
});


test("deployed free-ended rope lies flush to the real cliff rather than forming an airborne chord",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:high",7);
  attach(f,item,a);const [x,z]=regionalCrossings.escarpment.upper;put(p,x,z);
  assert(cmd(w,p,{type:"drop",id:item.id,slot:4,point:{x:x+4.1,z:z-1.4}}).ok);ticks(s,260);
  const path=deployedRopeCurve(item.rope,l.solidHulls);assert(path&&path.length<=ropeLength+.02);
  assert.deepEqual(path.points.at(-1),item.rope.end);
  let steep=0,air=0;
  for(const q of path.points.slice(5)){
    const g=surfaceAt(q.x,q.z).y,h=q.y-g;
    if(h>.27)air++;
    if(g>1&&g<5.5){steep++;assert(h<.28&&h>-.025,"rope must meet cliff surface");}
  }
  assert(steep>12&&air<4);
  const saved=restoreWorld(persistentCheckpoint(w));assert.deepEqual(saved.items[item.id].rope.path,item.rope.path);
  const plan=ropeTravelPlan(item,l.solidHulls);assert(plan);
  assert(plan.walls.some(q=>q>.8));assert(plan.walls[0]===0&&plan.walls.at(-1)===0);
});


test("rappel starts with normal planted walking, turns at the lip, then walks out on the lower bank",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:high",7);
  attach(f,item,a);const [x,z]=regionalCrossings.escarpment.upper,[ex,ez]=regionalCrossings.escarpment.lower;put(p,x,z);
  assert(cmd(w,p,{type:"drop",id:item.id,slot:4,point:{x:ex,z:ez}}).ok);ticks(s,250);
  const plan=ropeTravelPlan(item,l.solidHulls);put(p,plan.a.x,plan.a.z);
  assert(cmd(w,p,{type:"ropeMount",id:item.id,end:"a"}).ok);
  let groundSteps=0,edge=0,wall=0,exitSteps=0,pivotFinished=false;
  for(let n=0;n<1800&&p.motion.traversal;n++){
    const t=p.motion.traversal;s.input(p.id,ropeVerticalDrive(t,-1,1));s.tick();
    if(t.phase==="ground"&&p.motion.step){if(wall)exitSteps++;else groundSteps++;}
    if(t.phase==="edge"){edge++;assert(t.edgeWeight>=0&&t.edgeWeight<=1);}
    if(t.phase==="wall"){wall++;if(!pivotFinished){assert(edge>12);pivotFinished=true;}}
  }
  assert(groundSteps>5&&edge>12&&wall>20&&exitSteps>5);
  assert(!p.motion.traversal,"dismounts at the bottom rather than remaining in a climbing pose");
});
test("a grabbed cable lifts smoothly through one or two exact hand pins and keeps its endpoints",()=>{
  const points=[{x:-2,y:1,z:0},{x:0,y:1,z:0},{x:2,y:1,z:0}],length=4,
    hand={x:.2,y:1.5,z:.12},other={x:.32,y:1.65,z:.08};
  const lifted=liftRopePath(points,length,[hand,other],72);
  assert.deepEqual(lifted[0],points[0]);assert.deepEqual(lifted.at(-1),points.at(-1));
  assert(lifted.some(p=>p.x===hand.x&&p.y===hand.y&&p.z===hand.z));
  assert(lifted.some(p=>p.x===other.x&&p.y===other.y&&p.z===other.z));
  assert(lifted.filter(p=>p.y>1.1).length>6);
});


test("two-ended cliff rope supports both directions with the same outward body clearance",()=>{
  const f=fixture(),{l,w,p}=f,item=take(f),
    a=ropeAnchor(l.solidHulls,"rope-anchor:high",7),b=ropeAnchor(l.solidHulls,"rope-anchor:low",3);
  attach(f,item,a);put(p,b.stand.x,b.stand.z);
  assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  const plan=ropeTravelPlan(item,l.solidHulls);assert.equal(plan.type,"climb");
  let tested=0;
  for(let t=.15;t<.85;t+=.04){
    const progress=t*plan.length,c=ropeContactAt(plan,progress);
    if(c.wall<.8)continue;
    const m={plan,progress,phase:"wall",elapsed:2,mount:c.position,mountYaw:0,entry:1,travel:1};
    const up=sampleRopeMotion({...m,rappel:0}),down=sampleRopeMotion({...m,rappel:1});
    assert.deepEqual(up.position,down.position);
    assert((up.position.x-c.position.x)*c.normal[0]+(up.position.z-c.position.z)*c.normal[2]>.07);
    tested++;
  }
  assert(tested>=5);
  travel(f,item,"b");travel(f,item,"a");
});
test("a lower tied anchor behind the climber feeds the cable down in front of the hips",()=>{
  const position={x:0,y:surfaceAt(0,0).y+1,z:0},forward={x:1,z:0},p=position,
    points=[{x:.7,y:p.y+2.5,z:0},{x:.35,y:p.y+.65,z:0},{x:-1.6,y:p.y-.1,z:0}],
    length=points.slice(1).reduce((sum,q,i)=>sum+Math.hypot(q.x-points[i].x,q.y-points[i].y,q.z-points[i].z),0),
    pins=[{x:.32,y:p.y+.73,z:.04},{x:.32,y:p.y+.55,z:-.04}];
  for(const route of [points,[...points].reverse()]){
    const path=liftRopePath(route,length,pins,72,{position,forward});
    assert.deepEqual(path[0],route[0]);assert.deepEqual(path.at(-1),route.at(-1));
    for(const pin of pins)assert(path.some(q=>Math.hypot(q.x-pin.x,q.y-pin.y,q.z-pin.z)<1e-6));
    const waist=path.filter(q=>q.y>p.y+.22&&q.y<p.y+.52&&Math.abs(q.z)<.2&&q.x>-.7);
    assert(waist.length>1);assert(waist.every(q=>q.x>.20));
  }
});


test("wall stride alternates real planted contacts, lifts the swing foot, and reverses without changing phase",()=>{
  const f=fixture(),{l,w,p}=f,item=take(f),
    a=ropeAnchor(l.solidHulls,"rope-anchor:high",7),b=ropeAnchor(l.solidHulls,"rope-anchor:low",3);
  attach(f,item,a);put(p,b.stand.x,b.stand.z);
  assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  const plan=ropeTravelPlan(item,l.solidHulls);
  let planted=0,swingL=0,swingR=0,maxSplit=0,prev={};
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  for(let progress=.5;progress<plan.length-.5;progress+=.025){
    const contact=ropeContactAt(plan,progress);
    if(contact.wall<.90){prev={};continue;}
    const traversal={plan,progress,phase:"wall",elapsed:2,mount:contact.position,mountYaw:0,entry:1,travel:progress},
      sample=sampleRopeMotion(traversal),motion={position:sample.position,yaw:sample.yaw};
    const L=ropeWallFoot(traversal,motion,"L"),R=ropeWallFoot(traversal,motion,"R");
    assert(!(L.swing&&R.swing),"always at least one stance foot");
    maxSplit=Math.max(maxSplit,Math.abs(L.point.y-R.point.y));
    for(const [side,foot] of [["L",L],["R",R]]){
      const reversed=ropeWallFoot({...traversal,direction:-1,rappel:1},motion,side);
      assert(distance(foot.point,reversed.point)<1e-6);
      if(foot.swing){
        const stopped=ropeWallFoot(traversal,motion,side,0);
        if(distance(foot.point,stopped.point)>.06){if(side==="L")swingL++;else swingR++;}
      }else{
        assert(Math.abs(foot.point.y-surfaceAt(foot.point.x,foot.point.z).y)<1e-6);
        if(prev[side]&&!prev[side].swing&&Math.abs(prev[side].progress-foot.progress)<1e-6){
          assert(distance(prev[side].point,foot.point)<1e-6,"stance does not slide with the root");planted++;
        }
      }
      prev[side]=foot;
    }
  }
  assert(planted>30&&swingL>10&&swingR>10&&maxSplit>.20);
});

test("near-level tree anchors create a physical tightrope with alternating foot contacts",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"tree-27",0),b=ropeAnchor(l.solidHulls,"tree:-2:2:2",0);
  assert(a&&b);attach(f,item,a);put(p,b.stand.x,b.stand.z);
  assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  const plan=ropeTravelPlan(item,l.solidHulls);assert.equal(plan.type,"balance");
  put(p,plan.a.x,plan.a.z);assert(cmd(w,p,{type:"ropeMount",id:item.id,end:"a"}).ok);
  let airborne=0,split=0;
  for(let i=0;i<1400&&p.motion.traversal;i++){
    const t=p.motion.traversal,dir=ropeTangent(t),c=ropeContactAt(t.plan,t.progress);
    s.input(p.id,{x:dir.x,z:dir.z});s.tick();
    if(c.air>.9&&p.motion.traversal){
      const left=ropeBalanceFoot(t,p.motion,"L"),right=ropeBalanceFoot(t,p.motion,"R");
      assert(left.swing!==right.swing||!left.swing&&!right.swing);
      assert(Math.abs(left.point.y-c.position.y)<.45);assert(Math.abs(right.point.y-c.position.y)<.45);
      airborne++;if(Math.hypot(left.point.x-right.point.x,left.point.z-right.point.z)>.10)split++;
    }
  }
  assert(!p.motion.traversal&&airborne>15&&split>5);
});
test("sloping open gorge accelerates downhill without continued input and reverses uphill",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:north",2),b=ropeAnchor(l.solidHulls,"rope-anchor:south",6);
  attach(f,item,a);put(p,b.stand.x,b.stand.z);assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  const plan=ropeTravelPlan(item,l.solidHulls);assert.equal(plan.type,"zipline");put(p,plan.a.x,plan.a.z);assert(cmd(w,p,{type:"ropeMount",id:item.id,end:"a"}).ok);
  for(let i=0;i<850&&p.motion.traversal;i++){
    const t=p.motion.traversal;if(t.sliding&&ropeContactAt(plan,t.progress).air>.85)break;
    s.input(p.id,ropeVerticalDrive(t,-1,1));s.tick();
  }
  const t=p.motion.traversal;assert(t?.sliding);const at=t.progress;
  for(let i=0;i<25;i++){s.input(p.id,{x:0,z:0});s.tick();}
  assert(t.progress>at+.15);
  for(let i=0;i<45;i++){s.input(p.id,ropeVerticalDrive(t,1,1));s.tick();}
  assert(!t.sliding&&t.velocity<0);
  const start=t.progress;for(let i=0;i<30;i++){s.input(p.id,ropeVerticalDrive(t,1,1));s.tick();}
  assert(t.progress<start-.10);
  s.input(p.id,{x:0,z:0,jumpId:1});s.tick();assert.equal(p.motion.traversal.kind,"air");
  assert(Math.hypot(p.motion.traversal.velocityX,p.motion.traversal.velocityZ)>.3);
});
test("a real free-ended cliff rope can lift into a swing and release with pendulum momentum",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:high",7);
  attach(f,item,a);put(p,...regionalCrossings.escarpment.upper);
  const [x,z]=regionalCrossings.escarpment.lower;assert(cmd(w,p,{type:"drop",id:item.id,slot:4,point:{x,z}}).ok);ticks(s,250);
  const plan=ropeTravelPlan(item,l.solidHulls);put(p,plan.a.x,plan.a.z);assert(cmd(w,p,{type:"ropeMount",id:item.id,end:"a"}).ok);
  for(let n=0;n<700&&p.motion.traversal&&!p.motion.traversal.swing;n++){
    const t=p.motion.traversal,c=ropeContactAt(t.plan,t.progress);
    if(t.phase==="wall"&&c.wall>.75&&plan.a.y-c.grip.y>2.3){const d=ropeTangent(t);s.input(p.id,{x:-d.z,z:d.x});}
    else s.input(p.id,ropeVerticalDrive(t,-1,1));s.tick();
  }
  const t=p.motion.traversal;assert(t?.swing&&t.plan.type==="hanging");
  const initial={...p.motion.position},original={...t.plan.rope.at(-1)},pivot=t.plan.pivot;
  for(let n=0;n<40;n++){const sw=t.swing;s.input(p.id,{x:sw.driveX,z:sw.driveZ});s.tick();}
  assert(t.swing.angle>.35&&Math.hypot(initial.x-p.motion.position.x,initial.z-p.motion.position.z)>.40);
  const end=swingRopePoint(t.plan,original,t.plan.ropeLength,t.swing);
  const d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  assert(Math.abs(d(end,pivot)-d(original,pivot))<1e-6,"swing preserves paid tail length");
  s.input(p.id,{x:0,z:0,jumpId:1});s.tick();assert.equal(p.motion.traversal.kind,"air");
  assert(Math.hypot(p.motion.traversal.velocityX,p.motion.traversal.velocityZ)>.4);
});

test("rope steering follows the projected cable when the camera orbits",async()=>{
  const {ropeScreenDrive}=await import("../src/workbench/movement.js");
  const a={plan:{a:{x:0,y:0,z:0},b:{x:5,y:1,z:0},points:[{x:0,y:0,z:0},{x:5,y:1,z:0}],grips:[{x:0,y:.9,z:0},{x:5,y:1.9,z:0}],length:Math.hypot(5,1),type:"zipline"},progress:2,uphill:1};
  // View from opposite sides: the same screen-right input must change
  // direction, while looking along the cable turns it into screen up/down.
  const first=ropeScreenDrive(a,1,0,1,{x:0,z:1},{x:1,z:0},1.05);
  const other=ropeScreenDrive(a,1,0,1,{x:0,z:-1},{x:-1,z:0},1.05);
  const along=ropeScreenDrive(a,0,-1,1,{x:1,z:0},{x:0,z:-1},.92);
  assert(first.x>.85&&other.x<-.85&&along.x>.85);
  const vertical={...a,plan:{...a.plan,b:{x:.01,y:5,z:0},points:[{x:0,y:0,z:0},{x:.01,y:5,z:0}],grips:[{x:0,y:.9,z:0},{x:.01,y:5.9,z:0}]}};
  const up=ropeScreenDrive(vertical,0,-1,1,{x:0,z:-1},{x:-1,z:0},1.05);
  assert(up.x>.90,"almost vertical rope remains screen-up");
});
test("falling through an open zipline grabs and begins sliding; release cannot regrab that line",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:north",2),b=ropeAnchor(l.solidHulls,"rope-anchor:south",6);
  attach(f,item,a);put(p,b.stand.x,b.stand.z);assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  const plan=ropeTravelPlan(item,l.solidHulls),mid=ropeContactAt(plan,plan.length*.54);
  assert.equal(plan.type,"zipline");assert(mid.air>.8);
  function fall(player,offset=0){
    put(player,mid.grip.x+offset,mid.grip.z);
    const m=player.motion;
    m.position.y=mid.grip.y+1.15;m.supportId=null;m.velocityY=-1.5;
    m.traversal={kind:"air",id:++m.traversalSerial,elapsed:.25,baseY:m.position.y+1,fromSupport:"ground",velocityX:0,velocityZ:0,launchSpeed:0,jump:true,startFeet:{L:{x:.11,y:0,z:0},R:{x:-.11,y:0,z:0}}};
  }
  fall(p);
  for(let i=0;i<100&&p.motion.traversal?.kind==="air";i++){s.input(p.id,{x:0,z:0});s.tick();}
  const t=p.motion.traversal;assert(t?.kind==="rope"&&t.airCatch&&t.sliding);assert.equal(t.ropeId,item.id);
  const other=joinPlayer(w,"other");fall(other);
  for(let i=0;i<35;i++){s.input(other.id,{x:0,z:0});s.tick();}
  assert.notEqual(other.motion.traversal?.kind,"rope","occupied cable cannot catch a second actor");
  const prior=t.progress;
  for(let i=0;i<35;i++){s.input(p.id,{x:0,z:0});s.tick();}
  assert(t.progress>prior+.1,"caught rope continues downhill");
  s.input(p.id,{x:0,z:0,jumpId:1});s.tick();assert.equal(p.motion.traversal?.kind,"air");assert.equal(p.motion.traversal.releasedRopeId,item.id);
  for(let i=0;i<30;i++){s.input(p.id,{x:0,z:0,jumpId:1});s.tick();}
  assert.notEqual(p.motion.traversal?.kind,"rope","deliberate release cannot recatch the same rope in flight");
  fall(other,.95);for(let i=0;i<70;i++){s.input(other.id,{x:0,z:0});s.tick();}assert.notEqual(other.motion.traversal?.kind,"rope","near miss never snaps to cable");
});
test("jump releases a conventional cliff rope away from the cliff",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:high",7),b=ropeAnchor(l.solidHulls,"rope-anchor:low",3);
  attach(f,item,a);put(p,b.stand.x,b.stand.z);assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  const plan=ropeTravelPlan(item,l.solidHulls);put(p,plan.b.x,plan.b.z);assert(cmd(w,p,{type:"ropeMount",id:item.id,end:"b"}).ok);
  for(let i=0;i<900;i++){const t=p.motion.traversal;if(t?.phase==="wall"&&ropeContactAt(plan,t.progress).wall>.85)break;s.input(p.id,ropeVerticalDrive(t,1,1));s.tick();}
  assert(p.motion.traversal?.phase==="wall");
  const c=ropeContactAt(plan,p.motion.traversal.progress);
  s.input(p.id,{x:0,z:0,jumpId:1});s.tick();
  assert.equal(p.motion.traversal.kind,"air");assert.equal(p.motion.traversal.releasedRopeId,item.id);
  assert(p.motion.traversal.velocityX*c.normal[0]+p.motion.traversal.velocityZ*c.normal[2]>=0);
});


test("open-span climb keeps a fixed hand while the other reaches, then brakes against the real bank",()=>{
  const f=fixture(),{l,w,p,s}=f,item=take(f),a=ropeAnchor(l.solidHulls,"rope-anchor:north",2),b=ropeAnchor(l.solidHulls,"rope-anchor:south",6);
  attach(f,item,a);put(p,b.stand.x,b.stand.z);assert(cmd(w,p,{type:"ropeAttach",id:item.id,slot:4,anchorId:b.id,side:b.side}).ok);
  const plan=ropeTravelPlan(item,l.solidHulls),d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  let fixed=0,swings=0,prior={};
  for(let progress=plan.length*.33;progress<plan.length*.67;progress+=.008){
    const t={plan,progress,sliding:false,direction:-1,entry:-1};
    const handL=ropeSpanHand(t,"L"),handR=ropeSpanHand(t,"R");
    assert(!handL.swing||!handR.swing,"one hand is always planted");
    for(const [side,h] of [["L",handL],["R",handR]]){
      if(!h.swing&&prior[side]&&!prior[side].swing){assert(d(prior[side].point,h.point)<1e-6);fixed++;}
      if(h.swing)swings++;
      prior[side]=h;
    }
  }
  assert(fixed>100&&swings>100);
  put(p,plan.a.x,plan.a.z);assert(cmd(w,p,{type:"ropeMount",id:item.id,end:"a"}).ok);
  let midSpeed=0,bankSpeed=0,wallFrames=0,exitFrames=0,maxDelta=0;
  for(let n=0;n<1200&&p.motion.traversal;n++){
    const prior={...p.motion.position},t=p.motion.traversal;
    s.input(p.id,ropeVerticalDrive(t,-1,1));s.tick();
    if(!p.motion.traversal)break;
    const sample=sampleRopeMotion(t);
    if(t.progress>plan.length*.4&&t.progress<plan.length*.75)midSpeed=Math.max(midSpeed,Math.abs(t.velocity));
    if(t.progress>plan.length*.88)bankSpeed=Math.max(bankSpeed,Math.abs(t.velocity));
    if(sample.wall>.40&&t.progress>plan.length*.70){wallFrames++;for(const side of ["L","R"]){const foot=ropeSpanFoot(t,p.motion,side);assert(Number.isFinite(foot.point.y));}}
    if(t.exitElapsed>0)exitFrames++;
    maxDelta=Math.max(maxDelta,d(prior,p.motion.position));
  }
  assert(!p.motion.traversal&&midSpeed>bankSpeed*1.25&&wallFrames>4&&exitFrames>5);
  assert(maxDelta<.22,"bank transition cannot teleport the body");
});
