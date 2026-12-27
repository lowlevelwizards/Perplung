import test from "node:test";
import assert from "node:assert/strict";
import {createMotion,advanceMotion,jumpSettings,presentMotion,logSupport,logArmBalance,downhillArmBalance,landingProfile,landingInjuryImpact} from "../src/game/motor.js";
import {sampleLowStep} from "../src/game/low-step.js";
import {solidHull,hullContains,bodyRadius,supportOn,clearUnder} from "../src/game/collision.js";
import {surfaceAt} from "../src/environment/terrain.js";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,createSession,joinPlayer,setInput,execute,snapshot,restoreWorld} from "../src/game/world.js";

const dt=1/60,base=surfaceAt(0,0).y;
function platform(x,z,rx,rz,height){
  const points=[[-rx,-rz],[rx,-rz],[rx,rz],[-rx,rz]].flatMap(([dx,dz])=>[{x:x+dx,y:base,z:z+dz},{x:x+dx,y:base+height,z:z+dz}]);
  return solidHull(points,x,z,{id:"platform",indices:[1,3,5,1,5,7]});
}
function tick(m,d,jumpId=0,obstacles=[],carrying=null,allowed=true,lowStepAllowed=true){
  advanceMotion(m,dt,d,false,carrying,undefined,null,obstacles,jumpId,allowed,lowStepAllowed);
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
  assert(peak-base>.68,"jump raises the physical root, not just the pose");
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
  for(const height of [.23,1.3]){
    const h=platform(0,-.9,.58,.48,height),m=createMotion(),d={x:0,z:-1};
    let firstLanding=null,stood=false,walkedOff=false;
    for(let i=0;i<110;i++){
      tick(m,d,1,[h],null,true,false);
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
        if(actor.supportId==="ground")assert(!l.solidHulls.some(k=>k.id!==actor.step?.lowStep?.obstacleId&&k.id!==actor.step?.lowStep?.fromSupport&&!clearUnder(k,actor.position.y)&&hullContains(k,actor.position.x,actor.position.z,bodyRadius-.004)));
      }
    }
  }
});

test("T2 chooses actual low crown step-up and controlled step-down without jumping",()=>{
  const h=platform(0,-.8,.58,.48,.23),m=createMotion(),d={x:0,z:-.44},plans=[];
  for(let i=0;i<150;i++){
    tick(m,d,0,[h]);
    if(m.step?.lowStep&&!plans.includes(m.step))plans.push(m.step);
    assert(!m.traversal,"a low obstacle never becomes an automatic jump or fall");
    if(!m.step?.lowStep&&m.supportId==="ground")assert(!hullContains(h,m.position.x,m.position.z,bodyRadius-.004));
  }
  assert.deepEqual(plans.map(s=>s.lowStep.kind),["up","down"]);
  assert(m.position.z<h.minZ-bodyRadius);
  for(const plan of plans){
    const lead=plan.swing,trail=plan.support,contact=sampleLowStep(plan,.46),late=sampleLowStep(plan,.84);
    assert.deepEqual(contact.feet[lead].point,late.feet[lead].point,"leading boot stays planted");
    assert(contact.feet[lead].grounded);
    assert.deepEqual(sampleLowStep(plan,.15).feet[trail].point,sampleLowStep(plan,.40).feet[trail].point,"trailing boot stays planted");
    assert.deepEqual(sampleLowStep(JSON.parse(JSON.stringify(plan)),.63),sampleLowStep(plan,.63));
    const remote={...m,step:{...plan,elapsed:plan.duration*.63},position:{...plan.start}};
    let shown=null;presentMotion(remote,dt,{step(_t,_dt,_look,_m,feet){shown=feet;}},null,undefined,[h]);
    assert.deepEqual(shown,sampleLowStep(plan,.63).feet,"remote plan samples the same feet");
  }
});
test("narrow obstacles are stepped over with clearance, tall and occupied-hand rises still block",()=>{
  const d={x:0,z:-.44};
  for(const [height,rz,carry,expected] of [[.19,.095,null,"over"],[.60,.48,null,null],[.23,.48,"pot",null],[.13,.48,"pot","up"]]){
    const h=platform(0,-.8,.58,rz,height),m=createMotion();let first=null;
    for(let i=0;i<145;i++){
      tick(m,d,0,[h],carry);
      if(!first&&m.step?.lowStep)first=m.step;
      assert(!m.traversal);
    }
    assert.equal(first?.lowStep.kind??null,expected);
    if(expected==="over"){
      for(let i=0;i<=100;i++)for(const f of Object.values(sampleLowStep(first,i/100).feet))
        if(hullContains(h,f.point.x,f.point.z)&&!f.grounded)assert(f.point.y>=h.maxY-.015);
      assert(m.position.z<h.minZ-bodyRadius);
    }
    if(!expected)assert(m.position.z>h.maxZ-bodyRadius-.005);
  }
});

