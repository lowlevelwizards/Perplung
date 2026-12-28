import test from "node:test";
import assert from "node:assert/strict";
import {createWorld,createSession,joinPlayer,execute,restoreWorld,persistentCheckpoint,advanceWorld} from "../src/game/world.js";
import {createMotion} from "../src/game/motor.js";
import {surfaceAt,waterAt} from "../src/environment/terrain.js";
import {itemsChanged} from "../src/game/item-index.js";
import {fishingStand,validFishingStand,fishingPhase,bobberAt,fishCatchSpec,fishPopulation,fishingHabitat,fishingRules,castTiming} from "../src/game/fishing.js";
import {fishKinds,fishUnits,bulkyFish} from "../src/game/catalog.js";
import {leftSlot,rightSlot,heldSlots,sameItem,carryProfile} from "../src/game/items.js";
import {foodKind,nourish,createVitality} from "../src/game/vitality.js";
import * as fire from "../src/game/campfire-state.js";
import {generateLayout} from "../src/game/layout.js";
const layout=generateLayout(0),hulls=layout.solidHulls;
function findSpot(){
  for(let z=9;z<29;z+=.5)for(let x=5;x<21;x+=.5){
    const point={x,z},w=waterAt(x,z);if(!w||w.depth<.16)continue;
    for(const side of [-1,1]){
      const sx=x+side*2.7,actor={x:sx,z,y:surfaceAt(sx,z).y},stand=fishingStand(actor,point,hulls);
      if(stand&&validFishingStand(stand,point,hulls))return {point,stand};
    }
  }
  throw Error("No fishable location");
}
const spot=findSpot();
function fixture(){
  const w=createWorld(0,layout),p=joinPlayer(w,"angler"),session=createSession(w),cmd=c=>execute(w,p.id,p.lastSequence+1,c);
  const item=(kind,id,x,z,scale=[.3,.3,.3])=>({id,kind,x,z,surfaceY:surfaceAt(x,z).y,supportId:"ground",scale,rotation:[0,0,0],burial:.025,location:{type:"ground"}});
  const ground=(i,x,z)=>{Object.assign(i,{x,z,surfaceY:surfaceAt(x,z).y,supportId:"ground",location:{type:"ground"}});itemsChanged(w,[i.id]);};
  Object.assign(p.motion,createMotion(-2.4,-1.4));
  const stick=Object.values(w.items).find(i=>i.kind==="stick");ground(stick,-2.26,-1.40);
  const thread=w.items["test-thread"]=item("thread","test-thread",-2.43,-1.45);itemsChanged(w,[thread.id]);
  const craft=cmd({type:"craft",ids:[stick.id,thread.id]});assert(craft.ok,craft.reason);const rod=w.items[craft.id];
  assert.equal(rod.kind,"rod");assert.equal(stick.location.type,"consumed");assert.equal(thread.location.type,"consumed");
  Object.assign(p.motion,createMotion(rod.x,rod.z));const pick=cmd({type:"pickup",id:rod.id});assert(pick.ok,pick.reason);assert.equal(pick.slot,rightSlot);
  Object.assign(p.motion,createMotion(spot.stand.x,spot.stand.z,Math.atan2(spot.stand.x-spot.point.x,spot.stand.z-spot.point.z)));
  return {w,p,session,cmd,rod,item,ground};
}
test("crafted fishing rod casts at actual water, catches one fish in its bite window and persists population",()=>{
  const {w,p,cmd,rod}=fixture();
  assert(!cmd({type:"fishCast",id:rod.id,point:{x:0,z:0}}).ok);
  const cast=cmd({type:"fishCast",id:rod.id,point:spot.point});assert(cast.ok,cast.reason);assert.equal(p.fishing.rodId,rod.id);assert.equal(fishingPhase(p.fishing,w.tick),"cast");
  assert(!cmd({type:"fishReel"}).ok);
  const a=p.fishing;w.tick=a.biteStart+3;assert.equal(fishingPhase(a,w.tick),"bite");assert(waterAt(bobberAt(a,w.tick).x,bobberAt(a,w.tick).z));
  const before=w.fishStocks[a.zone].count;assert.equal(before,a.capacity-1);assert(a.reserved);const reel=cmd({type:"fishReel"});assert(reel.ok,reel.reason);assert(a.catch,"catch requires safe dry landing");
  assert.equal(w.fishStocks[a.zone].count,before);assert(!cmd({type:"fishReel"}).ok);
  const copy=restoreWorld(persistentCheckpoint(w));assert.deepEqual(copy.players[p.id].fishing,a);
  w.tick=a.finishTick-1;advanceWorld(w);
  const fish=w.items[a.catch.id];assert(fish&&fishKinds.includes(fish.kind));assert.equal(fish.location.type,"ground");assert(!waterAt(fish.x,fish.z));assert.equal(p.fishing,null);
  advanceWorld(w);assert.equal(Object.values(w.items).filter(i=>i.id===fish.id).length,1);
  const after=restoreWorld(persistentCheckpoint(w));assert.deepEqual(after.items[fish.id],fish);assert.deepEqual(after.fishStocks,w.fishStocks);
  Object.assign(p.motion,createMotion(fish.x,fish.z));const pick=cmd({type:"pickup",id:fish.id});assert(pick.ok,pick.reason);assert.equal(p.slots[rightSlot],rod.id);
  if(bulkyFish(fish))assert.equal(p.slots[leftSlot],fish.id);else assert.equal(heldSlots(w,p).L,p.selected);
});
test("early reel, ignored bite and cancellation never create or consume a fish",()=>{
  const {w,p,cmd,rod}=fixture();
  const cast=()=>{const r=cmd({type:"fishCast",id:rod.id,point:spot.point});assert(r.ok,r.reason);return p.fishing;};
  let a=cast(),stock=w.fishStocks[a.zone],count=stock.count+1;
  w.tick=a.castEnd+1;assert(cmd({type:"fishReel"}).ok);assert(!a.catch);w.tick=a.finishTick-1;advanceWorld(w);assert.equal(stock.count,count);
  a=cast();w.tick=a.biteEnd+13;advanceWorld(w);assert(a.reelStart!=null&&!a.catch);w.tick=a.finishTick-1;advanceWorld(w);assert.equal(stock.count,count);
  a=cast();w.tick=a.biteStart+1;assert(cmd({type:"fishReel"}).ok);assert(a.catch);assert(cmd({type:"fishCancel"}).ok);assert.equal(stock.count,count);
  assert(!Object.values(w.items).some(i=>fishKinds.includes(i.kind)));
});
test("ecology has weighted species and size variety, finite stock and replenishment",()=>{
  const h={key:"water:4",type:"pond",capacity:5},species=new Set(),sizes=new Set();let large=0;
  for(let i=0;i<600;i++){const f=fishCatchSpec(42,h,i);species.add(f.kind);sizes.add(f.sizeClass);if(f.sizeClass==="large")large++;}
  assert.equal(species.size,4);assert.equal(sizes.size,3);assert(large>25&&large<90);
  const w={tick:0,fishStocks:{}},stock=fishPopulation(w,h);assert.equal(stock.count,5);stock.count=0;w.tick=fishingRules.replenishTicks*2;assert.equal(fishPopulation(w,h).count,2);
  w.tick=fishingRules.replenishTicks*10;assert.equal(fishPopulation(w,h).count,5);
  assert(!sameItem({kind:"carp",sizeClass:"small"},{kind:"carp",sizeClass:"medium"}));assert.equal(carryProfile({kind:"carp",sizeClass:"large"},0),"either");
});
test("fish sizes reserve distinct soup units and roast timing; raw fish cannot be eaten",()=>{
  const medium={id:"f",kind:"trout",sizeClass:"medium"},small={id:"s",kind:"minnow",sizeClass:"small"},large={id:"l",kind:"carp",sizeClass:"large"};
  const camp=fire.createCampfireState();camp.lit=true;camp.potId="pot";
  const planned=fire.planPitItems(camp,[medium,large,small]);assert.deepEqual(planned.map(x=>x.destination),["soup","bounce","soup"]);assert.deepEqual(planned.filter(x=>x.units).map(x=>x.units),[2,1]);
  assert(fire.addIngredient(camp,fishUnits(medium)));assert(!fire.addIngredient(camp,fishUnits(large)));assert(fire.addIngredient(camp,fishUnits(small)));assert(fire.canStir(camp));assert(fire.beginStir(camp,0));fire.advanceCooking(camp,fire.recipe.stirTicks);assert.equal(camp.servings,4);
  const roast=fire.createCampfireState();roast.lit=true;const r=fire.beginRoast(roast,medium.id,0,null,()=>true,300);assert(r);fire.advanceCooking(roast,299);assert(!r.ejectTick);fire.advanceCooking(roast,300);assert(r.cooked);
  assert.equal(foodKind(medium),null);const v=createVitality();v.current=30;assert(nourish(v,foodKind({...medium,cooked:true}),0));assert.equal(v.current,54);
});
test("world authority roasts a real-sized fish and permits consumption once",()=>{
  const {w,p,cmd,ground,item,session}=fixture(),fish=w.items["fixture-fish"]={...item("perch","fixture-fish",1,0),sizeClass:"medium"};
  ground(fish,1,0);const camp=w.campfire;
  for(const fuel of Object.values(w.items).filter(i=>i.kind==="stick"&&i.location.type==="ground").slice(0,3)){
    fuel.location={type:"fuel",containerId:camp.id};camp.fuel.push({id:fuel.id,remaining:1,exposure:0});itemsChanged(w,[fuel.id]);
  }
  Object.assign(p.motion,createMotion(1,0,Math.PI/2));
  const pick=cmd({type:"pickup",id:fish.id});assert(pick.ok,pick.reason);
  assert(cmd({type:"light",pitId:camp.id}).ok);
  const drop=cmd({type:"drop",id:fish.id,slot:pick.slot,pitId:camp.id});assert(drop.ok,drop.reason);
  for(let i=0;i<60;i++)session.tick();
  assert.equal(fish.location.type,"roast");assert.equal(camp.roasts[0].cookTicks,300);
  for(let i=0;i<330;i++)session.tick();
  assert.equal(fish.location.type,"ground");assert(fish.cooked);
  Object.assign(p.motion,createMotion(fish.x,fish.z));assert(cmd({type:"pickup",id:fish.id}).ok);
  p.vitality.cap=75;p.vitality.current=45;const eat=cmd({type:"eatMushroom",id:fish.id});assert(eat.ok,eat.reason);assert.equal(fish.location.type,"consumed");
  assert(!cmd({type:"eatMushroom",id:fish.id}).ok);
});

