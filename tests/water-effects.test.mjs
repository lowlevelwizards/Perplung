import test from "node:test";
import assert from "node:assert/strict";
import { waterContact,actorSplashStrength,itemSplashStrength,splashProfile } from "../src/effects/surface.js";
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
  a.y=.03;prev=waterContact(prev,a,w,dt,prev);assert(prev.impact>3.5&&prev.impact<=4.8);
  a.x+=20;a.y=0;prev=waterContact(prev,a,w,dt,prev);assert.equal(prev.impact,0);
  for(let i=0;i<15;i++){a.x+=.1;prev=waterContact(prev,a,null,dt,prev);assert(!prev.impact);}
});

test("high falls and larger dropped objects grow splash count, scale and flight without unbounded bursts",()=>{
  const cases=[.3,.7,actorSplashStrength(3,.35),actorSplashStrength(7,1.6)];
  for(let i=1;i<cases.length;i++){
    const a=splashProfile(cases[i-1]),b=splashProfile(cases[i]);
    for(const key of ["count","radius","lift","spread","size","life"])assert(b[key]>a[key],key);
  }
  assert(splashProfile(100).count<=30&&splashProfile(100).size<=1.85);
  const pot={kind:"pot",scale:[.73,.73,.73]},stone={kind:"stone",scale:[.38,.38,.38]},largeStone={kind:"stone",scale:[.55,.46,.46]},berry={kind:"berry",scale:[.27,.27,.27]};
  const drop=(item,style="place",height=.15)=>itemSplashStrength(item,style,height,0);
  assert(drop(pot)>drop(largeStone)&&drop(largeStone)>drop(stone)&&drop(stone)>drop(berry));
  assert(drop(stone,"underhand")>drop(stone)&&drop(stone,"overhand",1.8)>drop(stone,"overhand"));
  assert(drop(berry,"place",1.8)>drop(berry));
  // A measured descent starts above the creek, and carries real height
  // into the entry rather than depending on the last tiny render delta.
  const w={y:0},dt=.05,p={x:0,y:1.7,z:0};
  let prev=waterContact(null,p,w,dt);
  for(let i=0;i<8;i++){p.y-=.21;prev=waterContact(prev,p,w,dt,prev);}
  assert.equal(prev.kind,"entry");assert(prev.impact>2.4&&prev.impact<=4.8);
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