test("T3 context traversal reserves a real medium-height top with hands and boots",async()=>{
  const {planMantle,sampleMantle}=await import("../src/game/mantle.js");
  for(const height of [.36,.60,.85,.96]){
    const h=platform(0,-.8,.58,.48,height),m=createMotion(),zero={x:0,z:0};
    const plan=planMantle(m,zero,[h]);assert(plan);
    assert.equal(plan.obstacleId,h.id);
    for(const hand of Object.values(plan.hands))assert.equal(hand.y,supportOn([h],h.id,hand.x,hand.z).y);
    tick(m,zero,1,[h]);assert.equal(m.traversal.kind,"mantle");
    const reserved=JSON.parse(JSON.stringify(m.traversal));
    assert.deepEqual(sampleMantle(reserved,.42),sampleMantle(m.traversal,.42));
    const lead=reserved.lead,planted=sampleMantle(reserved,.65).feet[lead];
    assert(planted.grounded);assert.deepEqual(planted.point,sampleMantle(reserved,.85).feet[lead].point);
    let remote=null;const replay={...m,traversal:{...reserved,elapsed:reserved.duration*.42}};
    presentMotion(replay,dt,{traverse(_dt,p){remote=p.position;}},null,undefined,[h]);
    assert.deepEqual(remote,sampleMantle(reserved,.42).position);
    for(let i=0;i<95;i++)tick(m,zero,1,[h]);
    assert.equal(m.supportId,h.id);assert.equal(m.traversal,null);assert.equal(m.traversalSerial,1);
    assert(Math.abs(m.position.y-supportOn([h],h.id,m.position.x,m.position.z).y)<1e-8);
    for(const side of ["L","R"])assert.equal(m.feet[side].point.y,supportOn([h],h.id,m.feet[side].point.x,m.feet[side].point.z).y);
  }
});
test("T3 does not teleport onto tall, narrow, obstructed or distant tops; pot still blocks",async()=>{
  const {planMantle}=await import("../src/game/mantle.js"),zero={x:0,z:0};
  for(const h of [platform(0,-.8,.58,.48,1.2),platform(0,-.8,.08,.48,.7),platform(0,-1.5,.58,.48,.7),platform(0,-.8,.58,.48,.21)]){
    assert.equal(planMantle(createMotion(),zero,[h]),null);
  }
  const h=platform(0,-.8,.58,.48,.65),m=createMotion();
  const other=platform(0,-.51,.40,.18,.8);other.id="other";
  assert(!planMantle(m,{x:1,z:0},[h]));
  assert(!planMantle(m,zero,[h,other])||planMantle(m,zero,[h,other]).obstacleId==="other");
  tick(m,zero,1,[h],"pot");assert(!m.traversal);tick(m,zero,2,[h],null,false);assert(!m.traversal);
});

