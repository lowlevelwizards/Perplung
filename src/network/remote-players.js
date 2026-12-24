import { createEatingPresenter } from "../character/eating.js";
import { createCharacter } from "../character/model.js";
import { createWalkController } from "../character/walk.js";
import { createHeldModel, disposeHeldModel, posePotCarry } from "../character/held.js";
import { createPickupAction } from "../character/pickup.js";
import { createThrowAction } from "../character/throw.js";
import { groundTransferPlacement, createTransferExtras, releaseTransferGroup, poseTransferGroup, disposeTransferGroup } from "../character/transfer-view.js";
import { clamp } from "../math.js";
import { consuming } from "../game/actions.js";
import { tickRate } from "../game/world.js";

// Small delayed playout of STEP PLANS, not bone transforms. At 20 Hz the
// server sends plan changes and phase; sample the exact same planted feet
// between them. Hold at the newest received tick rather than extrapolating.
export function motionTrack(){
  let planText="",plan=null,latestAt=0,shownTick=-Infinity;
  const frames=[];
  return {
    push(tick,row,now){
      if(!row.plan||frames.at(-1)?.tick>=tick)return;
      if(planText!==row.plan){planText=row.plan;plan=JSON.parse(planText);}
      frames.push({tick,plan,elapsed:row.elapsed,idleTime:row.idleTime,lookYaw:row.lookYaw});
      latestAt=now;
      while(frames.length>12)frames.shift();
    },
    sample(now){
      const last=frames.at(-1);if(!last)return null;
      const t=shownTick=Math.max(shownTick,clamp(last.tick+(now-latestAt)*tickRate/1000-6,frames[0].tick,last.tick));
      // At a step change, the next patch's elapsed time tells us exactly
      // when that step began, even between patch times.
      let f=frames[0];
      for(const x of frames){
        const start=x.tick-(x.plan.step?x.elapsed:x.idleTime)*tickRate;
        if(x.tick<=t||x.plan!==f.plan&&start<=t)f=x;else break;
      }
      const age=(t-f.tick)/tickRate,motion={...f.plan,position:{...f.plan.position}};
      if(f.plan.step)motion.step={...f.plan.step,elapsed:clamp(f.elapsed+age,0,f.plan.step.duration)};
      else motion.idleTime=Math.max(0,f.idleTime+age);
      return {motion,plan:f.plan,tick:t,lookYaw:f.lookYaw};
    }
  };
}
export function createRemotePlayers(viewport,client,assets,campfire,surfaceEffects,foodEffects){
  const B=BABYLON,actors=new Map(),{scene}=viewport;
  function make(id){
    const character=createCharacter(scene);character.root.name="remote-player:"+id;
    character.root.position.y=viewport.referenceSpot.y;
    const walk=createWalkController(character),shadow=viewport.createPlayerShadow();
    const actor={id,character,walk,shadow,eating:createEatingPresenter(character,assets,itemView,foodEffects),track:motionTrack(),held:null,heldId:null,transfer:null,plan:null,slots:[],pickup:null};
    return actor;
  }
  function itemView(id){
    const item=client.world().items[id];
    return item?{id,kind:item.kind,scale:item.scale,color:item.color,cooked:!!item.cooked,record:viewport.getRecord(id)}:null;
  }
  function clearHeld(a){disposeHeldModel(a.held);a.held=null;a.heldId=null;a.pickup=null;}
  function clearTransfer(a){if(a.transfer){disposeTransferGroup(a.transfer);a.transfer=null;}}
  function dispose(a){
    clearHeld(a);clearTransfer(a);a.eating.clear();a.shadow.dispose();
    const {character:c}=a,materials=new Set(c.meshes.map(m=>m.material));
    for(const s of Object.values(c.sockets))s.dispose();
    c.root.dispose();c.rig.skeleton.dispose();for(const material of materials)material.dispose();
  }
  function observe(state){
    const now=performance.now();
    for(const [id,row] of state.players){
      if(id===client.id)continue;
      let actor=actors.get(id);
      if(!actor){actor=make(id);actors.set(id,actor);}
      actor.track.push(state.tick,row,now);
    }
    for(const [id,a] of actors)if(!state.players.has(id)){dispose(a);actors.delete(id);}
  }
  client.room.onStateChange(observe);observe(client.room.state);
  function setHeld(a,id,newPickup){
    if(a.heldId===id)return;
    clearHeld(a);
    const item=itemView(id);if(!item)return;
    a.heldId=id;
    function acquire(side="R"){
      if(a.heldId!==id||a.held)return;
      a.held=createHeldModel(a.character,assets,item,side,"remote-held:"+id);
      // Equip with the same right-hand socket used by the local character.
      a.walk.setCarrying(item.kind);
    }
    const r=item.record;
    if(newPickup&&r&&Math.hypot(a.character.root.position.x-r.x,a.character.root.position.z-r.z)<.95){
      a.pickup=createPickupAction(a.character,r,()=>acquire("R"),"R");
      return;
    }
    acquire();
  }
  function beginTransfer(a,t){
    const item=itemView(t.id);if(!item)return null;
    const point=new B.Vector3(t.point.x,0,t.point.z);
    const placement=t.pitId?campfire.nextDrop(item,t):groundTransferPlacement(item,t);
    if(!placement)return null;
    let mesh=a.heldId===t.id?a.held:null;
    if(mesh){a.held=null;a.heldId=null;a.pickup=null;}
    else {clearHeld(a);mesh=createHeldModel(a.character,assets,item,"R","remote-transfer:"+t.id);}
    mesh.name="remote-transfer:"+item.id;
    const s={item,mesh,placement,extras:createTransferExtras(a.character,assets,t,itemView),transfer:t,style:t.style,reach:t.reach,point,released:false};
    a.transfer=s;
    const release=()=>{if(!s.released)releaseTransferGroup(s);};
    s.release=release;
    const end=placement.matrix.getTranslation();
    s.action=t.style==="place"?createPickupAction(a.character,{kind:item.kind,x:point.x,y:end.y+.04,z:point.z},release,"R"):createThrowAction(a.character,t.style,release,point);
    return s;
  }
  function update(dt,now,visible){
    for(const [id,a] of actors){
      const p=client.world().players[id],frame=a.track.sample(now);if(!p||!frame)continue;
      a.character.root.setEnabled(visible);a.shadow.setEnabled(visible);
      if(!visible){a.eating.clear();continue;}
      const transfer=p.transfer,heldId=p.equipped&&!consuming(p.foodAction,frame.tick)?p.slots[p.selected]:null;
      if(!transfer||a.transfer?.item.id!==transfer.id)clearTransfer(a);
      if(transfer&&!a.transfer)beginTransfer(a,transfer);
      if(!transfer)setHeld(a,heldId,a.initialized&&heldId&&!a.slots.includes(heldId));
      a.slots=[...p.slots];a.initialized=true;
      const s=a.transfer;
      a.walk.setCarrying(s&&!s.released?s.item.kind:a.held?itemView(a.heldId)?.kind:null);
      if(a.plan!==frame.plan&&a.plan?.step){
        const old=a.plan.step;
        if(!old.turnOnly&&!old.settling&&!old.braking&&old.flight>.25&&old.average>1.45)
          surfaceEffects?.footfall(old.goal,old.heading,old.average);
      }
      a.eating.restore();a.plan=frame.plan;a.walk.present(frame.motion,dt,frame.lookYaw);
      if(a.pickup&&a.pickup.update(dt,a.walk))a.pickup=null;
      if(s){
        if(!s.released&&s.item.kind==="pot")posePotCarry(a.character,s.mesh,a.walk);
        if(!s.actionDone&&frame.tick>=s.transfer.startTick)s.actionDone=s.action.update(dt,a.walk);
        if(frame.tick>=s.transfer.releaseTick&&!s.released)s.release();
        if(s.released)poseTransferGroup(s,Math.max(0,(frame.tick-s.transfer.releaseTick)/tickRate));
      }else if(a.held&&itemView(a.heldId)?.kind==="pot")posePotCarry(a.character,a.held,a.walk);
      a.eating.update(p.foodAction,frame.tick,dt,visible);
      a.shadow.position.x=a.character.root.position.x;a.shadow.position.z=a.character.root.position.z;
    }
  }
  return {update,count:()=>actors.size};
}
