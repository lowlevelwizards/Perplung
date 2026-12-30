import {slotCount} from "../game/items.js";
import { advancePlayerMotion, movementMode } from "../game/world.js";
import { walkDefaults } from "../game/motor.js";
import { dynamicWorldItem } from "../game/catalog.js";
import { berrySource,applyItemRevision } from "../game/item-index.js";
import {syncFeedingContact} from "../game/wildlife/feeding.js";

// Decode schema patches into the same plain view-model as offline play. Item
// locations and inventory are CONFIRMED only; movement alone is predicted.
export function mirrorState(world,state,localId,dirtyIds=null){
  if(state.tick<world.tick||state.itemRevision<world.itemRevision)return;
  world.tick=state.tick;
  for(const [id,row] of state.wildlife??[]){
    const f=world.wildlife?.[id];if(!f||row.serial<f.serial)continue;
    if(row.serial!==f.serial||(row.roamTarget>=0?row.roamTarget:null)!==(f.roamTarget??null)||(row.satedUntil??0)!==(f.satedUntil??0)||f.livingHabitat&&((row.lastHabitat>=0?row.lastHabitat:null)!==f.lastHabitat||(row.settledUntil??0)!==f.settledUntil)){
      Object.assign(f,{serial:row.serial,node:row.node,yaw:row.yaw,calmUntil:row.calmUntil,roamTarget:row.roamTarget>=0?row.roamTarget:null,action:{kind:row.kind,yawFrom:row.yawFrom,from:row.from,to:row.to,startTick:row.startTick,endTick:row.endTick}});
      if(f.livingHabitat){f.lastHabitat=row.lastHabitat>=0?row.lastHabitat:null;f.settledUntil=row.settledUntil??0;}
      if(f.species==="frog")f.hunt=row.hunt?JSON.parse(row.hunt):null;
      if(f.species==="bird"||row.feeding||row.trust){f.trust=row.trust?JSON.parse(row.trust):{};f.satedUntil=row.satedUntil??0;syncFeedingContact(f,row.feeding?JSON.parse(row.feeding):null);}
    }
  }
  for(const [id,row] of state.players){
    let p=world.players[id];if(!p)p=world.players[id]={id,slots:Array(slotCount).fill(null)};
    Object.assign(p,{selected:row.selected,equipped:row.equipped,connected:row.connected,lastSequence:row.sequence});
    Object.assign(p.vitality??={}, {current:row.vitalCurrent,cap:row.vitalCap,reserve:row.vitalReserve,exhausted:row.vitalExhausted,resting:row.resting});
    p.resting=row.resting;if(id!==localId)p.motion={position:{x:row.x,y:row.y,z:row.z},yaw:row.yaw,spaceId:row.spaceId,spaceSerial:row.spaceSerial};
    for(let i=0;i<slotCount;i++)p.slots[i]=row.slots[i]||null;
    if(row.foodKind&&p.foodAction?.startTick!==row.foodTick)p.foodAction={kind:row.foodKind,id:row.foodId||null,hand:row.foodHand||"R",startTick:row.foodTick};
    const fishing=row.fishing||"";if(p._fishingText!==fishing){p._fishingText=fishing;p.fishing=fishing?JSON.parse(fishing):null;}
    if(!row.transferId)p.transfer=null;
    else if(p.transfer?.id!==row.transferId||p.transfer?.startTick!==row.transferStartTick||!!p.transfer?.impacted!==row.transferImpacted){const plan=JSON.parse(row.transferPlan||"{}");p.transfer={...plan,id:row.transferId,style:row.transferStyle,yaw:row.transferYaw,reach:row.transferReach,flight:row.transferFlight,
      point:plan.point??{x:row.transferX,z:row.transferZ},startTick:row.transferStartTick,releaseTick:row.releaseTick,finishTick:row.finishTick,pitId:row.pitId||null,destination:row.destination||null};}
  }
  for(const id of Object.keys(world.players))if(id!==localId&&!state.players.has(id))delete world.players[id];
  if(world.itemRevision!==state.itemRevision){
    const ids=dirtyIds??state.items.keys(),applied=[];
    for(const id of ids){
      const row=state.items.get(id);if(!row)continue;
      let item=world.items[id];
      // A replenished berry needs a fresh identity if the old fruit is
      // still owned. Its immutable appearance is inherited from the seed.
      if(!item&&!row.spec&&row.kind==="berry"){
        const seed=world.items[berrySource(id)];
        if(seed)item=world.items[id]={...seed,id,scale:[...seed.scale],rotation:[...seed.rotation]};
      }
      if(!item&&row.spec&&dynamicWorldItem(row.kind)){const spec=JSON.parse(row.spec);item=world.items[id]={id,kind:row.kind,...spec};}
      if(!item)continue;
      const loc={type:row.location};
      if(row.playerId)loc.playerId=row.playerId;
      if(row.containerId)loc.containerId=row.containerId;
      if(row.slot>=0)loc.slot=row.slot;
      // Preserve original seeded double-precision placements when float32
      // replication only introduces a rounding difference.
      for(const key of ["x","z","burial","surfaceY"])if(!Number.isFinite(item[key])||Math.abs(item[key]-row[key])>1e-5)item[key]=row[key];
      if(Math.abs(item.rotation[1]-row.yaw)>1e-5)item.rotation[1]=row.yaw;
      item.kind=row.kind;item.location=loc;if(row.renewalCycle)item.renewalCycle=row.renewalCycle;item.rope=row.rope?JSON.parse(row.rope):undefined;item.supportId=row.supportId||"ground";item.cooked=row.cooked;if(item.kind==="torch"||item.kind==="burntTorch"){item.fuelTicks=row.fuelTicks;item.burnUntil=row.burnUntil;}
      applied.push(id);
    }
    applyItemRevision(world,state.itemRevision,applied);
  }
  mirrorCamp(world.campfire,state);
  for(const [id,row] of state.campfires??[]){const camp=world.campfires?.[id];if(camp)mirrorCamp(camp,row);}
}
function mirrorCamp(camp,state){
  if(state.stones)for(let i=0;i<state.stones.length;i++)camp.stones[i]=state.stones[i]==="initial"?true:state.stones[i]||null;
  Object.assign(camp,{lit:state.lit,ember:state.ember,potId:state.potId||null,potYaw:state.potYaw,ingredients:state.ingredients,servings:state.servings,stirUntil:state.stirUntil});
  camp.roasts=Array.from(state.roasts,r=>({id:r.id,slot:r.slot,startTick:r.startTick,ejectTick:r.ejectTick,landTick:r.landTick,...(r.cookTicks?{cookTicks:r.cookTicks}:{}),x:r.x,z:r.z,cooked:r.cooked}));
  camp.fuel.length=state.fuel.length;
  for(let i=0;i<state.fuel.length;i++)camp.fuel[i]={id:state.fuel[i].id,remaining:state.fuel[i].remaining,exposure:state.fuel[i].exposure};
}
export async function createOnlineClient(connection,Predict,onStatus=()=>{}){
  const {room,id,inputHandle}=connection,world=await connection.checkpoint(),player=world.players[id];
  let connected=true,sent=false,liveView=null,lastMoving=false;
  const predictor=Predict.get(room,{mode:"lerp",delay:100});
  const reconcile=predictor.sim({
    input:inputHandle,world:{motion:player.motion},
    adopt(w){
      const checkpoint=room.state.players.get(id)?.motorState;
      if(checkpoint)Object.assign(w.motion,JSON.parse(checkpoint));
    },
    step(ctx,w,input){
      const mode=ctx.memo(()=>movementMode(world,player,world.tick+Math.max(0,inputHandle.sentCount-inputHandle.lastProcessed)));
      advancePlayerMotion(w.motion,ctx.dt,input,mode,walkDefaults,ctx.isReplay?null:liveView);
    },
    pose:w=>({x:w.motion.position.x,y:w.motion.position.y,z:w.motion.position.z,yaw:w.motion.yaw}),
    smoothMs:90,snap:1.2
  });
  function update(state){mirrorState(world,state,id,connection.itemChangesSince?.(world.itemRevision,state.itemRevision));}
  room.onStateChange(update);
  room.onDrop(()=>{connected=false;onStatus("Reconnecting…");});
  room.onReconnect(()=>{connected=true;onStatus("Connected");});
  room.onLeave(()=>{connected=false;onStatus("Disconnected");});
  async function command(cmd){
    if(!connected)return {ok:false,reason:"Reconnecting…"};
    try{
      const result=await connection.command(cmd);
      // The request reply and schema patch may arrive separately. Only then
      // may the hotbar and item visuals materialize the committed transaction.
      if(room.state.players.get(id)?.sequence<result.sequence||room.state.tick<result.tick){
        await new Promise((resolve,reject)=>{
          const finish=()=>{clearTimeout(timer);room.onStateChange.remove(check);resolve();};
          const check=state=>{if(state.players.get(id)?.sequence>=result.sequence&&state.tick>=result.tick)finish();};
          const timer=setTimeout(()=>{room.onStateChange.remove(check);reject(Error("Waiting for room state"));},3000);
          room.onStateChange(check);check(room.state);
        });
      }
      update(room.state);return result;
    }catch(error){
      // Never replay an uncertain item transaction. Later schema sync shows the real result.
      return {ok:false,reason:connected?"Waiting for room state":"Reconnecting…"};
    }
  }
  return {
    online:true,id,room,player:()=>player,world:()=>world,motion:()=>player.motion,settings:()=>walkDefaults,command,
    connected:()=>connected,confirmedPose:()=>{const row=room.state.players.get(id);return row?{x:row.x,y:row.y,z:row.z,yaw:row.yaw}:null;},
    frame:now=>Math.min(3,predictor.tick(now)),
    move(dt,direction,faceOnly,view,jumpId=0){
      if(!connected||sent)return false;
      liveView=view;sent=true;lastMoving=Math.hypot(direction.x,direction.z)>.001;
      try{return !!connection.input({x:direction.x,z:direction.z,faceOnly,jumpId});}
      finally{liveView=null;}
    },
    stop(){if(connected&&lastMoving){lastMoving=false;connection.input({x:0,z:0,faceOnly:false});}},
    tick(){if(connected&&!sent){lastMoving=false;connection.input({x:0,z:0,faceOnly:false});}sent=false;},
    presentation:()=>reconcile.pose(),
    leave:()=>connection.leave()
  };
}