test("T4 reserves real intermediate footholds and a standable finish on seeded rock and wood",async()=>{
  const {planHandTraversal,handTraversalSample,climbLimits}=await import("../src/game/mantle.js");
  const {climbContact}=await import("../src/game/collision.js");
  const layout=generateLayout(0),hulls=layout.solidHulls,zero={x:0,z:0};
  function approach(id){
    const h=hulls.find(h=>h.id===id);
    for(let i=0;i<16;i++){
      const a=i*Math.PI/8,dx=Math.cos(a),dz=Math.sin(a);let radius=Infinity;
      for(const e of h.edges){const v=e.nx*dx+e.nz*dz;if(v>1e-8)radius=Math.min(radius,(e.offset+bodyRadius-e.nx*h.x-e.nz*h.z)/v);}
      const m=createMotion(h.x+dx*(radius+.025),h.z+dz*(radius+.025),Math.atan2(dx,dz));
      if(hulls.some(k=>hullContains(k,m.position.x,m.position.z,bodyRadius)))continue;
      const plan=planHandTraversal(m,zero,hulls);if(plan?.kind==="climb"&&plan.obstacleId===id)return {m,h,plan};
    }
    return null;
  }
  for(const family of ["rock-","wood-"]){
    let found=null;
    for(const h of hulls.filter(h=>h.id.startsWith(family))){found=approach(h.id);if(found)break;}
    assert(found,"Expected a real climb approach for "+family);
    const {m,h,plan}=found,id=h.id,[first,last]=plan.segments;
    assert.equal(plan.obstacleId,id);assert(plan.end.y-plan.start.y>=climbLimits.minRise-.001);
    assert(plan.end.y-plan.start.y<=climbLimits.maxRise+.001);
    assert.deepEqual(first.end,last.start);
    for(const side of ["L","R"]){
      const foot=first.feet[side],hit=climbContact(h,foot.x,foot.z,climbLimits.footholdSlope);
      assert(hit&&Math.abs(hit.y-foot.y)<1e-8,"intermediate boot contacts an actual mesh face");
      assert.deepEqual(foot,last.fromFeet[side]);
      for(const stage of plan.segments){
        const palm=stage.hands[side];
        assert.equal(climbContact(h,palm.x,palm.z,climbLimits.handSlope).y,palm.y);
      }
    }
    const before=handTraversalSample(plan,first.duration-1e-7),after=handTraversalSample(plan,first.duration);
    assert(Math.hypot(before.position.x-after.position.x,before.position.y-after.position.y,before.position.z-after.position.z)<1e-6);
    for(const side of ["L","R"])assert.deepEqual(before.feet[side].point,after.feet[side].point);
    tick(m,zero,1,hulls);assert.equal(m.traversal.kind,"climb");
    const clone=JSON.parse(JSON.stringify(m));let lastY=m.position.y;
    for(let j=0;j<180;j++){
      tick(m,zero,1,hulls);tick(clone,zero,1,hulls);
      assert(Math.abs(m.position.y-lastY)<.10);lastY=m.position.y;
    }
    assert.deepEqual(m,clone);assert.equal(m.supportId,id);assert.equal(m.traversal,null);assert.equal(m.traversalSerial,1);
    assert(supportOn(hulls,id,m.position.x,m.position.z,true));
  }
});
test("T4 does not climb a tall wall without intermediate footholds or invent a landing",async()=>{
  const {planClimb}=await import("../src/game/mantle.js"),zero={x:0,z:0};
  for(const h of [platform(0,-.8,.58,.48,1.18),platform(0,-.8,.58,.48,1.7),platform(0,-.8,.08,.48,1.10)])
    assert.equal(planClimb(createMotion(),zero,[h]),null);
});

test("T5 traversal clips use actual plans, including hand stow and planted seam",async()=>{
  const {traversalPreview}=await import("../src/game/traversal-preview.js");
  const {traversalStow}=await import("../src/game/mantle.js");
  const l=generateLayout(0);
  for(const kind of ["jump","step","mantle","climb"]){
    const f=traversalPreview(kind,l.solidHulls,{x:-1.55,z:-.2});
    assert(f.length>20&&f.length<=188);
    const active=f.filter(m=>kind==="step"?m.step?.lowStep:kind==="jump"?m.traversal?.kind==="air":m.traversal?.kind===kind);
    assert(active.length>0);
    assert.equal(f.at(-1).traversal,null);
    if(kind==="mantle"||kind==="climb"){
      const p=active[0].traversal;assert.equal(traversalStow({...p,elapsed:0}),0);
      assert.equal(traversalStow({...p,elapsed:p.duration}),0);
      assert.equal(traversalStow({...p,elapsed:p.duration*.5}),1);
      for(let i=1;i<active.length;i++)assert(Math.abs(traversalStow(active[i].traversal)-traversalStow(active[i-1].traversal))<.31);
      assert.equal(f.at(-1).supportId,p.obstacleId);
    }
  }
});
test("T5 landing effects fire once at actual elevated contact",()=>{
  const h=platform(0,-.9,.58,.48,.23),m=createMotion(),d={x:0,z:-1},hits=[];
  const view={footfall:(point,_direction,speed,id)=>hits.push({point:{...point},speed,id})};
  for(let i=0;i<45;i++)advanceMotion(m,dt,d,false,null,undefined,view,[h],1,true,false);
  const hit=hits.find(v=>v.id===h.id);
  assert(hit);assert.equal(hit.point.y,h.maxY);assert.equal(hits.filter(v=>v.id===h.id).length,1);
});

