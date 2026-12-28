import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout } from "../src/game/layout.js";
import { bodyRadius, rockColliders, resolveMove } from "../src/game/collision.js";
import { createMotion, advanceMotion } from "../src/game/motor.js";
import { plantContacts } from "../src/environment/plant-contact.js";

const penetration=(point,collider)=>Math.min(...collider.edges.map(e=>e.offset+bodyRadius-point.x*e.nx-point.z*e.nz));
test("running toward authored rock silhouettes respects unreserved solid envelopes",()=>{
  let cases=0;
  for(let seed=0;seed<3;seed++){
    const rocks=generateLayout(seed).placements.boulder,colliders=rockColliders(rocks);
    for(const rock of rocks)for(let k=0;k<8;k++){
      const a=k*Math.PI/4,dx=Math.cos(a),dz=Math.sin(a);
      const m=createMotion(rock.x+dx*2.2,rock.z+dz*2.2,Math.atan2(dx,dz));
      if(colliders.some(c=>penetration(m.position,c)>0))continue;
      for(let i=0;i<140;i++){
        advanceMotion(m,1/60,{x:-dx,z:-dz},false,null,undefined,null,colliders);
        assert(colliders.every(c=>c.id===m.supportId||c.id===m.step?.lowStep?.obstacleId||c.id===m.step?.lowStep?.fromSupport||
          m.traversal&&(c.id===m.traversal.fromSupport||m.position.y>=c.maxY-.02)||penetration(m.position,c)<.003));
      }
      cases++;
    }
  }
  assert(cases>200);
});
test("swept obstacle contact permits tangential slide and unobstructed escape",()=>{
  const c=rockColliders([{x:0,z:0,shape:"slab",scale:[2,2,2],rotation:[0,0,0]}]);
  const start={x:-2,z:0},target={x:0,z:.4};
  const stop=resolveMove(c,start,target);
  assert(stop.x<-.8&&stop.z>.1);
  assert(penetration(stop,c[0])<.003);
  const escape={x:-3,z:0};assert.equal(resolveMove(c,stop,escape),escape);
});
test("nearby foliage bends away, distant foliage sleeps, and all return exactly to rest",()=>{
  const p={x:0,z:0,contactRadius:1},far={x:5,z:5,contactRadius:1},update=plantContacts([p,far]);
  for(let i=0;i<60;i++)update(1/60,[{x:-.2,z:0}]);
  assert(p.pushX>.7);assert.equal(far.pushX,0);
  for(let i=0;i<180;i++)update(1/60,[{x:-.2,z:0}]);
  assert.equal(update(1/60,[{x:-.2,z:0}]).size,0,"settled contact sleeps in place");
  assert(p.pushX>.7);
  for(let i=0;i<30;i++)update(1/60,[{x:.2,z:0}]);
  assert(p.pushX<-.7,"movement wakes a previously settled plant");
  for(let i=0;i<180;i++)update(1/60,[]);
  assert.equal(p.pushX,0);assert.equal(p.pushZ,0);
  assert.equal(update(1/60,[]).size,0);
});

test("a plant can recover more gently without slowing its initial contact",()=>{
  const a={x:0,z:0,contactRadius:.8,contactFrequency:16},b={...a,contactRecoveryFrequency:10};
  const update=plantContacts([a,b]);
  for(let i=0;i<45;i++)update(1/60,[{x:-.20,z:0}]);
  assert.equal(a.pushX,b.pushX);
  for(let i=0;i<12;i++)update(1/60,[]);
  assert(b.pushX>a.pushX+.10);
  for(let i=0;i<180;i++)update(1/60,[]);
  assert.equal(b.pushX,0);
});

test("height-only motion releases foliage below an airborne actor",()=>{
  const plant={x:0,z:0,displayY:0,height:.25,contactRadius:1},update=plantContacts([plant]);
  for(let i=0;i<60;i++)update(1/60,[{x:-.15,y:0,z:0}]);
  assert(plant.pushX>.7);
  for(let i=0;i<100;i++)update(1/60,[{x:-.15,y:.65,z:0}]);
  assert.equal(plant.pushX,0);
  for(let i=0;i<60;i++)update(1/60,[{x:-.15,y:0,z:0}]);
  assert(plant.pushX>.7);
});

test("small animal foliage contacts use the same bounded spring at gentler strength",()=>{
  const p={x:0,z:0,displayY:0,height:.5,contactRadius:1},update=plantContacts([p]);
  const animal={x:.2,z:0,y:0,strength:.35,radiusScale:.56};
  for(let i=0;i<40;i++)update(.016,[animal]);
  assert(p.strength>0&&p.strength<.35);
  const weak=Math.abs(p.pushX);
  for(let i=0;i<40;i++)update(.016,[animal,{x:.2,z:0,y:0}]);
  assert(Math.abs(p.pushX)>weak*2);
  for(let i=0;i<140;i++)update(.016,[]);
  assert(Math.abs(p.pushX)<.01);
});
