import test from "node:test";
import assert from "node:assert/strict";
import {cutawayFrame,cutawayCoverage} from "../src/environment/cutaway.js";
test("cutaway opens foreground only, tapering before the player and outside the corridor",()=>{
  const f=cutawayFrame({x:0,y:.62,z:-5},{x:0,y:0,z:0});
  assert.equal(cutawayCoverage(f,0,.62,-2),1);
  assert.equal(cutawayCoverage(f,2,.62,-2),0);
  assert.equal(cutawayCoverage(f,0,.62,1),0);
  assert.equal(cutawayCoverage(f,0,.62,-6),0);
  assert.equal(cutawayCoverage(null,0,.62,-2),0);
  const values=[.4,.6,.75,.9,1].map(x=>cutawayCoverage(f,x,.62,-2));
  assert(values.some(x=>x>0&&x<1));assert(values.every((v,i)=>!i||v<=values[i-1]));
});
