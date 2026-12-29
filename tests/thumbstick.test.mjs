import test from "node:test";
import assert from "node:assert/strict";
import { thumbstickStrength,thumbstickTravel,bindThumbstick } from "../src/workbench/thumbstick.js";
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


function fixture(nativeTouch=true){
  class Target{
    listeners=new Map();
    addEventListener(type,listener){const list=this.listeners.get(type)??[];list.push(listener);this.listeners.set(type,list);}
    send(type,fields){const e={preventDefault(){this.prevented=true;},...fields};for(const f of this.listeners.get(type)??[])f(e);return e;}
  }
  const win=new Target(),stick=new Target(),knob={offsetWidth:42,style:{}};
  if(nativeTouch)win.ontouchstart=null;
  let captured=null,starts=0,stops=0,enabled=true;
  stick.getBoundingClientRect=()=>({left:0,top:0,width:148,height:148});
  stick.setPointerCapture=id=>captured=id;
  stick.hasPointerCapture=id=>captured===id;
  stick.releasePointerCapture=id=>{if(captured===id)captured=null;};
  const input=bindThumbstick(stick,knob,{enabled:()=>enabled,start:()=>starts++,stop:()=>stops++,eventWindow:win});
  const touch=(identifier,clientX=124,clientY=74)=>({identifier,clientX,clientY});
  const start=(t,touches=[t])=>{const e={touches,changedTouches:[t]};win.send("touchstart",e);return stick.send("touchstart",e);};
  const pointer=(pointerId,props={})=>({pointerId,pointerType:"mouse",button:0,buttons:1,clientX:124,clientY:74,...props});
  return {win,stick,knob,input,touch,start,pointer,starts:()=>starts,stops:()=>stops,captured:()=>captured,disable:()=>{enabled=false;input.reset();}};
}

test("native touch cancellation/release ignores secondary fingers and zeros the drive immediately",()=>{
  const f=fixture(),a=f.touch(10),b=f.touch(11,74,24);
  // Native touch is the one owner; redundant pointer down does not claim it.
  f.stick.send("pointerdown",f.pointer(99,{pointerType:"touch"}));assert.equal(f.input.active,false);
  assert.equal(f.start(a).prevented,true);assert.equal(f.input.x,1);
  f.start(b,[a,b]);assert.equal(f.starts(),1);assert.equal(f.input.x,1);
  f.win.send("touchcancel",{changedTouches:[b],touches:[a]});assert.equal(f.input.active,true);
  f.win.send("touchmove",{changedTouches:[f.touch(10,74,24)],touches:[f.touch(10,74,24)]});assert.equal(f.input.y,-1);
  f.win.send("touchend",{changedTouches:[a],touches:[b]});assert.equal(f.input.active,false);
  assert.equal(f.knob.style.transform,"translate(0px,0px)");assert.equal(f.stops(),1);
  f.win.send("touchend",{changedTouches:[b],touches:[]});assert.equal(f.stops(),1);
  f.start(b);assert.equal(f.input.active,true);
  f.win.send("touchcancel",{changedTouches:[b],touches:[]});assert.equal(f.input.active,false);assert.equal(f.stops(),2);
});

test("touch lists recover a missing release on the next input without stealing a held stick",()=>{
  const f=fixture(),a=f.touch(10),b=f.touch(11,74,24);
  f.start(a);f.start(b,[a,b]);assert.equal(f.input.x,1);
  // No end/cancel ever arrived for A; B is now the sole physical contact.
  f.win.send("touchmove",{touches:[b],changedTouches:[b]});assert.equal(f.input.active,false);
  assert.equal(f.stops(),1);
  f.start(a);f.start(b,[b]);assert.equal(f.input.y,-1);assert.equal(f.stops(),2);
  // The OS may reuse the identifier of a contact whose up was lost.
  f.start(f.touch(11,24,74));assert.equal(f.input.x,-1);assert.equal(f.stops(),3);
  f.input.reset();f.win.send("touchmove",{touches:[b],changedTouches:[b]});assert.equal(f.input.active,false);
  f.start(a);assert.equal(f.input.active,true);f.disable();f.start(b);assert.equal(f.input.active,false);
});

test("pointer fallback handles off-element release, capture loss, capture failure and stale mouse input",()=>{
  const f=fixture(false),a=f.pointer(1);
  f.stick.send("pointerdown",a);assert.equal(f.captured(),1);assert.equal(f.input.x,1);
  f.win.send("pointermove",f.pointer(2,{clientX:74,clientY:24}));assert.equal(f.input.x,1);
  f.win.send("pointerup",f.pointer(2));assert.equal(f.input.active,true);
  f.win.send("pointerup",a);assert.equal(f.input.active,false);assert.equal(f.captured(),null);
  f.stick.send("pointerdown",a);f.stick.releasePointerCapture(1);
  f.stick.send("lostpointercapture",a);assert.equal(f.input.active,false);
  f.stick.setPointerCapture=()=>{throw new Error("pointer ended");};
  f.stick.send("pointerdown",a);assert.equal(f.input.active,true);
  f.win.send("pointermove",f.pointer(1,{buttons:0}));assert.equal(f.input.active,false);
  f.stick.send("pointerdown",a);f.stick.send("pointerdown",f.pointer(1,{clientX:74,clientY:24}));
  assert.equal(f.input.y,-1);f.win.send("pointercancel",a);assert.equal(f.input.active,false);
  assert.equal(f.stops(),5);
});