test("flow: raised steps win over mantles and real medium obstacles mount automatically",()=>{
  for(const [height,depth,kind] of [[.40,.48,"up"],[.34,.095,"over"],[.85,.48,"mantle"],[1.08,.48,"mantle"]]){
    const h=platform(0,-.95,.58,depth,height),m=createMotion(),dir={x:0,z:-.55};let first=null,walked=false;
    for(let i=0;i<245;i++){
      const before={...m.position};
      advanceMotion(m,dt,dir,false,null,undefined,null,[h],0,true,true,true);
      const next=m.traversal?.kind??m.step?.lowStep?.kind;
      if(next&&!first)first=next;
      if(first&&m.position.z<h.minZ-bodyRadius&&m.supportId==="ground")walked=true;
      assert(Math.hypot(m.position.x-before.x,m.position.z-before.z)<.13);
    }
    assert.equal(first,kind);assert(walked);
  }
});
test("flow: automatic ledge catch begins in flight and lands on the actual crown",()=>{
  for(const height of [.8,1.25]){
    const h=platform(0,-1.35,.58,.48,height),m=createMotion(),dir={x:0,z:-.8};let caught=false,stood=false;
    for(let i=0;i<110;i++){
      advanceMotion(m,dt,caught?{x:0,z:0}:dir,false,null,undefined,null,[h],1,true,true,true);
      if(m.traversal?.fromAir){caught=true;assert(m.traversal.start.y>base+.12);}
      if(m.supportId===h.id&&!m.traversal)stood=true;
    }
    assert(caught&&stood);assert.equal(m.supportId,h.id);
  }
});
test("flow: slow high dismount reuses real hand contacts and reaches the ground without snapping",()=>{
  const h=platform(0,-.95,.58,.48,.85),m=createMotion(),d={x:0,z:-.55};let down=null,finished=false;
  for(let i=0;i<240;i++){
    const before={...m.position};
    advanceMotion(m,dt,d,false,null,undefined,null,[h],0,true,true,true);
    if(m.traversal?.kind==="lower"){down=m.traversal;assert(down.enter&&down.leave);assert(Math.abs(m.position.y-before.y)<.10);}
    if(down&&m.supportId==="ground"&&!m.traversal)finished=true;
  }
  assert(down&&finished);assert.equal(down.toSupport,"ground");
});
test("flow: glancing movement and occupied hands cannot trigger an autonomous mantle",()=>{
  const h=platform(0,-.95,.58,.48,.85);
  for(const [dir,carry,allowed] of [[{x:.55,z:0},null,true],[{x:0,z:-.55},"pot",true],[{x:0,z:-.55},null,false]]){
    const m=createMotion(0,-.18);
    for(let i=0;i<75;i++){
      advanceMotion(m,dt,dir,false,carry,undefined,null,[h],0,allowed,true,true);
      assert(!m.traversal);
    }
  }
});

test("flow: an automatic hop is reserved only when a reachable ledge catch is proved",()=>{
  for(const height of [1.50,2.10]){
    const h=platform(0,-.95,.58,.48,height),m=createMotion(),dir={x:0,z:-.55};let hopped=false,caught=false;
    for(let i=0;i<130;i++){
      advanceMotion(m,dt,caught?{x:0,z:0}:dir,false,null,undefined,null,[h],0,true,true,true);
      if(m.traversal?.kind==="air"&&m.traversal.jump)hopped=true;
      if(m.traversal?.fromAir)caught=true;
    }
    assert.equal(hopped,height<2);assert.equal(caught,height<2);assert.equal(m.lastJumpId,0);
  }
});

test("running builds downhill momentum, slows uphill, and releases the gain on stop",()=>{
  const run=sign=>{
    const m=createMotion(-4,7,sign===1?-Math.PI/2:Math.PI/2),d={x:sign,z:0};let bonus=0,arms=0;
    for(let i=0;i<120;i++){tick(m,d);bonus=Math.max(bonus,m.slopeMomentum);arms=Math.max(arms,m.step?.balance??0);}
    return {m,d,dist:Math.abs(m.position.x+4),bonus,arms};
  };
  const down=run(-1),up=run(1);assert(down.dist>up.dist*1.15);
  assert(down.bonus>.10&&down.bonus<=.30&&down.arms>.35&&down.arms<.85);assert(up.m.slopeMomentum<0&&up.arms===0);
  for(let i=0;i<90;i++)tick(down.m,{x:0,z:0});
  assert(!down.m.walking&&Math.abs(down.m.slopeMomentum)<.001);
  const copy=structuredClone(up.m);for(let i=0;i<90;i++){tick(up.m,up.d);tick(copy,up.d);}assert.deepEqual(up.m,copy);
});
test("a fallen log uses actual support, a narrower planted gait and free-arm balance",()=>{
  const h=platform(0,0,.37,2.5,.28);h.kind="log";h.yaw=0;
  const m=createMotion(0,1,0);m.position.y=h.maxY;m.supportId=h.id;
  for(const f of Object.values(m.feet)){f.point.y=h.maxY;f.supportId=h.id;}
  let plans=0,goalWidth=Infinity;
  for(let i=0;i<85;i++){
    tick(m,{x:0,z:-1},0,[h],null,true,false);
    if(m.step&&!m.step.lowStep&&m.supportId===h.id){assert(logSupport(m,[h]));assert.equal(m.step.balance,logArmBalance(m.step.average,(m.logTravel??0)+Math.hypot(m.step.end.x-m.step.start.x,m.step.end.z-m.step.start.z)));assert(m.step.flight===0);assert(m.step.stance<.5);goalWidth=Math.min(goalWidth,Math.abs(m.step.goal.x-m.step.end.x));plans++;}
    assert(!m.traversal);
  }
  assert(plans>20&&goalWidth<.06);assert(m.position.z<.1&&m.supportId===h.id);
  for(let i=0;i<60;i++)tick(m,{x:0,z:0},0,[h],null,true,false);
  assert(!m.walking&&m.supportId===h.id);
  assert(Math.hypot(m.feet.L.point.x-m.feet.R.point.x,m.feet.L.point.z-m.feet.R.point.z)>.12);
  assert(logArmBalance(0)===0&&logArmBalance(.4)<logArmBalance(.8)&&logArmBalance(1.18)===1);
  const beside=createMotion(.85,0,0);tick(beside,{x:0,z:-1},0,[h]);assert(!logSupport(beside,[h])&&beside.step?.balance===0);
});

