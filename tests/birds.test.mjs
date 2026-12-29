import assert from "node:assert/strict";
import {test} from "node:test";
import {generateLayout,spawn} from "../src/game/layout.js";
import {createWorld,persistentCheckpoint,restoreWorld,protocolVersion} from "../src/game/world.js";
import {birdHabitat,generateBirds,birdPathClear,birdSample,advanceBirds,birdVariants,birdRules,birdSizes,hangingContact,hangPhase} from "../src/game/wildlife/bird.js";
import {birdPose} from "../src/animals/bird.js";
import {terrainHeight} from "../src/environment/terrain.js";
import {treePlacementFacts} from "../src/environment/wood-geometry.js";
import {distance} from "../src/game/wildlife/common.js";
const layouts=[0,7,42].map(seed=>{const layout=generateLayout(seed,40);return {layout,rows:Object.values(generateBirds(layout))};});
test("sparse species and perches on real authored contact surfaces across seeds",()=>{
  for(const {layout,rows} of layouts){
    assert(rows.length>=5&&rows.length<=birdRules.count);
    assert(birdVariants.every(v=>rows.some(f=>f.variant===v)));
    assert(rows.some(f=>Math.hypot(f.home.x,f.home.z)<14));
    assert(distance(rows[0].nodes[rows[0].node],spawn)<=4.0);
    assert(rows.slice(0,3).every(f=>distance(f.nodes[f.node],spawn)<15));
    assert.deepEqual(Object.values(generateBirds(layout)),rows);
    const h=birdHabitat(layout);
    for(const f of rows){
      assert(f.airNodes.length>=2&&f.groundNodes.length>=2);
      for(const i of f.airNodes){
        const node=f.nodes[i];assert(node.y>terrainHeight(node.x,node.z)+.12);
        if(node.branch!=null){
          const index=layout.treeHulls.findIndex(h=>h.id===node.supportId);
          const facts=treePlacementFacts(layout.trees[index]);
          assert(facts.birdPerches.some(p=>p.limb===node.branch&&p.point.y===node.y&&distance(p.point,node)<1e-7));
          assert(node.windTree);
        }
      }
      for(const [i,links] of f.links.entries())for(const l of links)assert(birdPathClear(h,f.nodes[i],f.nodes[l.to],l));
    }
  }
});
test("flight has continuous takeoff, curved route and exact planted landing",()=>{
  for(const {rows} of layouts)for(const f0 of rows){
    const f=structuredClone(f0),from=f.groundNodes[0],l=f.links[from].find(l=>l.kind==="flight"&&f.nodes[l.to].supportId!=="ground");
    assert(l);f.action={kind:"flight",from,to:l.to,startTick:0,endTick:120};f.yaw=0;
    const a=birdSample(f,0),b=birdSample(f,120),mid=birdSample(f,60);
    assert(!a.airborne&&mid.airborne&&!b.airborne&&b.perched);
    assert.equal(a.x,f.nodes[from].x);assert.equal(a.y,f.nodes[from].y);
    assert.equal(b.x,f.nodes[l.to].x);assert.equal(b.y,f.nodes[l.to].y);
    assert(mid.arc>.1);
    for(let t=0;t<120;t++){const p=birdSample(f,t),q=birdSample(f,t+1);assert(Math.hypot(q.x-p.x,q.y-p.y,q.z-p.z)<.30);}
  }
});
test("running approach chooses a safe visible flee; a patient visitor can observe",()=>{
  let fled=0,landed=0,total=0;
  for(const {layout,rows} of layouts)for(const original of rows)for(let dir=0;dir<8;dir++){
    const f=structuredClone(original);f.node=f.groundNodes[0];f.action={kind:"rest",from:f.node,to:f.node,startTick:0,endTick:10};
    const p=f.nodes[f.node],pos={x:p.x+1.6*Math.cos(dir*Math.PI/4),y:p.y,z:p.z+1.6*Math.sin(dir*Math.PI/4)};
    const state={seed:layout.seed,tick:6,wildlife:{[f.id]:f},players:{visitor:{connected:true,motion:{position:pos,step:{average:2.6}}}}};
    advanceBirds(state);total++;
    if(f.action.kind==="flee"){fled++;assert.notEqual(f.action.to,f.action.from);const end=f.nodes[f.action.to];assert(Math.hypot(end.x-pos.x,end.y-pos.y,end.z-pos.z)>Math.hypot(p.x-pos.x,p.y-pos.y,p.z-pos.z));}
    for(let t=12;t<480;t+=6){state.tick=t;advanceBirds(state);if(f.nodes[f.node].supportId!=="ground"){landed++;break;}}
  }
  console.log("bird approach scenarios",total,"immediate flight",fled,"elevated escape",landed);
  assert(fled/total>.80&&landed/total>.65);
});
test("nighttime resting bird does not chatter or perform restless foraging",()=>{
  const f=structuredClone(layouts[0].rows[1]),p=f.nodes[f.node],state={seed:0,tick:Math.round(14/24*18*60*60/6)*6,wildlife:{[f.id]:f},players:{p:{connected:true,motion:{position:{x:p.x+8,y:p.y,z:p.z},idleTime:5}}}};
  f.action.endTick=0;for(let i=0;i<40;i++){advanceBirds(state);if(f.action.kind==="roost")break;state.tick=Math.ceil(f.action.endTick/6)*6;}
  assert.equal(f.action.kind,"roost");assert.equal(f.node,f.roostNode);assert(f.action.endTick-state.tick>=480);
});
test("shared pose has tucked feet, articulated wings, and distinct peck, preen and call",()=>{
  const rest=birdPose("rest",.5,0,1),flight=birdPose("flight",.25,.2,1),peck=birdPose("peck",.5,0,.23),preen=birdPose("preen",.5,0,1);
  assert.equal(rest.spread,0);assert(flight.spread>.8&&flight.tuck>.6);assert(peck.headPitch<-.2);assert(preen.headYaw>1);
  assert(birdPose("call",.5,0,1).jaw>.2);
});
test("compact bird decisions and legacy worlds restore the same seeded birds without changing other animals or items",()=>{
  const {layout}=layouts[0],s=createWorld(layout.seed,layout),cp=persistentCheckpoint(s);
  assert.equal(Object.values(cp.wildlife).filter(f=>f.action.kind==="peck"||f.action.kind==="rest").length>=6,true);
  for(const f of Object.values(cp.wildlife))assert(!f.nodes&&!f.links);
  const legacy=structuredClone(s);legacy.version=65;legacy.wildlife=Object.fromEntries(Object.entries(legacy.wildlife).filter(([,f])=>f.species!=="bird"));
  const restored=restoreWorld(legacy);assert.equal(restored.version,protocolVersion);assert.deepEqual(restored.wildlife,s.wildlife);assert.deepEqual(restored.items,s.items);
  assert.deepEqual(restoreWorld(cp).wildlife,s.wildlife);
});

