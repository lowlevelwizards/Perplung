import {pointSpace,forestSpace} from "../src/game/spaces.js";
import {slotCount} from "../src/game/items.js";
import { dynamicWorldItem } from "../src/game/catalog.js";
import { changedItemIdsSince } from "../src/game/item-index.js";
import { Room } from "@colyseus/core";
import { schema, t, StateView, Encoder } from "@colyseus/schema";
import { createSession, createWorld, tickSeconds, protocolVersion, disconnectPlayer, retirePlayer,persistentItemChanges } from "../src/game/world.js";

// A bounded encoder buffer also handles many accumulated item changes.
Encoder.BUFFER_SIZE=64*1024;

// Colyseus is only the transport/synchronization adapter. Stable IDs and
// the underlying plain world remain authoritative; no second rule system.
const MoveInput=schema({x:t.float32(),z:t.float32(),faceOnly:t.boolean(),jumpId:t.uint32()});
const PlayerView=schema({x:t.float32(),y:t.float32(),z:t.float32(),yaw:t.float32(),spaceId:t.string(),spaceSerial:t.uint32(),speed:t.float32(),phase:t.float32(),swing:t.string(),
  plan:t.string(),elapsed:t.float32(),idleTime:t.float32(),lookYaw:t.float32(),motorState:t.string().view(),
  vitalCurrent:t.float32(),vitalCap:t.float32(),vitalReserve:t.float32(),vitalExhausted:t.boolean(),resting:t.boolean(),
  selected:t.uint8(),equipped:t.boolean(),connected:t.boolean(),sequence:t.number(),slots:t.array("string"),
  transferId:t.string(),transferPlan:t.string(),transferImpacted:t.boolean(),transferYaw:t.float32(),transferReach:t.float32(),transferFlight:t.float32(),transferStartTick:t.number(),transferStyle:t.string(),transferX:t.float32(),transferZ:t.float32(),releaseTick:t.number(),finishTick:t.number(),pitId:t.string(),destination:t.string(),foodKind:t.string(),foodId:t.string(),foodHand:t.string(),foodTick:t.number(),fishing:t.string()});
const ItemView=schema({kind:t.string(),location:t.string(),playerId:t.string(),containerId:t.string(),slot:t.int8(),x:t.float32(),z:t.float32(),supportId:t.string(),surfaceY:t.float32(),yaw:t.float32(),burial:t.float32(),cooked:t.boolean(),fuelTicks:t.number(),burnUntil:t.number(),renewalCycle:t.number(),spec:t.string(),rope:t.string()});
const FuelView=schema({id:t.string(),remaining:t.float32(),exposure:t.float32()});
const RoastView=schema({id:t.string(),slot:t.uint8(),startTick:t.number(),ejectTick:t.number(),landTick:t.number(),cookTicks:t.number(),x:t.float32(),z:t.float32(),cooked:t.boolean()});
const CampView=schema({stones:t.array("string"),fuel:t.array(FuelView),lit:t.boolean(),ember:t.float32(),potId:t.string(),potYaw:t.float32(),ingredients:t.uint8(),servings:t.uint8(),stirUntil:t.number(),roasts:t.array(RoastView)});
function projectCamp(view,camp){
  view.lit=camp.lit;view.ember=camp.ember;view.potId=camp.potId??"";view.potYaw=camp.potYaw;
  view.ingredients=camp.ingredients;view.servings=camp.servings;view.stirUntil=camp.stirUntil;
  if(view.stones)for(let i=0;i<camp.stones.length;i++)view.stones[i]=camp.stones[i]===true?"initial":camp.stones[i]??"";
  for(let i=0;i<camp.roasts.length;i++){
    let row=view.roasts[i];if(!row){row=new RoastView();view.roasts.push(row);}
    Object.assign(row,camp.roasts[i],{cookTicks:camp.roasts[i].cookTicks??0});
  }
  while(view.roasts.length>camp.roasts.length)view.roasts.pop();
  for(let i=0;i<camp.fuel.length;i++){
    const f=camp.fuel[i];let row=view.fuel[i];if(!row){row=new FuelView();view.fuel.push(row);}
    Object.assign(row,f);
  }
  while(view.fuel.length>camp.fuel.length)view.fuel.pop();
}
const WildlifeView=schema({species:t.string(),serial:t.number(),node:t.uint16(),yaw:t.float32(),yawFrom:t.float32(),kind:t.string(),from:t.uint16(),to:t.uint16(),startTick:t.number(),endTick:t.number(),calmUntil:t.number(),roamTarget:t.int16(),lastHabitat:t.int16(),settledUntil:t.number(),feeding:t.string(),trust:t.string(),satedUntil:t.number(),hunt:t.string()});
const RoomView=schema({version:t.uint8(),layoutVersion:t.uint8(),seed:t.uint32(),tick:t.number(),itemRevision:t.number(),
  players:t.map(PlayerView),wildlife:t.map(WildlifeView),items:t.map(ItemView),campfires:t.map(CampView),fuel:t.array(FuelView),campfireId:t.string(),lit:t.boolean(),ember:t.float32(),potId:t.string(),potYaw:t.float32(),ingredients:t.uint8(),servings:t.uint8(),stirUntil:t.number(),roasts:t.array(RoastView)});
