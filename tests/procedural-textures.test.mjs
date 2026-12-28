import {test} from "node:test";
import assert from "node:assert/strict";
import {createGeneratedTextureRegistry,generatedTextureHealthy,restoreGeneratedTextures} from "../src/environment/procedural-textures.js";
function observable(){
  const entries=new Set();return {add(fn){entries.add(fn);return fn;},addOnce(fn){const wrapped=(...args)=>{entries.delete(wrapped);fn(...args);};return this.add(wrapped);},remove(fn){entries.delete(fn);},emit(...args){for(const fn of [...entries])fn(...args);}};
}
function events(){
  const handlers=new Map();
  return {hidden:false,addEventListener(k,fn){handlers.set(k,fn);},removeEventListener(k,fn){if(handlers.get(k)===fn)handlers.delete(k);},emit(k,arg={}){handlers.get(k)?.(arg);}};
}
test("generated texture repair retains original upload and coalesces context restoration and resume",()=>{
  const doc=events(),win=events(),frames=[],schedule=fn=>frames.push(fn),engine={onContextLostObservable:observable(),onContextRestoredObservable:observable(),resetTextureCache(){this.resets=(this.resets??0)+1;}},scene={getEngine:()=>engine,onDisposeObservable:observable(),onAfterRenderObservable:observable()};
  const registry=createGeneratedTextureRegistry(scene,{document:doc,window:win,schedule});
  const original=new Uint8Array([255,220,190,255]),uploads=[],t={getInternalTexture:()=>({}),update:bytes=>uploads.push(bytes),onDisposeObservable:observable()};
  registry.track(t,original,1,1,4);
  doc.hidden=true;doc.emit("visibilitychange");engine.onContextLostObservable.emit();
  doc.hidden=false;doc.emit("visibilitychange");assert.equal(frames.length,0);
  engine.onContextRestoredObservable.emit();win.emit("pageshow",{persisted:true});assert.equal(frames.length,1);
  frames.shift()();assert.equal(uploads.length,1);assert.strictEqual(uploads[0],original);assert.equal(engine.resets,2);
  win.emit("blur");win.emit("focus");assert.equal(frames.length,1);frames.shift()();assert.equal(uploads.length,2);
  win.emit("focus");assert.equal(frames.length,0);
  t.onDisposeObservable.emit();assert.equal(registry.size(),0);
  scene.onDisposeObservable.emit();engine.onContextRestoredObservable.emit();assert.equal(frames.length,0);
});
test("startup probe detects zeroed GPU copies, works for both RGBA and RG",async()=>{
  const good={readPixels:async()=>new Uint8Array([255,200,30,255])},bad={readPixels:async()=>new Uint8Array([0,0,0,0])};
  for(const [data,channels] of [[new Uint8Array([255,200,30,255]),4],[new Uint8Array([255,200]),2]]){
    assert.equal(await generatedTextureHealthy(good,data,1,1,channels),true);
    assert.equal(await generatedTextureHealthy(bad,data,1,1,channels),false);
  }
  assert.equal(await generatedTextureHealthy({readPixels:async()=>{throw Error("lost");}},new Uint8Array([255,200,30,255]),1,1),false);
});
