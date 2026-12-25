import test from "node:test";
import assert from "node:assert/strict";
import { waterContact } from "../src/effects/surface.js";
import { leafShedRate,driftSurfaceLeaf } from "../src/effects/leaves.js";
import { waterAt,waterProfile } from "../src/environment/terrain.js";

test("wading splashes follow traveled distance, jump crossings and impact speed",()=>{
  const w={y:.1},a={x:0,y:0,z:0},dt=.05;
  let prev=waterContact(null,a,w,dt),impacts=[];
  for(let i=0;i<30;i++){
    prev=waterContact(prev,a,w,dt,prev);assert.equal(prev.impact,0);
  }
  for(let i=0;i<40;i++){
    a.x+=.045;prev=waterContact(prev,a,w,dt,prev);if(prev.impact)impacts.push(prev.impact);
  }
  assert(impacts.length>=8&&impacts.length<=10);
  assert(impacts.every(s=>s>=.3&&s<.95));
  a.y=.25;
  prev=waterContact(prev,a,w,dt,prev);
  assert.equal(prev.impact,.6);
  a.y=.5;prev=waterContact(prev,a,w,dt,prev);assert.equal(prev.impact,0);
  a.y=.03;prev=waterContact(prev,a,w,dt,prev);assert(prev.impact>1.5&&prev.impact<=2.2);
  a.x+=20;a.y=0;prev=waterContact(prev,a,w,dt,prev);assert.equal(prev.impact,0);
  for(let i=0;i<15;i++){a.x+=.1;prev=waterContact(prev,a,null,dt,prev);assert(!prev.impact);}
});

test("leaf shedding grows with existing gusts; waterborne leaves follow the creek and expire at banks",()=>{
  const calm=leafShedRate(.2),medium=leafShedRate(.55),gust=leafShedRate(1);
  assert.equal(calm,1);assert(medium>calm&&gust>medium&&gust<2.5);
  const z=11,p={x:waterProfile(z).x,z,phase:1,age:0,life:4,angle:0};
  for(let t=0;t<120;t++){p.age+=1/60;assert(driftSurfaceLeaf(p,1/60));}
  assert(p.z>z+.2&&Math.abs(p.y-waterAt(p.x,p.z).y)<.03);
  const edge={x:0,z:.98,age:1,life:4,angle:0,phase:0};
  assert(driftSurfaceLeaf(edge,.2,(x,z)=>z<=1?{y:0,dx:0,dz:1,speed:.5}:null));
  assert.equal(edge.z,.98);assert(edge.life<=1.38);
});
