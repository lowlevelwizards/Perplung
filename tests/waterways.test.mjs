import test from "node:test";
import assert from "node:assert/strict";
import {terrainTileDescriptors,waterTileData,terrainHeight,waterAt,waterProfile,clearOfWater,trailSegments,surfaceAt} from "../src/environment/terrain.js";
import {generateLayout} from "../src/game/layout.js";
import {vegetationForLayout,terrainPace} from "../src/environment/vegetation-query.js";
import {advancePlayerMotion} from "../src/game/world.js";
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
    const m=waterTileData(tile);if(!m)continue;tiles++;triangles+=m.indices.length/3;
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
