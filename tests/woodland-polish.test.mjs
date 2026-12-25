import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout,generateCampLayout } from "../src/game/layout.js";
import { vegetationForLayout,bushContactAmount,terrainPace } from "../src/environment/vegetation-query.js";
import { pathCoverage,surfaceAt } from "../src/environment/terrain.js";
import { createMotion } from "../src/game/motor.js";
import { advancePlayerMotion } from "../src/game/world.js";
import { woodFamilies } from "../src/environment/wood-geometry.js";

test("compacted trails accelerate the gait; bush resistance forces a walking stride even when entering downhill",()=>{
  const layout=generateLayout(0),query=vegetationForLayout(layout);
  assert.equal(pathCoverage(0,0),0);
  assert(pathCoverage(.004,-5.275)>.9);
  const p={x:.004,z:-5.275,y:surfaceAt(.004,-5.275).y},info=query.motionAt(p);
  assert(info.path>.9&&info.brush===0);
  const b=layout.bushes[0],point={x:b.x,z:b.z,y:surfaceAt(b.x,b.z).y};
  assert(bushContactAmount(b,point)>.99);
  assert.equal(bushContactAmount(b,{...point,y:point.y+b.height+1}),0);
  const m=createMotion(b.x,b.z);m.pace=1;m.slopeMomentum=.30;
  advancePlayerMotion(m,1/60,{x:0,z:-1},{vegetation:query,obstacles:[]});
  assert(m.step.gait.flight===0&&m.step.gait.speed<1.15&&m.pace<=.44);
  assert.equal(m.slopeMomentum,0);
  const walk=path=>{
    let m=createMotion(),mode={vegetation:{motionAt:()=>({brush:0,path})},obstacles:[]};
    for(let i=0;i<90;i++)advancePlayerMotion(m,1/60,{x:0,z:-.44},mode);
    return Math.abs(m.position.z);
  };
  assert(walk(1)>walk(0)*1.08);
  assert(Math.abs(terrainPace({brush:1,path:0}).cap-.43)<1e-9);
});
test("loose stone and stick pigments inherit nearby sources and preserve item identity",()=>{
  const l=generateLayout(0),camp=generateCampLayout(0);
  assert.deepEqual(l.items.slice(0,camp.items.length),camp.items);
  const nearest=(p,rows)=>rows.reduce((a,b)=>Math.hypot(b.x-p.x,b.z-p.z)<Math.hypot(a.x-p.x,a.z-p.z)?b:a);
  const wood=[...l.deadwood,...l.trees],byAnchor=new Map([...l.woodHulls.map((h,i)=>[h.id,l.deadwood[i]]),...l.treeHulls.map((h,i)=>[h.id,l.trees[i]])]);
  for(const [i,p] of l.placements.stone.entries()){
    assert.equal(p.color,nearest(p,l.placements.boulder).color);
    assert.equal(l.items.find(x=>x.id===(p.id??"stone-"+i)).color,p.color);
  }
  for(const [i,p] of l.placements.stick.entries()){
    assert.equal(p.color,woodFamilies[(byAnchor.get(p.anchorId)??nearest(p,wood)).family].bark);
    assert.equal(l.items.find(x=>x.id===(p.id??"stick-"+i)).color,p.color);
  }
});