test("old bird routes migrate without applying obsolete contact indexes",()=>{
  const {layout}=layouts[0],s=createWorld(layout.seed,layout),old=structuredClone(s);
  const bird=Object.values(old.wildlife).find(f=>f.species==="bird"),frog=Object.values(old.wildlife).find(f=>f.species==="frog");
  old.version=67;bird.serial=40;bird.node=250;bird.action={...bird.action,from:250,to:250};
  frog.serial=11;
  const restored=restoreWorld(old);
  assert.equal(restored.wildlife[bird.id].serial,0);
  assert.equal(restored.wildlife[frog.id].serial,11);
  assert.deepEqual(restored.items,s.items);
  const compact=persistentCheckpoint(s);compact.version=67;compact.wildlife[bird.id].node=250;
  assert.deepEqual(restoreWorld(compact).wildlife,s.wildlife);
});

test("larger birds give quiet visitors time to watch, while a run still startles them",()=>{
  assert.deepEqual(birdSizes,{robin:.4165,blueTit:.34,blackbird:.476});
  for(const {layout,rows} of layouts){
    for(const original of rows){
      const f=structuredClone(original);f.node=f.groundNodes[0];f.action={kind:"peck",from:f.node,to:f.node,startTick:0,endTick:60*7};
      const p=f.nodes[f.node],pos={x:p.x+1.5,y:p.y,z:p.z};
      const state={seed:layout.seed,tick:6,wildlife:{[f.id]:f},players:{visitor:{connected:true,motion:{position:pos,step:{average:.50}}}}};
      for(let t=6;t<360;t+=6){state.tick=t;advanceBirds(state);assert.equal(f.action.kind,"peck");}
      state.players.visitor.motion.step.average=2.6;state.tick=360;advanceBirds(state);
      assert.equal(f.action.kind,"flee");
    }
  }
});

