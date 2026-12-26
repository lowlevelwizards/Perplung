import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGrassFootsteps } from "../src/audio/footsteps.js";
import { createMotion,advanceMotion } from "../src/game/motor.js";

test("approved grass samples are short mono PCM WAVs",()=>{
  for(let i=1;i<=3;i++){
    const wav=readFileSync(new URL("../assets/audio/grass-step-03-"+i+".wav",import.meta.url));
    assert.equal(wav.toString("ascii",0,4),"RIFF");
    assert.equal(wav.toString("ascii",8,12),"WAVE");
    assert.equal(wav.readUInt16LE(20),1);
    assert.equal(wav.readUInt16LE(22),1);
    assert.equal(wav.readUInt32LE(24),48000);
    assert.equal(wav.readUInt16LE(34),16);
    assert.equal(wav.readUInt32LE(40)/2/48000,.19);
  }
});

test("walk, jog and run emit once when the swing foot actually plants",()=>{
  for(const pace of [.20,.44,.73,1]){
    const m=createMotion(),planted=new Set(),heard=new Set(),feet=[];
    let pose;
    const view={
      step(t,dt,mYaw,m,targets){
        pose=targets[m.step.swing];
        if(pose.grounded&&!m.step.lowStep&&!m.step.turnOnly&&!m.step.settling&&m.step.average>.08)planted.add(m.step);
      },
      stepContact(point,speed,supportId){
        assert.equal(pose.grounded,true);
        assert.equal(point,pose.point);
        assert.equal(supportId,pose.supportId);
        assert.equal(speed,m.step.average);
        assert.ok(!heard.has(m.step));
        heard.add(m.step);feet.push(m.step.swing);
      }
    };
    for(let i=0;i<240;i++)advanceMotion(m,1/60,{x:0,z:-pace},false,null,undefined,view);
    assert.deepEqual(heard,planted);
    assert.ok(heard.size>8);
    assert.ok(feet.every((side,i)=>!i||side!==feet[i-1]));
  }
});

test("audio preloads once, unlocks on gesture, filters surfaces and varies playback",async()=>{
  const target=new EventTarget(),requests=[],played=[],gains=[],decoded=[];
  let context;
  class AudioContext {
    constructor(){context=this;this.state="suspended";this.destination={};}
    resume(){this.state="running";return Promise.resolve();}
    async decodeAudioData(data){const buffer={data};decoded.push(buffer);return buffer;}
    createBufferSource(){return {playbackRate:{},connect(){},disconnect(){this.disconnected=true;},start(){played.push(this);}};}
    createGain(){const gain={gain:{},connect(){},disconnect(){this.disconnected=true;}};gains.push(gain);return gain;}
  }
  const footsteps=createGrassFootsteps(x=>({kind:x===1?"dirt":x===2?"water":"grass"}),{
    target,AudioContext,random:()=>.25,
    fetchAsset:async url=>{requests.push(url);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(8)};}
  });
  assert.equal(requests.length,3);assert.equal(context,undefined);
  footsteps.play({x:0,z:0},1,"ground");assert.equal(played.length,0);
  target.dispatchEvent(new Event("pointerdown"));
  await new Promise(resolve=>setImmediate(resolve));
  target.dispatchEvent(new Event("pointerup"));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(decoded.length,3);assert.equal(requests.length,3);
  for(const x of [1,2])footsteps.play({x,z:0},1,"ground");
  footsteps.play({x:0,z:0},1,"stone");footsteps.play({x:0,z:0},0,"ground");
  assert.equal(played.length,0);
  for(const speed of [.3,1.2,2.6])footsteps.play({x:0,z:0},speed,"ground");
  assert.equal(played.length,3);
  assert.ok(played.every((s,i)=>decoded.includes(s.buffer)&&(!i||s.buffer!==played[i-1].buffer)));
  assert.ok(played.every(s=>s.playbackRate.value>=.95&&s.playbackRate.value<=1.05));
  assert.ok(gains[0].gain.value<gains[1].gain.value&&gains[1].gain.value<gains[2].gain.value);
  played[0].onended();
  assert.equal(played[0].disconnected,true);assert.equal(gains[0].disconnected,true);
  context.state="suspended";footsteps.play({x:0,z:0},1,"ground");assert.equal(played.length,3);
  target.dispatchEvent(new Event("keydown"));await new Promise(resolve=>setImmediate(resolve));
  footsteps.play({x:0,z:0},1,"ground");assert.equal(played.length,4);assert.equal(decoded.length,3);
});
