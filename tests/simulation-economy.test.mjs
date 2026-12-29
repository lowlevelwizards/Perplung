import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {generateLayout} from "../src/game/layout.js";
import {createWorld,joinPlayer,layoutForWorld} from "../src/game/world.js";
import {advanceWildlife,wildlifeCheckpoint} from "../src/game/wildlife/index.js";
import {surfaceAt} from "../src/environment/terrain.js";
import {createItemJournal,itemIndex,itemsChanged,applyItemRevision,changedItemIdsSince} from "../src/game/item-index.js";
import {mirrorState} from "../src/network/online-client.js";

// Captured from A2 using the same nine-hundred-decision visitor timeline,
// across one-, four- and eight-player cohorts, including a dusk handoff.
const prior=[
  [0,1,"8517c91c1d4f72346e0c654df9807db211200e43b784cc51486e93deff7de721"],
  [42,4,"8cfb0f779c5a6c405b05027423ab37df4d0da09c9f0c8c419e03947c701b5121"],
  [123,8,"848186d9e0ef619922be6e15ff4ff1830d0b36118539bca06194271b969064a8"]
];
test("one ordered wildlife decision context preserves all A2 action decisions",()=>{
  for(const [seed,count,expected] of prior){
    const state=createWorld(seed,generateLayout(seed,40)),layout=layoutForWorld(state),animals=Object.values(state.wildlife),players=[];
    for(let i=0;i<count;i++)players.push(joinPlayer(state,"p"+i));
    const hash=createHash("sha256");let wildlifeScans=0,playerScans=0;
    const orig=Object.values;
    Object.values=function(obj){if(obj===state.wildlife)wildlifeScans++;if(obj===state.players)playerScans++;return orig(obj);};
    try{
      for(let step=0;step<900;step++){
        state.tick=step*6+(step>=450?32400:0);
        for(let i=0;i<count;i++){
          const phase=Math.floor(step/55),a=animals[(phase*3+i*5)%animals.length],base=a.nodes[a.node],
            angle=step*.035+i*.8,radius=phase%4===0?1.8:phase%4===1?4.7:phase%4===2?12:3.2;
          const x=base.x+Math.cos(angle)*radius,z=base.z+Math.sin(angle)*radius,p=players[i];
          Object.assign(p.motion.position,{x,z,y:surfaceAt(x,z).y+(i%3===2?.35:0)});
          p.motion.step=phase%4===0?{average:2.8}:phase%4===1?{average:1.2}:null;
          p.motion.idleTime=phase%4===2?0:3;p.resting=phase%4===3;p.connected=!(count>1&&i===count-1&&phase%5===4);
        }
        advanceWildlife(state,layout);hash.update(JSON.stringify(wildlifeCheckpoint(state.wildlife)));
      }
    }finally{Object.values=orig;}
    assert.equal(hash.digest("hex"),expected);
    assert.equal(wildlifeScans,900);assert.equal(playerScans,900);
  }
});
test("the same bounded revision journal covers local transactions and patch jumps without inventing gap IDs",()=>{
  const journal=createItemJournal(3);
  journal.record(2,5,["a","b","a"]);journal.record(5,7,[]);journal.record(7,8,["b","c"]);
  assert.deepEqual(journal.since(2,8),["a","b","c"]);assert.deepEqual(journal.since(4,8),["a","b","c"]);
  assert.deepEqual(journal.since(5,7),null);assert.deepEqual(journal.since(5,8),["b","c"]);
  journal.record(8,9,["d"]);assert.equal(journal.since(2,9),null);assert.deepEqual(journal.since(5,9),["b","c","d"]);
  journal.record(12,15,["e"]);assert.equal(journal.since(9,15),null);assert.deepEqual(journal.since(12,15),["e"]);
});
test("rope and berry families share the same incremental index even on a multi-revision mirror",()=>{
  const berry={id:"berry-one",kind:"berry",x:0,z:0,location:{type:"ground"}},rope={id:"rope-one",kind:"rope",x:1,z:1,location:{type:"ground"}};
  const state={itemRevision:0,items:{[berry.id]:berry,[rope.id]:rope}},cache=itemIndex(state);
  assert.deepEqual(cache.kind("rope"),[rope]);assert.deepEqual(cache.berryFamily(berry.id),[berry]);
  berry.location={type:"inventory",playerId:"p",slot:0};const fresh={...berry,id:berry.id+"~6",location:{type:"ground"}};
  state.items[fresh.id]=fresh;applyItemRevision(state,4,[berry.id,fresh.id]);
  assert.equal(itemIndex(state),cache);assert.deepEqual(cache.berryFamily(berry.id),[berry,fresh]);
  assert.deepEqual(cache.near(0,0,.01),[fresh]);assert.deepEqual(changedItemIdsSince(state,0),[berry.id,fresh.id]);
  rope.kind="thread";itemsChanged(state,[rope.id]);assert.equal(cache.kind("rope").length,0);assert.deepEqual(cache.kind("thread"),[rope]);
  delete state.items[fresh.id];itemsChanged(state,[fresh.id]);assert.deepEqual(cache.berryFamily(berry.id),[berry]);
});
test("a tracked patch updates only decoded rows and preserves the renderer/index journal",()=>{
  const world=createWorld(0),a=world.items["stick-0"],b=world.items["stick-1"],cache=itemIndex(world),originX=b.x;
  const row=i=>({kind:i.kind,location:"ground",playerId:"",containerId:"",slot:-1,x:i.x+1,z:i.z,burial:i.burial,surfaceY:i.surfaceY,supportId:i.supportId,yaw:i.rotation[1],cooked:false});
  const items=new Map([[a.id,row(a)],[b.id,row(b)]]);
  items.keys=()=>{throw Error("Climbed the entire historical map");};
  const state={tick:4,itemRevision:4,players:new Map(),items,roasts:[],fuel:[],lit:false,ember:0,potId:"",potYaw:0,ingredients:0,servings:0,stirUntil:0};
  mirrorState(world,state,"observer",[a.id]);
  assert.equal(itemIndex(world),cache);assert.equal(b.x,originX);
  assert.deepEqual(changedItemIdsSince(world,0),[a.id]);
  assert(cache.near(a.x,a.z,.01).includes(a));
  mirrorState(world,{...state,itemRevision:3,tick:4},"observer",[b.id]);
  assert.equal(world.itemRevision,4);assert.equal(b.x,originX);
  mirrorState(world,{...state,itemRevision:6,tick:5},"observer",[]);
  assert.deepEqual(changedItemIdsSince(world,4),[]);
});
