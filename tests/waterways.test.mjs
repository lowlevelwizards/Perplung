import test from "node:test";
import assert from "node:assert/strict";
import {terrainTileDescriptors,waterTileData,waterTileHasWater,terrainHeight,waterAt,waterProfile,clearOfWater,trailSegments,surfaceAt} from "../src/environment/terrain.js";
import {generateLayout} from "../src/game/layout.js";
import {vegetationForLayout,terrainPace} from "../src/environment/vegetation-query.js";
import {advancePlayerMotion} from "../src/game/world.js";
import {supportOn} from "../src/game/collision.js";
import {createMotion} from "../src/game/motor.js";
test("one downhill creek connects two broad pools and leaves camp dry",()=>{
  let last=Infinity,wet=0;
  for(let z=-11;z<=42;z+=.25){
    const p=waterProfile(z),w=waterAt(p.x,z);
    assert(p.level<=last+1e-9);last=p.level;
    if(w){wet++;assert(w.depth>0&&Math.abs(w.y-terrainHeight(p.x,z)-w.depth)<1e-8);}
  }
  assert(wet>205);
  assert(waterProfile(12).width>2.3&&waterProfile(41).width>2.3);
  assert(waterAt(waterProfile(12).x,12).depth>.35);
  for(let x=-3;x<=3;x+=.5)for(let z=-3;z<=3;z+=.5)assert(!waterAt(x,z));
  const fords=trailSegments.map(s=>waterAt((s.a[0]+s.b[0])/2,(s.a[1]+s.b[1])/2)).filter(Boolean);
  assert(fords.length>3&&fords.every(w=>w.depth<.18));
});
test("chunk water geometry clips exactly to the shared terrain and stays compact",()=>{
  let triangles=0,tiles=0;
  for(const tile of terrainTileDescriptors()){
    const m=waterTileData(tile);assert.equal(waterTileHasWater(tile),!!m);if(!m)continue;tiles++;triangles+=m.indices.length/3;
    for(let k=0;k<m.indices.length;k+=3){
      const [a,b,c]=m.indices.slice(k,k+3).map(i=>m.positions.slice(i*3,i*3+3));
      const [x,y,z]=a.map((v,i)=>(v+b[i]+c[i])/3);
      const wet=waterAt(x,z);assert(wet&&Math.abs(y-wet.y-.003)<1e-7);
      assert(y>=terrainHeight(x,z)+.006);
    }
  }
  assert(tiles<16&&triangles<1800&&triangles>400);
});
test("water ecology and wading use the same surface information",()=>{
  const l=generateLayout(0),q=vegetationForLayout(l);
  assert(l.trees.every(t=>!waterAt(t.x,t.z)));
  assert(l.bushes.every(t=>!waterAt(t.x,t.z)));
  assert(l.items.every(t=>t.supportId!=="ground"||!waterAt(t.x,t.z)));
  assert(l.placements.pebble.some(p=>p.habitat==="bank"&&waterAt(p.x,p.z)));
  assert(l.woodHulls.some(h=>h.kind==="log"&&waterAt(h.x,h.z)));
  assert(l.placements.boulder.some(r=>waterAt(r.x,r.z)));
  const p=waterProfile(12),m=createMotion(p.x,12);
  assert(q.motionAt(m.position).water>.3);
  const pace=terrainPace(q.motionAt(m.position));
  assert(pace.cap<.5&&pace.speed<.85);
  for(let i=0;i<20;i++)advancePlayerMotion(m,1/60,{x:0,z:1},{vegetation:q,obstacles:[]});
  assert(m.pace<.50&&m.step.gait.flight===0);
});

test("stepping stone crowns accommodate real jumps and the log bridge walks smoothly both ways",()=>{
  const l=generateLayout(0),obstacles=l.solidHulls,vegetation=vegetationForLayout(l);
  const stones=l.placements.boulder.filter(r=>r.shape==="stepping");assert.equal(stones.length,3);
  const hull=r=>l.rockHulls[l.placements.boulder.indexOf(r)];
  for(const r of stones){
    const h=hull(r),w=waterAt(r.x,r.z);
    assert(w&&Math.abs(h.maxY-w.y-.13)<.015);
    assert(supportOn(obstacles,h.id,r.x,r.z,true));
    for(const p of [-.113,.113])assert(supportOn(obstacles,h.id,r.x,r.z+p));
  }
  for(let j=0;j<2;j++)for(const strength of [.7,1]){
    const a=stones[j],b=stones[j+1],ha=hull(a),hb=hull(b),n=Math.hypot(b.x-a.x,b.z-a.z),dx=(b.x-a.x)/n,dz=(b.z-a.z)/n;
    const m=createMotion(a.x,a.z,Math.atan2(-dx,-dz));m.supportId=ha.id;m.position.y=ha.maxY;
    for(const f of Object.values(m.feet)){f.supportId=ha.id;f.point.y=ha.maxY;}
    for(let i=0;i<110;i++){
      advancePlayerMotion(m,1/60,{x:dx*strength,z:dz*strength,jumpId:1},{obstacles,vegetation});
      if(m.traversal?.kind==="landing")break;
    }
    assert.equal(m.supportId,hb.id);
  }
  const log=l.deadwood.find(r=>r.bridge),h=l.woodHulls.find(h=>h.x===log.x&&h.z===log.z);
  for(const dir of [-1,1]){
    const dx=Math.sin(log.yaw)*dir,dz=Math.cos(log.yaw)*dir,m=createMotion(log.x-dx*2.15,log.z-dz*2.15,Math.atan2(-dx,-dz));
    const seen=new Set();
    for(let i=0;i<420;i++){
      advancePlayerMotion(m,1/60,{x:dx*.68,z:dz*.68},{obstacles,vegetation});
      seen.add(m.traversal?.kind??m.step?.lowStep?.kind??m.supportId);
      if((m.position.x-log.x)*dx+(m.position.z-log.z)*dz>2.05)break;
    }
    assert(seen.has("up")&&seen.has(h.id)&&seen.has("down"));
    assert(!seen.has("air")&&!seen.has("mantle")&&!seen.has("climb"));
    assert((m.position.x-log.x)*dx+(m.position.z-log.z)*dz>2.05&&m.supportId==="ground");
  }
});

test("holding the thumbstick across stepping stones reserves alternating momentum-carrying hops",()=>{
  const l=generateLayout(0),obstacles=l.solidHulls,vegetation=vegetationForLayout(l),stones=l.placements.boulder.filter(r=>r.shape==="stepping");
  for(const dir of [-1,1]){
    const first=dir===1?stones[0]:stones.at(-1),last=dir===1?stones.at(-1):stones[0];
    const m=createMotion(first.x-dir*.9,first.z,dir===1?-Math.PI/2:Math.PI/2),hops=[],landed=new Set();
    for(let i=0;i<400;i++){
      const before={...m.position};advancePlayerMotion(m,1/60,{x:dir*.84,z:0},{obstacles,vegetation});
      assert(Math.hypot(m.position.x-before.x,m.position.z-before.z)<.13);
      if(m.traversal?.kind==="air"&&m.traversal.hop&&!hops.some(h=>h.id===m.traversal.id))hops.push({id:m.traversal.id,lead:m.traversal.hop.lead});
      if(m.traversal?.kind==="landing"&&m.traversal.hop)landed.add(m.supportId);
      if((m.position.x-last.x)*dir>.8)break;
    }
    assert.equal(hops.length,2);assert.notEqual(hops[0].lead,hops[1].lead);
    assert.equal(landed.size,2);assert.equal(m.supportId,"ground");
  }
});
