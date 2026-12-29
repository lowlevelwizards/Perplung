import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash} from "node:crypto";
import {generateLayout} from "../src/game/layout.js";
import {generateBirds,capsuleTouches} from "../src/game/wildlife/bird.js";
import {woodGeometry,woodPlacementGeometry,woodForms} from "../src/environment/wood-geometry.js";
import {around,createSpatialIndex,indexHulls,someNearbyHull} from "../src/game/spatial.js";
const hash=o=>createHash("sha256").update(JSON.stringify(o)).digest("hex");
const expected=[
  [0,"c44258a92a5e655b15c2172ca7290c27b1ba07fa9a7dae6362020ec8f3091bf1","8dd2b70c661929dbca453b24d37dbec787baaff76b6d525f90ac3cd4465a6fdd"],
  [42,"2338dba31a0f064242e53d419977e0b99b5a127bffa4159124227ca8d9e07987","184a42b34748946d624b9da254a12f5a06c703e19b5db50f67fe49d29e821013"],
  [123,"cbb9cbada153656b33c5ca69cf26e8f45071b779746496d0a0eaca4f09e2835c","efb784d8435f8f3df5af6a59becc2355c20b8debed9666096ef0454329067c36"]
];
test("optimized generation reproduces exact pre-A1 layout and bird graph hashes",()=>{
  for(const [seed,layoutHash,birdHash] of expected){const layout=generateLayout(seed,40);assert.equal(hash(layout),layoutHash);assert.equal(hash(generateBirds(layout)),birdHash);}
});
test("placement-only wood geometry has identical physical surfaces and no UV/seam allocation",()=>{
  for(const [form,shape] of Object.entries(woodForms)){
    for(const species of (shape.kind==="tree"?["oak","hazel","elder"]:["oak"])){
      const spec={form,family:species,species,age:"elder",seed:123,diameter:.9,height:4,length:3,yaw:.65,roll:0,x:1,z:2};
      const a=woodGeometry(spec),b=woodPlacementGeometry(spec);
      for(const k of ["positions","indices","surfaces","collisionPositions","crowns","trunkVertices","trunkIndices","birdPerches","birdLimbs"])assert.deepEqual(b[k],a[k],form+" "+species+" "+k);
      assert.equal(b.uvs.length,0);assert.equal(b.seams.length,0);assert(a.uvs.length>0);
    }
  }
});
test("boolean spatial query matches ranked query for pure predicates and retains exact boundaries",()=>{
  const idx=createSpatialIndex(3),rows=Array.from({length:60},(_,i)=>({id:i,...around(i%10-5,Math.floor(i/10)-3,.3+(i%4)*.4)}));
  for(const r of rows)idx.set(r,r,r);indexHulls(rows);
  for(let x=-6;x<=6;x++)for(let z=-4;z<=5;z++)for(const radius of [0,.2,2,10]){
    const b=around(x,z,radius),test=r=>r.id%3===0,expected=idx.query(b).some(test);
    assert.equal(idx.some(b,test),expected);assert.equal(someNearbyHull(rows,b,test),expected);
  }
});
test("branch AABB is conservative including strict boundary",()=>{
  const a={x:0,y:0,z:0},b={x:2,y:1,z:0},l={a,b,radius:.2,minX:0,maxX:2,minY:0,maxY:1,minZ:0,maxZ:0};
  assert(capsuleTouches({x:1,y:.5,z:.29},l,.1));assert(!capsuleTouches({x:1,y:.5,z:.31},l,.1));assert(!capsuleTouches({x:8,y:5,z:0},l,.1));
});
