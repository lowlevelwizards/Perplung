import test from "node:test";
import assert from "node:assert/strict";
import {createWorld,createSession,restoreWorld,layoutForWorld,advanceWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {itemsChanged} from "../src/game/item-index.js";
import {basketFind,torchFuelTicks,groundRecipe,craftGround,isBurning,fuelRemaining} from "../src/game/crafting.js";
import {generateLayout,firepitId} from "../src/game/layout.js";
import {surfaceAt,waterAt} from "../src/environment/terrain.js";
import {interactionFor} from "../src/game/campfire-state.js";
import {resolveItemSurface} from "../src/game/item-surfaces.js";
const layout=generateLayout(0);
const fixture=()=>{const w=createWorld(0,layout),s=createSession(w),a=s.join("a"),b=s.join("b");return {w,s,a,b};};
const put=(p,x,z)=>Object.assign(p.motion,createMotion(x,z,0));
const cmd=(s,p,c)=>s.command(p.id,p.lastSequence+1,c);
const tick=(s,n)=>{for(let i=0;i<n;i++)s.tick();};
const near=(p,i)=>put(p,i.x,i.z);
function opened(s,p){const basket=Object.values(s.state.items).find(i=>i.kind==="basket"&&basketFind(s.state.seed,i.id).kind==="cloth");near(p,basket);const r=cmd(s,p,{type:"pickup",id:basket.id});assert(r.ok,r.reason);return {basket,cloth:s.state.items[r.id]};}
function groundAt(w,i,x,z){Object.assign(i,{x,z,supportId:"ground",surfaceY:surfaceAt(x,z).y,location:{type:"ground"}});itemsChanged(w,[i.id]);}
function crafted(s,p){
  const {cloth}=opened(s,p),w=s.state,stick=w.items["stick-0"];
  groundAt(w,cloth,-2.4,-1.4);groundAt(w,stick,-2.5,-1.45);
  near(p,stick);assert(cmd(s,p,{type:"craft",ids:[stick.id,cloth.id]}).ok);
  const torch=Object.values(w.items).find(i=>i.kind==="torch");assert(torch);return torch;
}
test("basket generation is seeded, sparse and dry; opening works once even with occupied pockets",()=>{
  const {w,s,a,b}=fixture();const baskets=layout.items.filter(i=>i.kind==="basket");
  assert(baskets.length>=6&&baskets.length<=12);
  for(const i of baskets){assert(!waterAt(i.x,i.z));assert(resolveItemSurface(layout.solidHulls,i,"basket"));}
  a.slots.splice(0,4,...Object.values(w.items).filter(i=>i.kind==="stick").slice(0,4).map(i=>i.id));
  const {basket,cloth}=opened(s,a);assert.equal(cloth.kind,"cloth");assert.equal(cloth.location.type,"ground");
  assert.equal(w.items[basket.id+":open"].kind,"openBasket");near(b,basket);
  assert(!cmd(s,b,{type:"pickup",id:basket.id}).ok);assert(!cmd(s,b,{type:"pickup",id:basket.id+":open"}).ok);
  assert.deepEqual(restoreWorld(s.checkpoint()),s.snapshot());
});
test("physical drop leaves ingredients intact until an explicit reachable craft",()=>{
  const {w,s,a,b}=fixture();const {cloth}=opened(s,a),stick=w.items["stick-0"];
  groundAt(w,cloth,-2.4,-1.4);groundAt(w,stick,-2.5,-1.45);
  near(a,stick);assert(cmd(s,a,{type:"pickup",id:stick.id}).ok);put(a,-1.8,-1.4);
  const res=cmd(s,a,{type:"drop",id:stick.id,slot:a.selected,point:{x:cloth.x,z:cloth.z,supportId:"ground"}});
  assert(res.ok,res.reason);assert(!groundRecipe(w,stick,{...cloth,x:cloth.x+1}));
  const replica=createSession(restoreWorld(s.checkpoint()));tick(s,90);tick(replica,90);
  assert.equal(stick.location.type,"ground");assert.equal(cloth.location.type,"ground");assert(!Object.values(w.items).some(i=>i.kind==="torch"));
  const pair=[stick.id,cloth.id];put(b,20,20);assert(!cmd(s,b,{type:"craft",ids:pair}).ok);near(a,stick);near(b,stick);
  assert(cmd(s,a,{type:"craft",ids:pair}).ok);assert(!cmd(s,b,{type:"craft",ids:pair}).ok);
  near(replica.state.players.a,replica.state.items[stick.id]);near(replica.state.players.b,replica.state.items[stick.id]);cmd(replica,replica.state.players.b,{type:"craft",ids:pair});cmd(replica,replica.state.players.a,{type:"craft",ids:pair});
  // Restore after completion includes the newly crafted unique item.
  const torch=Object.values(w.items).find(i=>i.kind==="torch");assert(torch);assert.equal(stick.location.type,"consumed");assert.equal(cloth.location.type,"consumed");
  assert.deepEqual(restoreWorld(s.checkpoint()),s.snapshot());assert.equal(torch.fuelTicks,torchFuelTicks);
  near(a,torch);near(b,torch);assert(cmd(s,a,{type:"pickup",id:torch.id}).ok);assert(!cmd(s,b,{type:"pickup",id:torch.id}).ok);
});
test("torch ignition requires equipped item and flame, burns on ground, never stacks, and expires by ticks",()=>{
  const {w,s,a}=fixture(),torch=crafted(s,a);
  near(a,torch);assert(cmd(s,a,{type:"pickup",id:torch.id}).ok);
  const light={type:"lightTorch",id:torch.id,pitId:firepitId};
  assert(!cmd(s,a,light).ok);put(a,1,0);assert(!cmd(s,a,light).ok);
  w.campfire.lit=true;w.campfire.fuel=[{id:"stick-1",remaining:100,exposure:0}];
  assert.equal(interactionFor(w.campfire,torch,[],false).mode,"lightTorch");
  assert(cmd(s,a,light).ok);assert(isBurning(torch,w.tick));assert(!cmd(s,a,light).ok);
  assert.equal(a.slots[4],torch.id);assert.equal(a.slots[a.selected],null);assert(!a.equipped);
  tick(s,60);const remaining=fuelRemaining(torch,w.tick);assert.equal(remaining,torchFuelTicks-60);
  // Right-hand pickup and toggling the pocket cannot extinguish or displace the left-hand torch.
  const stone=w.items["stone-0"];groundAt(w,stone,1.12,0);near(a,stone);assert(cmd(s,a,{type:"pickup",id:stone.id}).ok);
  assert.equal(a.slots[a.selected],stone.id);assert.equal(a.slots[4],torch.id);assert(isBurning(torch,w.tick));
  assert(cmd(s,a,{type:"select",slot:a.selected}).ok);assert(isBurning(torch,w.tick));assert(cmd(s,a,{type:"select",slot:a.selected}).ok);
  const res=cmd(s,a,{type:"drop",id:torch.id,slot:4,point:{x:2.2,z:0,supportId:"ground"}});assert(res.ok,res.reason);
  tick(s,90);assert.equal(torch.location.type,"ground");assert(isBurning(torch,w.tick));assert.equal(a.slots[4],null);assert.equal(a.slots[a.selected],stone.id);assert(a.equipped);
  near(a,torch);assert(cmd(s,a,{type:"pickup",id:torch.id}).ok);assert.equal(a.slots[4],torch.id);assert(isBurning(torch,w.tick));
    const copy=restoreWorld(s.checkpoint());assert.deepEqual(copy,s.snapshot());
  w.tick=torch.burnUntil-1;advanceWorld(w);assert.equal(torch.fuelTicks,0);assert.equal(torch.burnUntil,0);assert.equal(torch.kind,"burntTorch");assert(!isBurning(torch,w.tick));assert(!cmd(s,a,light).ok);
});
test("recipes never combine through water, other supports, or out of reach",()=>{
  const {w,s,a}=fixture(),{cloth}=opened(s,a),stick=w.items["stick-0"];
  groundAt(w,cloth,-2.4,-1.4);groundAt(w,stick,-2.5,-1.45);
  stick.supportId="water";assert(!groundRecipe(w,stick));stick.supportId="rock-0";assert(!groundRecipe(w,stick));
  stick.supportId="ground";stick.x+=1;itemsChanged(w,[stick.id]);assert(!groundRecipe(w,stick));
});
test("a burning torch is quenched on water without consuming remaining fuel or identity",()=>{
  const {w,s,a}=fixture(),torch=crafted(s,a);
  near(a,torch);assert(cmd(s,a,{type:"pickup",id:torch.id}).ok);put(a,1,0);
  w.campfire.lit=true;w.campfire.fuel=[{id:"stick-1",remaining:100,exposure:0}];
  assert(cmd(s,a,{type:"lightTorch",id:torch.id,pitId:firepitId}).ok);
  // Use an authoritative water contact as produced by the existing transfer.
  const id=torch.id;let wet;
  for(let x=4;x<20&&!wet;x+=.25)for(let z=-10;z<35&&!wet;z+=.25){const q=waterAt(x,z),head=waterAt(x+.61*.56,z);if(q?.depth>.14&&head?.depth>.14)wet={x,z,surfaceY:q.y};}
  assert(wet);Object.assign(torch,wet,{location:{type:"ground"},supportId:"water",rotation:[0,0,0]});a.slots[4]=null;itemsChanged(w,[id]);
  advanceWorld(w);assert.equal(w.items[id],torch);assert.equal(torch.burnUntil,0);assert.equal(torch.fuelTicks,torchFuelTicks-1);
});

test("basket accepts one stored identity, closes, and returns that exact item on reopening",()=>{
 const {w,s,a,b}=fixture(),{basket,cloth}=opened(s,a);
 near(a,cloth);assert(cmd(s,a,{type:"pickup",id:cloth.id}).ok);near(a,basket);near(b,basket);
 const store={type:"storeBasket",basketId:basket.id+":open",id:cloth.id,slot:a.selected};
 assert(cmd(s,a,store).ok);assert.equal(cloth.location.type,"basket");assert.equal(basket.location.type,"ground");assert.equal(a.slots[a.selected],null);
 assert(!cmd(s,a,store).ok);assert.deepEqual(restoreWorld(s.checkpoint()),s.snapshot());
 const reopen=cmd(s,b,{type:"pickup",id:basket.id});assert(reopen.ok);assert.equal(reopen.id,cloth.id);
 assert.equal(w.items[cloth.id].location.type,"ground");assert(!cmd(s,a,{type:"pickup",id:basket.id}).ok);
 assert.equal(Object.values(w.items).filter(i=>i.id===cloth.id).length,1);
 const stick=w.items["stick-0"];near(a,stick);assert(cmd(s,a,{type:"pickup",id:stick.id}).ok);near(a,basket);
 assert(cmd(s,a,{type:"storeBasket",basketId:basket.id+":open",id:stick.id,slot:a.selected}).ok);
 const next=cmd(s,b,{type:"pickup",id:basket.id});assert(next.ok);assert.equal(next.id,stick.id);
 assert.equal(stick.location.type,"ground");assert.deepEqual(restoreWorld(s.checkpoint()),s.snapshot());
});

test("lit torch uses left-hand slot with a full hotbar, blocks pot and basket, and does not block right-hand food",()=>{
 const {w,s,a}=fixture(),torch=crafted(s,a);
 near(a,torch);assert(cmd(s,a,{type:"pickup",id:torch.id}).ok);put(a,1,0);
 w.campfire.lit=true;w.campfire.fuel=[{id:"stick-1",remaining:100,exposure:0}];assert(cmd(s,a,{type:"lightTorch",id:torch.id,pitId:firepitId}).ok);
 const pot=Object.values(w.items).find(i=>i.kind==="pot");near(a,pot);assert(!cmd(s,a,{type:"pickup",id:pot.id}).ok);
 const open=Object.values(w.items).find(i=>i.kind==="openBasket");near(a,open);assert(!cmd(s,a,{type:"storeBasket",basketId:open.id,id:torch.id,slot:4}).ok);
 const food=Object.values(w.items).find(i=>i.kind==="mushroom");near(a,food);assert(cmd(s,a,{type:"pickup",id:food.id}).ok);a.vitality.current=50;assert(cmd(s,a,{type:"eatFood",id:food.id}).ok);
 assert.equal(a.slots[4],torch.id);assert(isBurning(torch,w.tick));
});

test("a burning ground torch is retrievable even with every pocket occupied",()=>{
 const {w,s,a,b}=fixture(),torch=crafted(s,a);near(a,torch);assert(cmd(s,a,{type:"pickup",id:torch.id}).ok);put(a,1,0);
 w.campfire.lit=true;w.campfire.fuel=[{id:"stick-1",remaining:100,exposure:0}];assert(cmd(s,a,{type:"lightTorch",id:torch.id,pitId:firepitId}).ok);
 assert(cmd(s,a,{type:"drop",id:torch.id,slot:4,point:{x:2.2,z:0,supportId:"ground"}}).ok);tick(s,90);
 for(let slot=0;slot<4;slot++){const item=w.items["stone-"+slot];item.location={type:"inventory",slot,playerId:b.id};b.slots[slot]=item.id;itemsChanged(w,[item.id]);}
 near(b,torch);assert(cmd(s,b,{type:"pickup",id:torch.id}).ok);assert.equal(b.slots[4],torch.id);assert(b.slots.slice(0,4).every(Boolean));
 w.tick=torch.burnUntil-1;advanceWorld(w);assert.equal(torch.kind,"burntTorch");
 const open=Object.values(w.items).find(i=>i.kind==="openBasket");near(b,open);assert(cmd(s,b,{type:"storeBasket",basketId:open.id,id:torch.id,slot:4}).ok);assert.equal(torch.location.type,"basket");
});

test("basket lid rotates around its rim; shared fling has a second small contact hop and exact endpoints",async()=>{
  const {basketLidPose}=await import("../src/objects/crafting.js"),{flingSample}=await import("../src/game/actions.js");
  for(const amount of [0,.25,.5,.75,1]){
    const p=basketLidPose(amount);
    assert(Math.abs(p.x+.43*Math.cos(p.angle)-.43)<1e-8);
    assert(Math.abs(p.y+.43*Math.sin(p.angle)-.37)<1e-8);
  }
  for(const mode of ["basket","roast","rebound","throw"]){
    const start=flingSample(0,"mushroom",mode),end=flingSample(1,"mushroom",mode);
    assert.equal(start.travel,0);assert.equal(end.travel,1);
    assert.equal(start.lift,0);assert(Math.abs(end.lift)<1e-10);
    assert(flingSample(.36,"mushroom",mode).lift>.20);
    if(mode!=="throw")assert(flingSample(.89,"mushroom",mode).lift>flingSample(.78,"mushroom",mode).lift);
  }
  assert(flingSample(.4,"mushroom","basket").lift>flingSample(.4,"pot","basket").lift);
});
test("a directly overlapping unrelated item rebounds with exactly one authoritative landing; recipes still join",()=>{
  const {w,s,a}=fixture(),stick=w.items["stick-0"],stone=w.items["stone-0"];
  groundAt(w,stone,-2.4,-1.4);groundAt(w,stick,-2.5,-1.45);
  near(a,stick);assert(cmd(s,a,{type:"pickup",id:stick.id}).ok);put(a,-1.8,-1.4);
  const res=cmd(s,a,{type:"drop",id:stick.id,slot:a.selected,point:{x:stone.x,z:stone.z,supportId:"ground"}});
  assert(res.ok,res.reason);assert(res.transfer.groundBounce);assert(res.transfer.finishTick>res.transfer.impactTick);
  const end=res.transfer.fallback.landings[0];
  assert(Math.hypot(end.x-stone.x,end.z-stone.z)>.25);
  const copy=createSession(restoreWorld(s.checkpoint()));
  tick(s,100);tick(copy,100);
  assert.equal(stick.location.type,"ground");assert.equal(stick.x,end.x);assert.equal(stick.z,end.z);
  assert.equal(stone.x,-2.4);assert.equal(stone.z,-1.4);assert.deepEqual(s.snapshot(),copy.snapshot());
});

test("basket approach settles outside the wicker rim from all directions and backs out if already inside",async()=>{
  const {basketApproach,basketUse,basketContact}=await import("../src/game/actions.js"),
    {advanceMotion,walkDefaults}=await import("../src/game/motor.js"),{pickupReachable}=await import("../src/game/item-surfaces.js"),
    {basketSize}=await import("../src/game/catalog.js");
  const b={kind:"basket",x:-2.4,z:-1.4,supportId:"ground",surfaceY:surfaceAt(-2.4,-1.4).y,scale:[basketSize,basketSize,basketSize]};
  assert.equal(basketSize,.84);
  for(const r of [.15,.50,.76,1.2,2.8,4.2])for(let n=0;n<8;n++)for(const facing of [0,1.3,3]){
    const angle=n*Math.PI/4,m=createMotion(b.x+Math.cos(angle)*r,b.z+Math.sin(angle)*r,angle+facing);
    let ready=false;
    for(let i=0;i<500;i++){
      const c=basketApproach(m.position,m.yaw,b,m.step?.end,m.walking);
      if(c.ready){ready=true;break;}
      advanceMotion(m,1/60,c,c.faceOnly,null,walkDefaults,null,[],0,true,true,true);
    }
    assert(ready,"could not reach basket");
    const d=Math.hypot(b.x-m.position.x,b.z-m.position.z);
    assert(d>=basketUse.readyMin&&d<=basketUse.reach);
    assert(pickupReachable(m.position,b,[]));
    const target=basketContact(m.position,b);
    assert(Math.hypot(target.x-m.position.x,target.z-m.position.z)<d);
    for(let i=0;i<60;i++)advanceMotion(m,1/60,{x:0,z:0},false,null,walkDefaults,null,[]);
    assert(Math.hypot(b.x-m.position.x,b.z-m.position.z)>=basketUse.min);
  }
});

test("weighted basket finds are deterministic and thread/rope reuse transfer, storage and checkpoints",()=>{
  const counts={cloth:0,thread:0,rope:0};
  for(let seed=0;seed<2000;seed++)for(let b=0;b<12;b++){
    const id="basket-"+b,find=basketFind(seed,id);
    counts[find.kind]++;assert.equal(basketFind(seed,id),find);
  }
  for(const [kind,weight] of [["cloth",.65],["thread",.25],["rope",.10]])
    assert(Math.abs(counts[kind]/24000-weight)<.035,kind+":"+counts[kind]);
  const {w,s,a,b}=fixture();
  for(const kind of ["thread","rope"]){
    const originalCount=Object.values(w.items).filter(i=>i.kind===kind).length;
    const basket=layout.items.find(i=>i.kind==="basket"&&basketFind(w.seed,i.id).kind===kind);
    assert(basket,kind);near(a,basket);near(b,basket);
    const opened=cmd(s,a,{type:"pickup",id:basket.id});assert(opened.ok,opened.reason);
    const item=w.items[opened.id];assert.equal(item.kind,kind);assert(!cmd(s,b,{type:"pickup",id:basket.id}).ok);
    near(a,item);assert(cmd(s,a,{type:"pickup",id:item.id}).ok);
    assert.equal(a.slots[a.selected],item.id);
    near(a,basket);assert(cmd(s,a,{type:"storeBasket",basketId:basket.id+":open",id:item.id,slot:a.selected}).ok);
    const reopened=cmd(s,b,{type:"pickup",id:basket.id});assert(reopened.ok,reopened.reason);assert.equal(reopened.id,item.id);
    near(b,item);assert(cmd(s,b,{type:"pickup",id:item.id}).ok);
    put(b,-1.8,-1.4);const drop=cmd(s,b,{type:"drop",id:item.id,slot:b.selected,point:{x:-2.4,z:-1.4,supportId:"ground"}});
    assert(drop.ok,drop.reason);tick(s,90);assert.equal(item.location.type,"ground");
    assert.equal(Object.values(w.items).filter(i=>i.kind===kind).length,originalCount+1);
    assert.deepEqual(restoreWorld(s.checkpoint()),s.snapshot());
  }
});
