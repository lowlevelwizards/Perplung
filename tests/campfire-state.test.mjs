import test from "node:test";
import assert from "node:assert/strict";
import * as fire from "../src/game/campfire-state.js";

test("fuel and pot operations preserve identity and reject conflicting transfers",()=>{
  const state=fire.createCampfireState();
  assert.equal(fire.light(state),false);
  assert(fire.addFuel(state,"stick-0"));
  assert.equal(fire.addFuel(state,"stick-0"),false);
  assert.equal(fire.takeFuel(state),"stick-0");
  for(let i=0;i<5;i++)assert(fire.addFuel(state,"stick-"+i));
  assert.equal(fire.addFuel(state,"stick-5"),false);
  assert(fire.placePot(state,"pot-0",1.2));
  assert.equal(fire.placePot(state,"pot-1",2),false);
  assert.equal(fire.takePot(state),"pot-0");
  assert.equal(fire.takePot(state),null);
  assert(fire.light(state));
  assert.equal(fire.takeFuel(state),null);
});

test("serialized state advances identically through all fuel and embers",()=>{
  const state=fire.createCampfireState();
  for(let i=0;i<3;i++)assert(fire.addFuel(state,"stick-"+i));
  assert(fire.placePot(state,"pot-0",1.2));
  assert(fire.light(state));
  const replica=JSON.parse(JSON.stringify(state)),consumed=[];
  for(let i=0;i<82*60;i++){
    const id=fire.advance(state,1/60);
    assert.equal(id,fire.advance(replica,1/60));
    if(id!==null)consumed.push(id);
  }
  assert.deepEqual(consumed,["stick-0","stick-1","stick-2"]);
  assert.deepEqual(state,replica);
  assert.equal(state.lit,false);
  assert.equal(state.ember,0);
  assert.equal(state.potId,"pot-0");
});

test("firepit hints share the actual drop availability rules",()=>{
  const state=fire.createCampfireState(),raw={kind:"mushroom"},stick={kind:"stick"},pot={kind:"pot"};
  assert(!fire.dropAvailability(state,raw).ok);
  assert.equal(fire.interactionFor(state,null,[],true),null);
  assert.equal(fire.interactionFor(state,raw,[],true),null);
  assert(!fire.dropAvailability(state,{kind:"stone"}).ok);
  assert(fire.dropAvailability(state,stick).ok);
  for(let i=0;i<3;i++)fire.addFuel(state,"s"+i);
  assert.equal(fire.interactionFor(state,null,[],true).mode,"light");
  assert(fire.light(state));assert(fire.dropAvailability(state,raw).ok);
  assert.equal(fire.interactionFor(state,raw,[],true).mode,"food");
  assert(!fire.dropAvailability(state,{...raw,cooked:true}).ok);
  assert(!fire.dropAvailability(state,stick,[{destination:"fuel"},{destination:"fuel"}]).ok);
  fire.placePot(state,"pot",0);assert(!fire.dropAvailability(state,pot).ok);
  assert.equal(fire.dropAvailability(state,raw).destination,"soup");
  state.ingredients=2;assert(!fire.dropAvailability(state,raw,[{destination:"soup"}]).ok);
});
