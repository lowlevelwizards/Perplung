import test from "node:test";
import assert from "node:assert/strict";
import { terrainHeight } from "../src/environment/terrain.js";
import { generateLayout,surfaceAt } from "../src/game/layout.js";
import { placedWood,woodForms } from "../src/environment/wood-geometry.js";
import { ecologyAnchors } from "../src/environment/ecology.js";
import { bodyRadius,solidHull,supportOn } from "../src/game/collision.js";
import { createMotion,advanceMotion } from "../src/game/motor.js";

test("wood forms share one deterministic grounded loft and reserve ecology footprints",()=>{
  const seen=new Set();let checked=0;
  for(let seed=0;seed<30;seed++){
    const layout=generateLayout(seed),anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls);
    assert(layout.deadwood.length>=6);
    for(let i=0;i<layout.deadwood.length;i++){
      const w=layout.deadwood[i],h=layout.woodHulls[i],surface=surfaceAt(w.x,w.z).y,geo=placedWood(w,surface);
      seen.add(w.form);
      assert(geo.indices.every(i=>i>=0&&i<geo.points.length));
      assert(geo.points.every(p=>Number.isFinite(p.x+p.y+p.z)));
      assert.equal(geo.surfaces.length,geo.points.length);
      assert.equal(geo.uvs.length,geo.points.length*2);
      assert(geo.points.every(p=>h.edges.every(e=>p.x*e.nx+p.z*e.nz<=e.offset+1e-7)));
      const base=terrainHeight(w.x,w.z),bottom=Math.min(...geo.points.map(p=>p.y-(surface+terrainHeight(p.x,p.z)-base)));
      assert(bottom<0&&bottom>-w.diameter*(w.bridge?.50:.08));
      assert(geo.surfaces.includes("cut")||geo.surfaces.includes("rim"));
      assert.equal(geo.surfaces.includes("inner"),!!woodForms[w.form].hollow);
      assert([...layout.rockHulls,...layout.woodHulls.filter((_,j)=>j!==i),...anchors.bush].every(other=>
        Math.hypot(w.x-other.x,w.z-other.z)>=h.radius+other.radius-1e-6));
      checked++;
    }
  }
  assert.equal(seen.size,Object.values(woodForms).filter(f=>f.kind!=="tree").length);assert(checked>=180);
});
test("logs and stumps use the same solid motor collision as boulders",()=>{
  const l=generateLayout(0);
  for(const h of l.woodHulls){
    const m=createMotion(h.x,h.maxZ+1,0);
    // Test the same projected hull in isolation, with an actual fixed-step stride.
    for(let frame=0;frame<140;frame++){
      advanceMotion(m,1/60,{x:0,z:-1},false,null,undefined,null,[h]);
      if(m.supportId!==h.id&&m.step?.lowStep?.obstacleId!==h.id&&m.traversal?.fromSupport!==h.id)assert(h.edges.some(e=>m.position.x*e.nx+m.position.z*e.nz>=e.offset+bodyRadius-.003));
    }
  }
});

test("stumps and logs vary independently and favor matching tree families nearby",()=>{
  let logs=0,matched=0;const diameters=[],heights=[],lengths=[];
  for(let seed=0;seed<40;seed++){
    const l=generateLayout(seed),stumps=l.deadwood.filter(w=>woodForms[w.form].kind==="stump");
    for(const w of l.deadwood){
      diameters.push(w.diameter);
      if(woodForms[w.form].kind==="stump"){heights.push(w.height);continue;}
      logs++;lengths.push(w.length);
      if(stumps.some(s=>s.family===w.family&&Math.hypot(s.x-w.x,s.z-w.z)<4.5))matched++;
    }
  }
  assert(matched/logs>.80);
  for(const values of [diameters,heights,lengths])assert(Math.max(...values)/Math.min(...values)>2);
});

test("rolled side stubs do not change the actual walking crown",()=>{
  let traversed=0;const witnessed=new Set();
  for(const form of ["fallen","hollow"])for(const roll of [-.20,.20])for(let seed=2;seed<=24;seed++){
    const spec={form,seed,x:0,z:0,yaw:0,roll,diameter:1.05,height:1.05,length:3.4};
    const geo=placedWood(spec,.2);
    // A six-sided stub is three seven-vertex rings and a seven-vertex cap.
    const trunk=geo.points.slice(0,-28*(form==="hollow"?2:1));
    const surface={id:"regular-log",indices:geo.indices};
    const h=solidHull(geo.points,0,0,surface), bare=solidHull(trunk,0,0,{...surface,indices:geo.indices.slice(0,-90*(form==="hollow"?2:1))});
    h.kind="log";h.yaw=spec.yaw;
    const path=Array.from({length:27},(_,i)=>.8-i*.05);
    const x=Array.from({length:41},(_,i)=>(i-20)*.01).find(x=>path.every(z=>supportOn([bare],bare.id,x,z,true)));
    if(x===undefined)continue;
    for(const z of path)assert.deepEqual(supportOn([h],h.id,x,z,true),supportOn([bare],bare.id,x,z,true));
    const m=createMotion(x,.8,0),support=supportOn([h],h.id,x,.8);
    assert(support);m.position.y=support.y;m.supportId=h.id;
    for(const f of Object.values(m.feet)){f.point.y=support.y;f.supportId=h.id;}
    for(let i=0;i<120;i++){
      advanceMotion(m,1/60,{x:0,z:-1},false,null,undefined,null,[h]);
      assert.equal(m.supportId,h.id,JSON.stringify({form,roll,i,p:m.position}));assert(!m.traversal);
      if(m.position.z<-.50)break;
    }
    assert(m.position.z<-.50,"walked past the side nub");
    traversed++;witnessed.add(form+roll);
  }
  assert(traversed>=4);assert.equal(witnessed.size,4);
});