test("persistent pursuit favors more distant safe retreats, not another tiny hop",()=>{
  let n=0,longer=0,firstTotal=0,pursuedTotal=0;
  for(const {layout,rows} of layouts)for(const original of rows)for(let dir=0;dir<8;dir++){
    const f=structuredClone(original);f.node=f.groundNodes[0];f.action={kind:"rest",from:f.node,to:f.node,startTick:0,endTick:120};
    const p=f.nodes[f.node],pos={x:p.x+1.6*Math.cos(dir*Math.PI/4),y:p.y,z:p.z+1.6*Math.sin(dir*Math.PI/4)};
    const state={seed:layout.seed,tick:6,wildlife:{[f.id]:f},players:{visitor:{connected:true,motion:{position:pos,step:{average:2.6}}}}};
    const pursued=structuredClone(f);pursued.calmUntil=400;
    advanceBirds(state);
    state.wildlife[f.id]=pursued;advanceBirds(state);
    if(f.action.kind!=="flee"||pursued.action.kind!=="flee")continue;
    const first=distance(p,f.nodes[f.action.to]),far=distance(p,pursued.nodes[pursued.action.to]);
    const end=pursued.nodes[pursued.action.to];assert(Math.hypot(end.x-pos.x,end.y-pos.y,end.z-pos.z)>Math.hypot(p.x-pos.x,p.y-pos.y,p.z-pos.z));
    n++;firstTotal+=first;pursuedTotal+=far;if(far>first+.2)longer++;
  }
  console.log("retreat lengths",n,firstTotal/n,pursuedTotal/n,"longer",longer);
  assert(n>=125&&firstTotal/n>=4.4&&pursuedTotal/n>=6.0&&pursuedTotal>firstTotal*1.10);
});

test("v68 full and compact saves keep current bird decisions but regenerate smaller birds",()=>{
  const s=createWorld(layouts[0].layout.seed,layouts[0].layout);
  const old=structuredClone(s),bird=Object.values(old.wildlife).find(f=>f.species==="bird");
  old.version=68;bird.size/=.85;bird.serial=12;bird.calmUntil=400;
  const restored=restoreWorld(old);assert.equal(restored.wildlife[bird.id].size,s.wildlife[bird.id].size);
  assert.equal(restored.wildlife[bird.id].serial,12);assert.equal(restored.wildlife[bird.id].calmUntil,400);
  const cp=persistentCheckpoint(old);assert.equal(restoreWorld(cp).wildlife[bird.id].size,s.wildlife[bird.id].size);
  assert.deepEqual(restored.items,s.items);
});

test("distant refuge contacts are appended, bounded, and connected to original local graph",()=>{
  let available=0;
  for(const {rows} of layouts)for(const f of rows){
    const refuges=f.nodes.map((p,i)=>p.escapeOnly?i:-1).filter(i=>i>=0);
    assert(refuges.length<=3);
    for(const i of refuges){
      assert(f.links[i].length>0&&f.links[i].some(l=>!f.nodes[l.to].escapeOnly));
      assert(f.links[i].every(l=>f.links[l.to].some(r=>r.to===i)));
    }
    if(refuges.length)available++;
  }
  assert(available>=15);
});