test("downhill arm balance scales continuously with grade, momentum and running pace",()=>{
  const demand=grade=>downhillArmBalance(-grade,Math.min(.30,grade*1.65),1);
  const gentle=demand(.05),moderate=demand(.10),steep=demand(.20);
  assert(gentle>0&&gentle<.20);assert(moderate>.30&&moderate<.70);assert(steep>.90&&steep<=1);
  assert(downhillArmBalance(-.10,.03,1)<moderate);
  assert(downhillArmBalance(-.20,.30,.70)<.05);
  assert.equal(downhillArmBalance(0,0,1),0);
  for(let i=1;i<=200;i++)assert(demand(i/1000)>=demand((i-1)/1000)-1e-9);
});

test("a running jump carries momentum through a soft touchdown; harder drops absorb it",()=>{
  const gentle=landingProfile(0,jumpSettings.velocity),middle=landingProfile(.4,4.3),hard=landingProfile(1.2,6);
  assert(gentle.retained>.9&&gentle.duration<.12);
  assert(hard.retained<.15&&hard.duration>.35&&middle.retained<gentle.retained&&middle.retained>hard.retained);
  const m=createMotion(0,0,0),d={x:0,z:-1};for(let i=0;i<45;i++)tick(m,d);
  const launch=m.lastSpeed;let moved=0,landed=false;
  for(let i=0;i<65;i++){
    const before={...m.position};tick(m,d,1);
    if(m.traversal?.kind==="landing"){landed=true;moved+=Math.hypot(m.position.x-before.x,m.position.z-before.z);}
    else if(landed)break;
  }
  assert(landed&&moved>.10&&m.lastSpeed>launch*.70);
});
test("running touchdown keeps one planted lead and transfers a lifted trailing boot into the next stride",()=>{
  const m=createMotion(),d={x:0,z:-1};
  for(let i=0;i<45;i++)tick(m,d);
  let lead=null,trail=null,planted=null,initialTrail=null,landingFrames=0,lastTrail=null;
  for(let i=0;i<100;i++){
    tick(m,d,1);
    if(m.traversal?.kind==="landing"){
      const a=m.traversal;assert(a.bound);lead??=a.lead;trail=lead==="L"?"R":"L";
      planted??={...m.feet[lead].point};initialTrail??={...m.feet[trail].point};
      assert.deepEqual(m.feet[lead].point,planted);
      assert.equal(m.feet[trail].grounded,false);assert(m.feet[trail].lift>.05);
      lastTrail={...m.feet[trail].point};landingFrames++;
    }else if(lead&&m.step){
      assert.equal(m.step.swing,trail);assert(m.step.fromLift>.05);
      assert(Math.hypot(lastTrail.x-initialTrail.x,lastTrail.z-initialTrail.z)>.08);
      assert(m.lastSpeed>1.4&&landingFrames<9);return;
    }
  }
  assert.fail("no handoff to the next running stride");
});
test("buffered running jumps alternate the landing foot and retain momentum without repeat presses",()=>{
  const m=createMotion(-4.5,0,-Math.PI/2),d={x:1,z:0};
  for(let i=0;i<45;i++)tick(m,d);
  let id=1,queued=0,leads=[],lastLanding=0;
  const duration=2*jumpSettings.velocity/jumpSettings.gravity;
  for(let i=0;i<240;i++){
    tick(m,d,id);
    const a=m.traversal;
    if(a?.kind==="air"&&a.bound&&a.elapsed>duration-.13&&queued!==a.id&&id<3){queued=a.id;id++;}
    if(a?.kind==="landing"&&a.id!==lastLanding){lastLanding=a.id;assert(a.bound);assert(a.retained>.75);leads.push(a.lead);}
    if(leads.length===3&&!m.traversal)break;
  }
  assert.equal(m.traversalSerial,3);assert.equal(leads.length,3);
  assert.notEqual(leads[0],leads[1]);assert.equal(leads[0],leads[2]);
  assert.equal(landingInjuryImpact(6,false),6);
  assert(Math.abs(landingInjuryImpact(jumpSettings.velocity,true)-3.15)<1e-8);
});
test("weak input and a brief nudge do not walk off a crown; sustained intent does",()=>{
  const h=platform(0,0,.52,.52,.35),m=createMotion(0,-.18,0);m.supportId=h.id;m.position.y=h.maxY;
  for(const f of Object.values(m.feet)){f.supportId=h.id;f.point.y=h.maxY;}
  for(let i=0;i<120;i++)advanceMotion(m,dt,{x:0,z:-.25},false,null,undefined,null,[h],0,true,true,true);
  assert.equal(m.supportId,h.id);assert(!m.traversal);
  for(let i=0;i<4;i++)advanceMotion(m,dt,{x:0,z:-1},false,null,undefined,null,[h],0,true,true,true);
  for(let i=0;i<40;i++)advanceMotion(m,dt,{x:0,z:0},false,null,undefined,null,[h],0,true,true,true);
  assert.equal(m.supportId,h.id);assert(!m.traversal);
  for(let i=0;i<160;i++)advanceMotion(m,dt,{x:0,z:-.8},false,null,undefined,null,[h],0,true,true,true);
  assert.equal(m.supportId,"ground");assert(m.position.z<h.minZ-.25);
});
test("log arms reach full extension over several strides, not the first one",()=>{
  assert(logArmBalance(1.18,0)<.2);
  assert(logArmBalance(1.18,.45)<.6);
  assert(logArmBalance(1.18,1.1)>.98);
});

