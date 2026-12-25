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
  for(let i=0;i<93*60;i++){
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


test("flame size follows remaining fuel linearly and coals glow for twenty seconds",()=>{
  const state=fire.createCampfireState();
  for(let i=0;i<5;i++)fire.addFuel(state,"s"+i);
  assert(fire.light(state));
  const duration=5*24,initial=fire.strength(state);
  assert(Math.abs(initial-5/3)<1e-9);
  let previous=initial;
  for(let tick=1;tick<=duration*60;tick++){
    fire.advance(state,1/60);
    const heat=fire.strength(state);
    assert(Math.abs(heat-(initial-tick/(60*72)))<2e-6);
    assert(heat<=previous+1e-9);previous=heat;
  }
  assert.equal(state.lit,false);assert.equal(state.fuel.length,0);
  assert.equal(fire.strength(state),0);assert.equal(state.ember,1);
  const warm=fire.coalStrength(state);assert(warm>.5);
  for(let i=0;i<10*60;i++)fire.advance(state,1/60);
  assert(Math.abs(state.ember-.5)<1e-6);
  assert(fire.coalStrength(state)>warm*.85&&fire.coalStrength(state)<warm);
  for(let i=0;i<10*60;i++)fire.advance(state,1/60);
  assert.equal(state.ember,0);assert.equal(fire.coalStrength(state),0);
});

test("coals heat gradually over the first ten seconds and preserve the cooling clock",()=>{
  const state=fire.createCampfireState();
  for(let i=0;i<3;i++)fire.addFuel(state,"s"+i);
  fire.light(state);
  assert(fire.coalStrength(state)<.10);
  for(let i=0;i<120;i++)fire.advance(state,1/60);
  const early=fire.coalStrength(state);assert(early>.10&&early<.30);
  for(let i=0;i<480;i++)fire.advance(state,1/60);
  assert(fire.coalStrength(state)>.85);
  assert(fire.toggle(state));assert.equal(state.ember,1);
  assert(fire.coalStrength(state)>.5);
});


test("coals retain their warmth until the end and reignite with one stick",()=>{
  const c=fire.createCampfireState();for(let i=0;i<3;i++)fire.addFuel(c,"s"+i);fire.light(c);
  for(let i=0;i<72*60;i++)fire.advance(c,1/60);
  assert(!c.lit&&c.ember===1&&c.fuel.length===0);
  const hot=fire.coalStrength(c);
  for(let i=0;i<15*60;i++)fire.advance(c,1/60);
  assert(fire.coalStrength(c)>hot*.75);
  assert(fire.addFuel(c,"new"));assert(c.lit&&c.fuel.length===1);
  assert(fire.coalStrength(c)>hot*.7);
  const cold=fire.createCampfireState();fire.addFuel(cold,"new");assert(!cold.lit);
});
test("a roasting mushroom finishes over coals without accepting new raw mushrooms",()=>{
  const c=fire.createCampfireState();for(let i=0;i<3;i++)fire.addFuel(c,"s"+i);fire.light(c);
  const r=fire.beginRoast(c,"m1",0);assert(r);
  assert(fire.toggle(c));assert(!c.lit&&c.ember>0);
  assert(!fire.dropAvailability(c,{kind:"mushroom"}).ok);assert.equal(fire.beginRoast(c,"m2",3),null);
  fire.advanceCooking(c,179);assert.equal(r.ejectTick,0);
  fire.advanceCooking(c,180);assert(r.cooked&&r.ejectTick===180);
  assert.equal(fire.advanceCooking(c,180+fire.recipe.popTicks)[0].id,"m1");
});