test("species share one repertoire but express distinct natural habits",()=>{
  const totals={};
  for(const {layout,rows} of layouts)for(const original of rows){
    const f=structuredClone(original),p={x:f.home.x+8,y:f.home.y,z:f.home.z+2};
    const state={seed:layout.seed,tick:0,wildlife:{[f.id]:f},players:{p:{connected:true,motion:{position:p,idleTime:8}}}};
    let previous=f.serial;const counts=totals[f.variant]??={};
    for(let tick=0;tick<60*240;tick+=6){
      state.tick=tick;advanceBirds(state);
      if(f.serial===previous)continue;
      previous=f.serial;const a=f.action;counts[a.kind]=(counts[a.kind]??0)+1;
      if(["hop","flight","flee","startled"].includes(a.kind))assert(f.links[a.from].some(l=>l.to===a.to));
      if(a.kind==="hang")assert(f.nodes[a.from].hang);
      if(a.kind==="rummage"&&f.nodes[a.from].litter)counts.leafRummage=(counts.leafRummage??0)+1;
    }
  }
  console.log("species habits",totals);
  assert(totals.robin.hop>30&&totals.robin.curious>30);
  assert(totals.blueTit.hang>=4&&totals.blueTit.flight>(totals.robin.flight??0));
  assert(totals.blackbird.rummage>25&&totals.blackbird.leafRummage>5);
  for(const c of Object.values(totals))for(const k of ["preen","call","ruffle","stretch"])assert(c[k]>3);
});
test("branch acrobatics keep feet on the real branch cross-section and return upright",()=>{
  let contacts=0;for(const {rows} of layouts)for(const f0 of rows.filter(f=>f.variant==="blueTit"))for(const [i,node] of f0.nodes.entries()){
    if(!node.hang)continue;contacts++;const g=node.hang,r=Math.hypot(g.rx,g.ry,g.rz);
    for(const yaw of [node.perchYaw,node.perchYaw+Math.PI]){
      const f=structuredClone(f0);f.node=i;f.yaw=yaw;f.action={kind:"hang",from:i,to:i,startTick:0,endTick:120};
      const top=birdSample(f,0),bottom=birdSample(f,60),end=birdSample(f,120);
      assert(Math.hypot(top.x-node.x,top.y-node.y,top.z-node.z)<1e-8);
      assert(bottom.y<top.y-.04&&Math.abs(bottom.pitch-Math.PI)<1e-7);
      assert(Math.hypot(end.x-node.x,end.y-node.y,end.z-node.z)<1e-8&&Math.abs(end.pitch)<1e-8);
      for(let t=0;t<=120;t++){
        const p=hangingContact(node,t/120,yaw);
        assert(Math.abs(Math.hypot(p.x-g.cx,p.y-g.cy,p.z-g.cz)-r)<1e-6);
        assert(birdSample(f,t).perched);
      }
    }
  }
  assert(contacts>=6);
});
test("calls get local answers and direct alarms alert neighboring birds but do not relay forever",()=>{
  let attempts=0,replies=0,alarms=0;
  for(const {layout,rows} of layouts)for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    const source0=rows[i],receiver0=rows[j];
    const linksNear=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)>1&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<5.45;
    const sources=source0.nodes.map((p,k)=>source0.links[k].some(l=>l.kind==="flight")?k:-1).filter(k=>k>=0),receivers=receiver0.nodes.map((p,k)=>receiver0.links[k].length?k:-1).filter(k=>k>=0);
    const srcIndex=sources.find(a=>receivers.some(b=>linksNear(source0.nodes[a],receiver0.nodes[b])));
    if(srcIndex==null)continue;
    const recvIndex=receivers.find(b=>linksNear(source0.nodes[srcIndex],receiver0.nodes[b]));
    const src=structuredClone(source0),r=structuredClone(receiver0);src.node=srcIndex;r.node=recvIndex;
    const p=r.nodes[recvIndex],visitor={connected:true,motion:{position:{x:p.x+9,y:p.y,z:p.z},idleTime:10}};
    const base=()=>({kind:"rest",from:recvIndex,to:recvIndex,startTick:-100,endTick:240});
    r.action=base();src.action={kind:"call",from:srcIndex,to:srcIndex,startTick:0,endTick:66};
    const state={seed:layout.seed,tick:36,wildlife:{[src.id]:src,[r.id]:r},players:{p:visitor}};
    advanceBirds(state);attempts++;if(r.action.kind==="reply")replies++;
    r.action=base();r.calmUntil=0;src.action={kind:"flee",from:srcIndex,to:src.links[srcIndex].find(l=>l.kind==="flight").to,startTick:0,endTick:160};
    advanceBirds(state);if(r.action.kind==="alarm"||r.action.kind==="startled")alarms++;
    assert(r.action.kind!=="flee");
    r.action=base();r.calmUntil=0;src.action.kind="startled";advanceBirds(state);assert.equal(r.action.kind,"rest");
    src.action.kind="reply";src.action.to=srcIndex;advanceBirds(state);assert.equal(r.action.kind,"rest");
  }
  console.log("social opportunities",attempts,"replies",replies,"alarms",alarms);
  assert(attempts>=5&&replies>=attempts*.45&&alarms===attempts);
});
test("expressive curves are bounded and have deliberate distinct poses",()=>{
  const robin=birdPose("curious",.4,0,1,"robin"),tit=birdPose("curious",.4,0,1,"blueTit");
  assert(Math.abs(robin.headRoll)>Math.abs(tit.headRoll));
  assert(birdPose("ruffle",.5,0,1).puff>.15);
  assert(birdPose("stretch",.5,0,1).spread>.65);
  assert(birdPose("rummage",.18,0,1,"blackbird").headPitch<-.4);
  for(const kind of ["curious","alarm","ruffle","stretch","rummage","hang","reply","startled"])for(let t=0;t<=100;t++){
    const p=birdPose(kind,t/100,t/100,t/30);assert(Object.values(p).every(Number.isFinite));assert(p.spread>=0&&p.spread<=1);
  }
  assert.equal(hangPhase(0),0);assert.equal(hangPhase(.5),Math.PI);assert.equal(hangPhase(1),0);
});
test("opening camp can witness spontaneous robin hops and actual call-and-response",()=>{
  const {layout,rows}=layouts[0],birds=Object.fromEntries(rows.map(f=>[f.id,structuredClone(f)])),p={...spawn,y:terrainHeight(spawn.x,spawn.z)};
  const state={seed:layout.seed,tick:0,wildlife:birds,players:{p:{connected:true,motion:{position:p,idleTime:12}}}},last={},observed={hops:0,replies:0};
  for(let tick=0;tick<60*300;tick+=6){
    state.tick=tick;advanceBirds(state);
    for(const f of Object.values(birds))if(last[f.id]!==f.serial){
      last[f.id]=f.serial;if(f.variant==="robin"&&f.action.kind==="hop")observed.hops++;
      if(f.action.kind==="reply")observed.replies++;
    }
  }
  assert(observed.hops>=5&&observed.replies>=3);
});