test("angled jump can catch a neighboring crown, then buffer the next jump off it",()=>{
  const a=platform(0,0,.64,.60,.70);a.id="a";
  const b=platform(.85,-1.8,.54,.50,1.75);b.id="b";
  const c=platform(1.45,-3.06,.54,.50,2.4);c.id="c";
  const hulls=[a,b,c],m=createMotion(),mounts=[];
  m.position.y=a.maxY;m.supportId=a.id;for(const f of Object.values(m.feet)){f.point.y=a.maxY;f.supportId=a.id;}
  let id=1,queued=false,firstGrab=false,secondGrab=false;
  for(let i=0;i<230;i++){
    let dir={x:Math.sin(.4)*.85,z:-Math.cos(.4)*.85};
    if(firstGrab){const dx=c.x-m.position.x,dz=c.z-m.position.z,n=Math.hypot(dx,dz);dir={x:dx/n*.85,z:dz/n*.85};}
    if(secondGrab)dir={x:0,z:0};
    if(firstGrab&&!queued&&m.traversal?.kind==="mantle"&&m.traversal.duration-m.traversal.elapsed<.12){id=2;queued=true;}
    const before={...m.position};
    advanceMotion(m,dt,dir,false,null,undefined,null,hulls,id,true,true,true);
    assert(Math.hypot(m.position.x-before.x,m.position.z-before.z)<.14,"no lateral snap");
    const t=m.traversal;
    if(t?.fromAir&&t.obstacleId==="b")firstGrab=true;
    if(t?.fromAir&&t.obstacleId==="c")secondGrab=true;
    if(m.supportId&&m.supportId!==a.id&&!t&&mounts.at(-1)!==m.supportId){
      mounts.push(m.supportId);const hit=supportOn(hulls,m.supportId,m.position.x,m.position.z,true);
      assert(hit&&Math.abs(hit.y-m.position.y)<1e-7);
    }
    if(secondGrab&&m.supportId===c.id&&!t)break;
  }
  assert(queued&&firstGrab&&secondGrab);assert.deepEqual(mounts,["b","c"]);
  assert.equal(m.lastJumpId,2);assert.equal(m.traversalSerial,4);
});

test("controlled airborne step-off can grasp a higher neighboring ledge; letting go cannot",()=>{
  const a=platform(0,0,.64,.60,.65);a.id="a";
  const b=platform(.42,-1.37,.54,.50,1.30);b.id="b";
  for(const keepMoving of [true,false]){
    const m=createMotion(0,-.10,0),hulls=[a,b];
    m.position.y=a.maxY;m.supportId=a.id;for(const f of Object.values(m.feet)){f.point.y=a.maxY;f.supportId=a.id;}
    let airborne=false,grab=false,stood=false;
    for(let i=0;i<150;i++){
      const dir=grab||airborne&&!keepMoving?{x:0,z:0}:{x:Math.sin(.3)*.85,z:-Math.cos(.3)*.85};
      advanceMotion(m,dt,dir,false,null,undefined,null,hulls,0,true,true,true);
      if(m.traversal?.kind==="air"){airborne=true;assert.equal(m.traversal.jump,false);}
      if(m.traversal?.fromAir&&m.traversal.obstacleId===b.id)grab=true;
      if(m.supportId===b.id&&!m.traversal){stood=true;break;}
    }
    assert(airborne);assert.equal(grab,keepMoving);assert.equal(stood,keepMoving);
  }
});

