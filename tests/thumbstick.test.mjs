import test from "node:test";
import assert from "node:assert/strict";
import { thumbstickStrength,thumbstickTravel } from "../src/workbench/thumbstick.js";
import { gaitAt } from "../src/game/motor.js";

test("touch response gives thumb travel to all four paces and reserves running for outer edge",()=>{
  const travel=thumbstickTravel(148,42);
  assert.equal(travel,50);
  assert.equal(thumbstickStrength(3/travel),0);
  for(const [px,name] of [[13,"Relaxed walk"],[29,"Steady walk"],[41,"Jog"],[49,"Run"]]){
    assert.equal(gaitAt(thumbstickStrength(px/travel)).name,name);
  }
  assert.equal(thumbstickStrength(50/travel),1);
  assert.equal(thumbstickStrength(100/travel),1);
  assert.equal(gaitAt(thumbstickStrength(1)).speed,2.6);
  let last=0;
  for(let i=0;i<=1000;i++){
    const n=thumbstickStrength(i/1000);
    assert(n>=last&&n-last<.003);last=n;
  }
});
