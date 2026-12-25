import test from "node:test";
import assert from "node:assert/strict";
import { createParticleQueue } from "../src/effects/particles.js";

function harness(capacity=5){
  const observers=new Set();
  const scene={onAfterRenderObservable:{
    add(fn){observers.add(fn);return fn;},
    remove(fn){observers.delete(fn);}
  }};
  const stats={starts:0,stops:0,resets:0},s={active:0,manualEmitCount:0,
    getCapacity(){return capacity;},getActiveCount(){return this.active;},
    start(){stats.starts++;},stop(){stats.stops++;},reset(){stats.resets++;this.active=0;}};
  const births=[];
  const q=createParticleQueue(scene,s,(row,out)=>out.position=row.x,(row,out)=>out.direction=row.vx);
  function render(ready=true){
    if(ready){
      for(let i=0;i<s.manualEmitCount;i++){
        const out={setAll(){throw Error("Lost accepted birth.");}};
        s.startPositionFunction(null,out);s.startDirectionFunction(null,out);births.push({position:out.position,direction:out.direction});
      }
      s.active+=s.manualEmitCount;s.manualEmitCount=0;
    }
    for(const fn of observers)fn();
  }
  return {s,q,stats,observers,births,render};
}
test("one particle queue preserves simultaneous event origins and drops overflow up front",()=>{
  const h=harness();
  assert.equal(h.q.emit({x:3,vx:1},3),3);
  assert.equal(h.q.emit({x:8,vx:-1},4),2);
  assert.equal(h.q.emit({x:19,vx:2},9),0);
  assert.equal(h.observers.size,1);
  h.render(false);assert.equal(h.s.manualEmitCount,5);assert.equal(h.stats.stops,0);
  h.render();
  assert.deepEqual(h.births,[
    ...Array(3).fill({position:3,direction:1}),...Array(2).fill({position:8,direction:-1})
  ]);
  assert.equal(h.q.emit({x:6,vx:1},1),0);assert.equal(h.s.active,5);
});
test("drained queues stop, detach, restart with the same system and clear idempotently",()=>{
  const h=harness();
  h.q.emit({x:1,vx:2},2);h.render();
  h.s.active=0;h.render();
  assert.deepEqual(h.stats,{starts:1,stops:1,resets:1});assert.equal(h.observers.size,0);
  // Arbitrarily many idle renders cause no callback or further reset.
  for(let i=0;i<100;i++)h.render();
  assert.deepEqual(h.stats,{starts:1,stops:1,resets:1});
  h.q.emit({x:23,vx:34},1);h.render();
  assert.deepEqual(h.births.at(-1),{position:23,direction:34});assert.equal(h.stats.starts,2);
  h.q.clear();h.q.clear();
  assert.equal(h.observers.size,0);assert.deepEqual(h.stats,{starts:2,stops:2,resets:2});assert.equal(h.s.manualEmitCount,0);
});
