import test from "node:test";
import assert from "node:assert/strict";
import { generateLayout,surfaceAt } from "../src/game/layout.js";
import { woodFamilies,woodForms,treeAges,placedWood } from "../src/environment/wood-geometry.js";
import { clearOfTrails } from "../src/environment/terrain.js";
import { bodyRadius,hullContains,supportOn,resolveMove } from "../src/game/collision.js";
import { createMotion,advanceMotion } from "../src/game/motor.js";

test("seeded tree groves share wood profiles, real roots, foliage anchors and clear routes",()=>{
  const forms=new Set(),families=new Set(),ages=new Set();let forks=0,hollows=0;
  for(let seed=0;seed<20;seed++){
    const l=generateLayout(seed);
    assert(l.trees.length>=24);
    assert(l.trees.some(t=>Math.hypot(t.x,t.z)<10));
    assert(l.trees.some(t=>Math.hypot(t.x,t.z)>15));
    for(const [i,t] of l.trees.entries()){
      const h=l.treeHulls[i],surface=surfaceAt(t.x,t.z).y,g=placedWood(t,surface);
      forms.add(t.form);families.add(t.family);ages.add(t.age);forks+=+g.forked;hollows+=+g.hollow;
      assert.equal(woodForms[t.form].kind,"tree");assert(woodFamilies[t.family]);
      assert(g.points.every(p=>Number.isFinite(p.x+p.y+p.z)));
      assert(g.indices.every(i=>i>=0&&i<g.points.length));
      assert(treeAges[t.age]);
      assert(g.crowns.length>=2&&g.crowns.length<=9);
      assert(g.crowns.every(c=>c.y-c.height*.65>surfaceAt(c.x,c.z).y+.25));
      assert(h.traversable===false&&h.radius<t.height*(t.species!=="oak"?.63:.44));
      assert(g.uvs.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
      if(g.hollow)assert(g.surfaces.includes("inner"));
      assert(clearOfTrails(t.x,t.z,h.radius));
      assert([...l.rockHulls,...l.woodHulls,...l.treeHulls.filter(o=>o!==h)].every(o=>Math.hypot(o.x-t.x,o.z-t.z)>=o.radius+h.radius-1e-6));
      assert(g.collisionPoints.every(p=>h.edges.every(e=>p.x*e.nx+p.z*e.nz<=e.offset+1e-7)));
      assert(g.crowns.some(c=>c.width>h.radius*.5));
      assert.equal(supportOn([h],h.id,t.x,t.z,true),null);
      assert(l.items.filter(p=>p.supportId==="ground").every(p=>!hullContains(h,p.x,p.z)));
    }
  }
  assert.equal(forms.size,5);assert.deepEqual(families,new Set(["oak","hazel","elder"]));assert.equal(ages.size,5);assert(forks>20&&hollows>15);
});
test("automatic traversal cannot climb a standing trunk, but doesn't block nearby open space",()=>{
  const l=generateLayout(0),h=l.treeHulls[0],actor=createMotion(h.x,h.maxZ+.75,0);
  const end={x:h.x,y:actor.position.y,z:h.z};
  assert.notEqual(resolveMove([h],actor.position,end,bodyRadius,false),end);
  for(let tick=0;tick<160;tick++){
    advanceMotion(actor,1/60,{x:0,z:-1},false,null,undefined,null,[h],0,true,true,true);
    assert(!actor.traversal);assert(!actor.step?.lowStep);assert.equal(actor.supportId,"ground");
    assert(!hullContains(h,actor.position.x,actor.position.z,bodyRadius-.004));
  }
  const x=h.maxX+bodyRadius+.15,p={x,z:h.maxZ+1},q={x,z:h.minZ-1};
  assert.equal(resolveMove([h],p,q),q);
});
