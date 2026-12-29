import test from "node:test";
import assert from "node:assert/strict";
import {createHoldLifecycle,approachStalled,sameSlotItem} from "../src/workbench/interaction/lifecycle.js";

test("world holds have exactly one owner and cannot finish after being replaced or interrupted",()=>{
  const flow=createHoldLifecycle(),events=[];
  const reserve=kind=>flow.reserve(kind,{duration:750,start:()=>events.push("start "+kind),progress:v=>events.push(v),complete:()=>events.push("complete "+kind),cancel:()=>events.push("cancel "+kind),hint:()=>events.push("hint "+kind)});
  const first=reserve("craft");assert(first.update(0));assert(flow.is("craft"));
  const second=reserve("light");assert(!first.update(.7));first.complete();first.hint();
  assert(second.update(.1));flow.interrupt();assert(!flow.busy);second.complete();second.hint();
  const third=reserve("rope");assert(third.update(0));third.complete();third.complete();
  assert.deepEqual(events,["start craft",0,"cancel craft","start light",.1,"cancel light","start rope",0,"complete rope"]);
});
test("a short tap hints rather than commits; invalidated inputs cannot restart",()=>{
  const flow=createHoldLifecycle(),events=[];let available=true;
  const hold=flow.reserve("light",{duration:750,valid:()=>available,complete:()=>events.push("commit"),cancel:()=>events.push("cancel"),hint:()=>events.push("hint")});
  assert(hold.update(0));hold.cancel();hold.hint();hold.complete();
  assert.deepEqual(events,["cancel","hint"]);
  const later=flow.reserve("light",{duration:750,valid:()=>available});available=false;
  assert(!later.update(0));later.cancel();available=true;assert(!later.update(0));assert(!flow.busy);
});
test("approach watchdog only resets when meaningful progress occurs and slot identity is exact",()=>{
  const p={};assert(!approachStalled(p,3,.5,.04,1));
  assert(!approachStalled(p,2.98,.5,.04,1));
  assert(!approachStalled(p,2.9,.5,.04,1));
  assert(!approachStalled(p,2.9,.6,.04,1));assert(approachStalled(p,2.9,.6,.04,1));
  assert(sameSlotItem([{id:"a"}],0,"a"));assert(!sameSlotItem([{id:"b"}],0,"a"));assert(!sameSlotItem([],0,null));
});