test("the last fish is reserved once; six empty casts never signal a bite or consume stock",()=>{
  const {w,p,cmd,rod}=fixture(),zone=fishingHabitat(spot.point),stock=fishPopulation(w,zone);
  stock.count=1;
  assert(cmd({type:"fishCast",id:rod.id,point:spot.point}).ok);
  const a=p.fishing;assert(a.reserved);assert.equal(stock.count,0);
  // Another angler targets the same section before the first bites.
  const other=joinPlayer(w,"second"),otherRod={...rod,id:"rod-second",location:{type:"inventory",playerId:other.id,slot:rightSlot}};
  w.items[otherRod.id]=otherRod;other.slots[rightSlot]=otherRod.id;Object.assign(other.motion,createMotion(spot.stand.x,spot.stand.z));itemsChanged(w,[otherRod.id]);
  const otherCmd=c=>execute(w,other.id,other.lastSequence+1,c);
  assert(otherCmd({type:"fishCast",id:otherRod.id,point:spot.point}).ok);
  assert.equal(other.fishing.biteStart,-1);
  for(let t=other.fishing.castEnd;t<=other.fishing.biteEnd+12;t++)assert.equal(fishingPhase(other.fishing,t),"wait");
  assert(otherCmd({type:"fishCancel"}).ok);
  w.tick=a.biteStart+20;assert(cmd({type:"fishReel"}).ok);assert(a.catch);assert.equal(stock.count,0);
  w.tick=a.finishTick-1;advanceWorld(w);
  for(let i=0;i<6;i++){
    assert(cmd({type:"fishCast",id:rod.id,point:spot.point}).ok);
    const empty=p.fishing;assert.equal(empty.biteStart,-1);assert(!empty.reserved);
    assert.equal(fishingPhase(empty,empty.castEnd),"wait");assert.equal(fishingPhase(empty,empty.biteEnd),"wait");
    w.tick=empty.castEnd+5;assert(cmd({type:"fishReel"}).ok);assert(!empty.catch);
    w.tick=empty.finishTick-1;advanceWorld(w);
  }
  assert.equal(Object.values(w.items).filter(i=>fishKinds.includes(i.kind)).length,1);assert.equal(stock.count,0);
});
test("cast strength scales from short to long and actual selected water remains the target",()=>{
  const near=castTiming(.6),far=castTiming(6.2);assert(far.power>near.power);assert(far.windupTicks>near.windupTicks);assert(far.flightTicks>near.flightTicks);
  const {w,p,cmd,rod}=fixture(),valid=[];
  for(let z=spot.stand.z-6;z<spot.stand.z+6;z+=.4)for(let x=spot.stand.x-6;x<spot.stand.x+6;x+=.4){
    const q={x,z},distance=Math.hypot(x-spot.stand.x,z-spot.stand.z);
    if(validFishingStand(p.motion.position,q,hulls))valid.push({q,distance});
  }
  valid.sort((a,b)=>a.distance-b.distance);assert(valid.length>2);assert(valid.at(-1).distance>4.2);
  const lengths=[];
  for(const {q} of [valid[0],valid.at(-1)]){
    const r=cmd({type:"fishCast",id:rod.id,point:q});assert(r.ok,r.reason);const a=p.fishing;
    assert.equal(a.cast.x,q.x);assert.equal(a.cast.z,q.z);lengths.push(a.castEnd-a.startTick);
    if(a.reserved){
      const before=bobberAt(a,a.biteStart-1),after=bobberAt(a,a.biteStart+1);assert(Math.abs(after.y-before.y)<.03);
      assert.equal(fishingPhase(a,a.biteEnd+1),"wait");
    }
    assert(cmd({type:"fishCancel"}).ok);
  }
  assert(lengths[1]>lengths[0]);
});
test("version 58 saves safely cancel an old in-flight cast without losing a hooked fish",()=>{
  const {w,p,cmd,rod}=fixture();assert(cmd({type:"fishCast",id:rod.id,point:spot.point}).ok);
  const a=p.fishing;w.tick=a.biteStart+1;assert(cmd({type:"fishReel"}).ok);
  const save=persistentCheckpoint(w);save.version=58;delete save.players[p.id].fishing.reserved;const before=w.fishStocks[a.zone].count;
  const restored=restoreWorld(save);assert.equal(restored.players[p.id].fishing,null);assert.equal(restored.fishStocks[a.zone].count,before+1);
});
test("real bite has a short timing window with limited edge forgiveness",()=>{
  const {w,p,cmd,rod}=fixture();
  const cast=()=>{assert(cmd({type:"fishCast",id:rod.id,point:spot.point}).ok);return p.fishing;};
  const a=cast();assert.equal(a.biteEnd-a.biteStart,78);
  w.tick=a.biteEnd+fishingRules.biteGraceTicks;assert(cmd({type:"fishReel"}).ok);assert(a.catch);
  assert(cmd({type:"fishCancel"}).ok);
  const missed=cast();w.tick=missed.biteEnd+fishingRules.biteGraceTicks+1;
  assert(cmd({type:"fishReel"}).ok);assert(!missed.catch);assert(!missed.reserved);
});
