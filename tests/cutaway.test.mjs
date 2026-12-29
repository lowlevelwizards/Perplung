import test from "node:test";
import assert from "node:assert/strict";
import {cutawayFrame,cutawayCoverage,occlusionRanges,playerObstructed} from "../src/environment/cutaway.js";
test("cutaway opens a broad foreground area, tapering near and behind the actor",()=>{
  const f=cutawayFrame({x:0,y:.82,z:-5},{x:0,y:0,z:0});
  assert.equal(cutawayCoverage(f,0,.82,-2),1);
  assert.equal(cutawayCoverage(f,1.2,.82,-2),1);
  assert.equal(cutawayCoverage(f,2,.82,-2),0);
  assert.equal(cutawayCoverage(f,0,.82,1),0);
  assert.equal(cutawayCoverage(f,0,.82,-6),0);
  assert.equal(cutawayCoverage(null,0,.82,-2),0);
  const values=[1.2,1.4,1.5,1.6,1.8].map(x=>cutawayCoverage(f,x,.82,-2));
  assert(values.some(x=>x>0&&x<1));assert(values.every((v,i)=>!i||v<=values[i-1]));
  assert.equal(cutawayCoverage(cutawayFrame(f.eye,{x:0,y:0,z:0},.3),0,.82,-2),.3);
});
function panel(x,z,alpha=null){
  return occlusionRanges([x-.28,.1,z,x+.28,.1,z,x+.28,1.7,z,x-.28,1.7,z],[0,1,2,0,2,3],[[0,6]],[0,0,1,0,1,1,0,1],alpha);
}
test("actual head/torso obstruction activates; side clutter, rear objects, and transparent leaf corners do not",()=>{
  const eye={x:0,y:1,z:-5},feet={x:0,y:0,z:0};
  assert(playerObstructed(panel(0,-2),eye,feet));
  assert(!playerObstructed(panel(.7,-2),eye,feet));
  assert(!playerObstructed(panel(0,1),eye,feet));
  assert(!playerObstructed(panel(0,-2,{size:1,pixels:new Uint8Array([1,1,1,0])}),eye,feet));
  assert(playerObstructed(panel(0,-2,{size:1,pixels:new Uint8Array([1,1,1,255])}),eye,feet));
});

test("wide foliage atlas uses its actual width and height for occlusion",()=>{
  const eye={x:0,y:1,z:-5},feet={x:0,y:0,z:0},width=4,height=2,pixels=new Uint8Array(width*height*4);
  pixels[(1*width+2)*4+3]=255;
  const group=panel(0,-2,{width,height,pixels});
  group[0].uvs=[.625,.75,.625,.75,.625,.75,.625,.75];
  assert(playerObstructed(group,eye,feet));
  group[0].uvs=[.625,.25,.625,.25,.625,.25,.625,.25];
  assert(!playerObstructed(group,eye,feet));
});

test("one broadphase probe serves both head and torso rays",()=>{
  let queries=0;
  const eye={x:0,y:1,z:-5},feet={x:0,y:0,z:0},groups=panel(.7,-2);
  assert(!playerObstructed(null,eye,feet,{query(){queries++;return groups;}}));
  assert.equal(queries,1);
});
test("a hidden staged LOD cannot trigger a cutaway before it is visible",()=>{
  const eye={x:0,y:1,z:-5},feet={x:0,y:0,z:0},groups=panel(0,-2);
  let enabled=false;groups[0].mesh={isEnabled:()=>enabled};
  assert(!playerObstructed(groups,eye,feet));enabled=true;assert(playerObstructed(groups,eye,feet));
});