export class PerplungRoom extends Room {
  maxClients=8;
  async onCreate(options){
    const seed=Number.isInteger(options?.seed)?options.seed>>>0:0;
    this.sim=createSession(createWorld(seed));this.state=new RoomView();this.plans=new Map();this.projectedItemRevision=-1;
    this.project();
    if(options?.inviteOnly)await this.setPrivate(true);
    this.setPatchRate(50); // 20 state patches/s; the simulation runs at 60 Hz.
    // SDK-owned fixed clock, ordered input buffer and processed-input acks.
    this.inputs=this.defineInput(MoveInput,{bufferMaxSize:32});
    this.setFixedTimestep(()=>{
      for(const p of Object.values(this.sim.state.players)){
        if(!p.connected)continue;
        const input=this.inputs.get(p.id)?.next();
        if(input)this.sim.input(p.id,input);
      }
      this.sim.tick();
      // Keep the checkpoint on the exact processed-input acknowledgement.
      // Colyseus only transmits changes at the 20 Hz patch cadence.
      this.project();
    },Math.round(1/tickSeconds));
    this.onMessage("command",(client,message)=>{
      const sequence=message?.sequence;
      const result=this.sim.command(client.sessionId,sequence,message?.command);
      this.project();return {...result,sequence,tick:this.sim.state.tick};
    });
    this.onMessage("snapshot",client=>{
      // Use the full checkpoint for initial sync or explicit recovery; routine
      // traffic is compact schema changes, not retransmitted world snapshots.
      const last=client.userData?.snapshotTick??-Infinity;
      if(this.sim.state.tick-last<30)throw Error("Wait before requesting another checkpoint");
      client.userData={...client.userData,snapshotTick:this.sim.state.tick};
      return this.sim.checkpoint();
    });
  }
  onJoin(client,options){
    if(options?.version!==protocolVersion)throw Error("Incompatible protocol");
    this.sim.join(client.sessionId);this.project();
    client.view=new StateView();client.view.add(this.state.players.get(client.sessionId));
  }
  async onDrop(client){
    disconnectPlayer(this.sim.state,client.sessionId);this.project();
    try{await this.allowReconnection(client,20);}
    catch{retirePlayer(this.sim.state,client.sessionId);this.project();}
  }
  onReconnect(client){
    const p=this.sim.state.players[client.sessionId];if(p)p.connected=true;
    if(this.state.players.get(client.sessionId)){client.view=new StateView();client.view.add(this.state.players.get(client.sessionId));}
    this.project();
  }
  onLeave(client){
    retirePlayer(this.sim.state,client.sessionId);this.project();
  }
  project(){
    const s=this.sim.state,view=this.state;
    view.version=s.version;view.layoutVersion=s.layoutVersion;view.seed=s.seed;view.tick=s.tick;
    for(const id of Array.from(view.players.keys()))if(!Object.hasOwn(s.players,id)){view.players.delete(id);this.plans.delete(id);}
    for(const p of Object.values(s.players)){
      let row=view.players.get(p.id);if(!row){row=new PlayerView();row.slots.push(...Array(slotCount).fill(""));view.players.set(p.id,row);}
      const m=p.motion,t=p.transfer,motorState=JSON.stringify(m);
      // Public plans change only at step boundaries; phase is a compact sample.
      // The owning client alone receives the exact motor checkpoint for rollback.
      const last=this.plans.get(p.id);
      if(!last||last.step!==m.step||last.traversal!==m.traversal||m.traversal?.kind==="rope"||last.position!==m.position&&m.step===null&&!m.traversal){
        row.plan=motorState;this.plans.set(p.id,{step:m.step,position:m.position,traversal:m.traversal});
      }
      row.elapsed=m.traversal?.elapsed??m.step?.elapsed??0;row.idleTime=m.idleTime;
      row.lookYaw=Math.hypot(p.input.x,p.input.z)>.06?Math.atan2(-p.input.x,-p.input.z):m.yaw;
      row.motorState=motorState;
      if(row.transferId!==(t?.id??"")||row.transferStartTick!==(t?.startTick??0)||row.transferImpacted!==!!t?.impacted)row.transferPlan=t?JSON.stringify({ids:t.ids,slot:t.slot,hand:t.hand,landings:t.landings,point:t.point,groundBounce:t.groundBounce,pitItems:t.pitItems,impactTick:t.impactTick,impacted:t.impacted,bounceFlight:t.bounceFlight,ropeDrop:t.ropeDrop,ropeFlight:t.ropeFlight}):"";
      Object.assign(row,{x:m.position.x,y:m.position.y,z:m.position.z,yaw:m.yaw,spaceId:pointSpace(m.position)??forestSpace,spaceSerial:m.spaceSerial??0,speed:m.traversal?.launchSpeed??m.step?.average??0,phase:m.step?m.step.elapsed/m.step.duration:0,swing:m.step?.swing??"",
        vitalCurrent:p.vitality.current,vitalCap:p.vitality.cap,vitalReserve:p.vitality.reserve,vitalExhausted:p.vitality.exhausted,resting:p.vitality.resting,
        selected:p.selected,equipped:p.equipped,connected:p.connected,sequence:p.lastSequence,
        transferId:t?.id??"",transferImpacted:!!t?.impacted,transferYaw:t?.yaw??0,transferReach:t?.reach??0,transferFlight:t?.flight??0,transferStartTick:t?.startTick??0,transferStyle:t?.style??"",transferX:t?.point.x??0,transferZ:t?.point.z??0,releaseTick:t?.releaseTick??0,finishTick:t?.finishTick??0,pitId:t?.pitId??"",destination:t?.destination??"",
        foodKind:p.foodAction?.kind??"",foodId:p.foodAction?.id??"",foodHand:p.foodAction?.hand??"",foodTick:p.foodAction?.startTick??0});
      const fishing=p.fishing?JSON.stringify(p.fishing):"";if(row.fishing!==fishing)row.fishing=fishing;
      for(let i=0;i<slotCount;i++)if(row.slots[i]!== (p.slots[i]??""))row.slots[i]=p.slots[i]??"";
    }
    for(const [id,f] of Object.entries(s.wildlife??{})){
      let row=view.wildlife.get(id);if(!row){row=new WildlifeView();view.wildlife.set(id,row);}
      if(row.species!==f.species||row.serial!==f.serial||row.roamTarget!==(f.roamTarget??-1)||row.satedUntil!==(f.satedUntil??0)||row.lastHabitat!==(f.lastHabitat??-1)||row.settledUntil!==(f.settledUntil??0))Object.assign(row,{species:f.species,serial:f.serial,node:f.node,yaw:f.yaw,yawFrom:f.action.yawFrom??f.yaw,kind:f.action.kind,from:f.action.from,to:f.action.to,startTick:f.action.startTick,endTick:f.action.endTick,calmUntil:f.calmUntil,roamTarget:f.roamTarget??-1,lastHabitat:f.lastHabitat??-1,settledUntil:f.settledUntil??0,feeding:f.feeding?JSON.stringify(f.feeding):"",trust:f.trust?JSON.stringify(f.trust):"",satedUntil:f.satedUntil??0,hunt:f.hunt?JSON.stringify(f.hunt):""});
    }
    if(this.projectedItemRevision!==s.itemRevision){
      const ids=changedItemIdsSince(s,this.projectedItemRevision)??[...new Set([...view.items.keys(),...Object.keys(persistentItemChanges(s))])];
      for(const id of ids){
        const item=s.items[id];if(!item)continue;
        let row=view.items.get(item.id);if(!row){row=new ItemView();if(dynamicWorldItem(item.kind))row.spec=JSON.stringify({scale:item.scale,rotation:item.rotation,color:item.color,lean:item.lean,popped:!!item.popped,popFrom:item.popFrom,settlesAt:item.settlesAt,sizeClass:item.sizeClass});view.items.set(item.id,row);}
        const loc=item.location;
        Object.assign(row,{kind:item.kind,location:loc.type,playerId:loc.playerId??"",containerId:loc.containerId??"",slot:loc.slot??-1,x:item.x,z:item.z,supportId:item.supportId??"ground",surfaceY:item.surfaceY??0,yaw:item.rotation[1],burial:item.burial,cooked:!!item.cooked,fuelTicks:item.fuelTicks??0,burnUntil:item.burnUntil??0,renewalCycle:item.renewalCycle??0,rope:item.rope?JSON.stringify(item.rope):""});
      }
      view.itemRevision=s.itemRevision;this.projectedItemRevision=s.itemRevision;
    }
    view.campfireId=s.campfire.id;projectCamp(view,s.campfire);
    for(const [id,camp] of Object.entries(s.campfires??{})){
      let row=view.campfires.get(id);if(!row){row=new CampView();view.campfires.set(id,row);}
      projectCamp(row,camp);
    }
  }
}