test("off-axis jump can catch from its first flight rather than requiring a face-on restart",()=>{
  const h=platform(.25,-1.5,.54,.50,1.05),m=createMotion();let caught=false,stood=false;
  for(let i=0;i<130;i++){
    const dir=caught?{x:0,z:0}:{x:Math.sin(.6)*.85,z:-Math.cos(.6)*.85};
    advanceMotion(m,dt,dir,false,null,undefined,null,[h],1,true,true,true);
    if(m.traversal?.fromAir){caught=true;assert.equal(m.traversal.id,2);assert(m.traversal.start.y>base+.12);}
    if(m.supportId===h.id&&!m.traversal){stood=true;break;}
  }
  assert(caught&&stood);assert.equal(m.lastJumpId,1);
});

test("walk, jog and run emit once when the swing foot actually plants",()=>{
  for(const pace of [.20,.44,.73,1]){
    const m=createMotion(),planted=new Set(),heard=new Set(),feet=[];
    let pose;
    const view={
      step(t,dt,mYaw,m,targets){
        pose=targets[m.step.swing];
        if(pose.grounded&&!m.step.lowStep&&!m.step.turnOnly&&!m.step.settling&&m.step.average>.08)planted.add(m.step);
      },
      stepContact(point,speed,supportId){
        assert.equal(pose.grounded,true);
        assert.equal(point,pose.point);
        assert.equal(supportId,pose.supportId);
        assert.equal(speed,m.step.average);
        assert.ok(!heard.has(m.step));
        heard.add(m.step);feet.push(m.step.swing);
      }
    };
    for(let i=0;i<240;i++)advanceMotion(m,1/60,{x:0,z:-pace},false,null,undefined,view);
    assert.deepEqual(heard,planted);
    assert.ok(heard.size>8);
    assert.ok(feet.every((side,i)=>!i||side!==feet[i-1]));
  }
});

test("keyboard diagonals and right-angle steering preserve walking and running momentum",()=>{
  for(const strength of [.44,1])for(const yaw of [0,.37,2.9])for(const angle of [-Math.PI/2,-Math.PI/4,Math.PI/4,Math.PI/2])for(const phase of [0,5,10]){
    const m=createMotion(0,0,yaw),drive=a=>({x:-Math.sin(a)*strength,z:-Math.cos(a)*strength});
    const view={step(_t,_dt,_look,m,feet){
      const left=feet.L.point,right=feet.R.point;
      assert((left.x-right.x)*Math.cos(m.yaw)-(left.z-right.z)*Math.sin(m.yaw)>.07,"feet remain on their own sides");
    }};
    for(let i=0;i<64+phase;i++)tick(m,drive(yaw));
    const normal=m.lastSpeed;
    for(const target of [yaw+angle,yaw]){
      let min=Infinity;
      for(let i=0;i<60;i++){
        const before=m.position;
        advanceMotion(m,dt,drive(target),false,null,undefined,view,[]);
        min=Math.min(min,Math.hypot(m.position.x-before.x,m.position.z-before.z)/dt);
        assert(!m.step?.braking&&!m.step?.turnOnly,"steering keeps a moving gait");
      }
      assert(min>normal*.67,`speed floor ${min} for ${strength} at ${angle}`);
      assert(Math.cos(m.yaw-target)>.999,"turn converges without overshoot");
    }
    for(let i=0;i<75;i++)tick(m,{x:0,z:0});
    assert(!m.walking&&!m.step&&m.lastSpeed===0);
  }
});

test("a deliberate reversal still brakes, rotates and resumes forward movement",()=>{
  const m=createMotion();
  for(let i=0;i<72;i++)tick(m,{x:0,z:-1});
  let brakes=false,pivots=false;
  for(let i=0;i<90;i++){
    tick(m,{x:0,z:1});
    brakes||=!!m.step?.braking;pivots||=!!m.step?.turnOnly;
  }
  assert(brakes&&pivots);
  assert(Math.cos(m.yaw)<-.999&&m.lastSpeed>2);
});

test("a sudden running reversal reserves a short skid, planted pivot and push-off",async()=>{
  const {sampleRunPivot}=await import("../src/game/motor.js");
  for(const phase of [0,3,6,9])for(const yaw of [0,.73,2.9]){
    const m=createMotion(0,0,yaw),dir={x:-Math.sin(yaw),z:-Math.cos(yaw)},opposite={x:-dir.x,z:-dir.z};
    for(let i=0;i<72+phase;i++)tick(m,dir);
    let plan=null,entered=-1,exited=-1,pivots=0;
    for(let i=0;i<55;i++){
      const before=m.position;
      tick(m,opposite);
      assert(Math.hypot(m.position.x-before.x,m.position.z-before.z)<.085);
      if(m.step?.pivot&&!plan){plan=structuredClone(m.step);entered=i;pivots++;}
      if(plan&&!m.step?.pivot&&exited<0)exited=i;
    }
    assert(plan&&pivots===1&&entered<=12&&exited-entered<=25);
    assert(Math.cos(m.yaw-yaw)<-.999&&m.lastSpeed>2);
    const midway=sampleRunPivot(plan,plan.pivot.brake*.5),sideways=sampleRunPivot(plan,plan.pivot.brake);
    assert(Math.abs(midway.yaw-plan.yawStart)>Math.abs(plan.pivot.angle)*.25,"turns into the skid rather than sliding straight");
    assert(Math.abs(sideways.yaw-plan.yawStart-plan.pivot.angle*.5)<1e-8,"half turn completed as the skid plants");
    const near=sampleRunPivot(plan,plan.pivot.brake-1e-5),after=sampleRunPivot(plan,plan.pivot.brake+1e-5);
    assert(Math.hypot(near.position.x-after.position.x,near.position.z-after.position.z)<.001);
    for(const side of ["L","R"])assert(Math.hypot(near.feet[side].point.x-after.feet[side].point.x,near.feet[side].point.z-after.feet[side].point.z)<.001);
    const planted=sideways.feet[plan.support].point;
    for(let i=0;i<=100;i++){
      const t=i/100,q=sampleRunPivot(plan,t);
      const {L,R}=q.feet;
      assert((L.point.x-R.point.x)*Math.cos(q.yaw)-(L.point.z-R.point.z)*Math.sin(q.yaw)>.07,"feet never cross");
      if(t>=plan.pivot.brake){assert.deepEqual(q.feet[plan.support].point,planted);assert.equal(q.feet[plan.support].lift,0);}
      assert.deepEqual(q,sampleRunPivot(JSON.parse(JSON.stringify(plan)),t));
    }
    const remote={...m,position:{...plan.start},step:{...plan,elapsed:plan.duration*.65}};
    let shown;
    presentMotion(remote,dt,{step(_t,_dt,_look,m,feet){shown={position:m.position,yaw:m.yaw,feet};}},null,undefined,[]);
    const q=sampleRunPivot(plan,.65);assert.deepEqual(shown,{position:q.position,yaw:q.yaw,feet:q.feet});
  }
});

test("the running pivot is optional, avoids solid props, and never triggers from walking or an ordinary stop",()=>{
  for(const pace of [.44,1]){
    const m=createMotion();for(let i=0;i<75;i++)tick(m,{x:0,z:-pace});
    const d=pace<1?{x:0,z:.44}:{x:0,z:0};
    for(let i=0;i<60;i++){tick(m,d);assert(!m.step?.pivot);}
  }
  const m=createMotion(),h=platform(0,-3.4,.55,.22,.9);h.id="pivot-wall";
  // The wall must exist before any stride is reserved. Approach it at
  // speed, then reverse just before the ordinary stride meets the hull.
  for(let i=0;i<120&&m.position.z>h.maxZ+bodyRadius+.22;i++)tick(m,{x:0,z:-1},0,[h],null,true,false);
  assert(m.lastSpeed>1.7);
  for(let i=0;i<95;i++){
    tick(m,{x:0,z:1},0,[h],null,true,false);
    assert(!hullContains(h,m.position.x,m.position.z,bodyRadius-.006));
  }
});

test("a jump tapped during the skid waits for stable footing then launches in the new direction",()=>{
  const m=createMotion();for(let i=0;i<72;i++)tick(m,{x:0,z:-1});
  for(let i=0;i<14&&!m.step?.pivot;i++)tick(m,{x:0,z:1});
  assert(m.step?.pivot);
  tick(m,{x:0,z:1},1);
  assert(m.step?.pivot&&!m.traversal);
  for(let i=0;i<31&&!m.traversal;i++)tick(m,{x:0,z:1},1);
  assert(m.traversal?.kind==="air"&&m.traversal.velocityZ>0);
});
