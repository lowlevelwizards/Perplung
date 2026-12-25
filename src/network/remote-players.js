import { isTraversing } from "../game/motor.js";
import { createEatingPresenter } from "../character/eating.js";
import { createCharacter } from "../character/model.js";
import { createWalkController } from "../character/walk.js";
import { itemViewLookup, createHeldModel, disposeHeldModel, posePotCarry, poseHeldTraversal } from "../character/held.js";
import { createPickupAction } from "../character/pickup.js";
import { createTransferView, createTransferAction, releaseTransferGroup, poseTransferGroup, disposeTransferGroup } from "../character/transfer-view.js";
import { clamp,lerp,angleDelta } from "../math.js";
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
      frames.push({tick,plan,elapsed:row.elapsed,idleTime:row.idleTime,lookYaw:row.lookYaw,x:row.x,y:row.y,z:row.z,yaw:row.yaw});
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
        const start=x.tick-(x.plan.step||x.plan.traversal?x.elapsed:x.idleTime)*tickRate;
        if(x.tick<=t||x.plan!==f.plan&&start<=t)f=x;else break;
      }
      const age=(t-f.tick)/tickRate,motion={...f.plan,position:{...f.plan.position}};
      if(f.plan.traversal){
        // Steering can change while airborne; interpolate the authoritative
        // positions at patch cadence and sample the same procedural pose.
        let lo=frames[0],hi=last;
        for(const frame of frames){if(frame.tick<=t)lo=frame;else{hi=frame;break;}}
        const alpha=clamp((t-lo.tick)/Math.max(1,hi.tick-lo.tick),0,1);
        motion.position={x:lerp(lo.x,hi.x,alpha),y:lerp(lo.y,hi.y,alpha),z:lerp(lo.z,hi.z,alpha)};
        motion.yaw=lo.yaw+angleDelta(lo.yaw,hi.yaw)*alpha;
        motion.traversal={...f.plan.traversal,elapsed:Math.max(0,f.elapsed+age)};
      }else if(f.plan.step)motion.step={...f.plan.step,elapsed:clamp(f.elapsed+age,0,f.plan.step.duration)};
      else motion.idleTime=Math.max(0,f.idleTime+age);
      return {motion,plan:f.plan,tick:t,lookYaw:f.lookYaw};
    }
  };
}
export function createRemotePlayers(viewport,client,assets,campfire,surfaceEffects,foodEffects){
  const actors=new Map(),{scene}=viewport,itemView=itemViewLookup(client.world,viewport.getRecord,assets);
  function make(id){
    const character=createCharacter(scene);viewport.lighting.registerCharacter(character);character.root.name="remote-player:"+id;
    character.root.position.y=viewport.referenceSpot.y;
    const walk=createWalkController(character,null,viewport.surfaceAt,viewport.colliders),shadow=viewport.createPlayerShadow();
    const actor={id,character,walk,shadow,eating:createEatingPresenter(character,assets,itemView,foodEffects),track:motionTrack(),held:null,heldId:null,transfer:null,plan:null,slots:[],pickup:null};
    return actor;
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
    const s=createTransferView(a.character,assets,item,t,campfire,itemView,()=>{
      let mesh=a.heldId===t.id?a.held:null;
      if(mesh){a.held=null;a.heldId=null;a.pickup=null;}
      else {clearHeld(a);mesh=createHeldModel(a.character,assets,item,"R","remote-transfer:"+t.id);}
      mesh.name="remote-transfer:"+item.id;return mesh;
    });
    if(!s)return null;
    a.transfer=s;
    s.release=()=>{if(!s.released)releaseTransferGroup(s,a.character,campfire);};
    s.action=createTransferAction(a.character,s,s.release);
    return s;
  }
  function update(dt,now,visible){
    for(const [id,a] of actors){
      const p=client.world().players[id],frame=a.track.sample(now);if(!p||!frame)continue;
      a.character.root.setEnabled(visible);a.shadow.setEnabled(visible);
      if(!visible){a.eating.clear();clearTransfer(a);continue;}
      const transfer=p.transfer,heldId=p.equipped&&!consuming(p.foodAction,frame.tick)?p.slots[p.selected]:null;
      if(!transfer||a.transfer?.item.id!==transfer.id)clearTransfer(a);
      if(transfer&&!a.transfer)beginTransfer(a,transfer);
      if(!transfer)setHeld(a,heldId,a.initialized&&heldId&&!a.slots.includes(heldId));
      if(!a.initialized||p.slots.some((id,i)=>id!==a.slots[i]))a.slots=[...p.slots];a.initialized=true;
      const s=a.transfer;
      a.walk.setCarrying(s&&!s.released?s.item.kind:a.held?itemView(a.heldId)?.kind:null);
      if(a.plan!==frame.plan&&a.plan?.step){
        const old=a.plan.step;
        if(old.lowStep?.kind==="down")surfaceEffects?.footfall(frame.motion.position,old.heading,1.5,frame.plan.supportId);
        else if(!old.lowStep&&a.plan.supportId==="ground"&&!old.turnOnly&&!old.settling&&!old.braking&&old.flight>.25&&old.average>1.45)
          surfaceEffects?.footfall(old.goal,old.heading,old.average);
      }
      if(frame.plan.traversal?.kind==="landing"&&a.landingId!==frame.plan.traversal.id){
        a.landingId=frame.plan.traversal.id;
        surfaceEffects?.footfall(frame.motion.position,{x:-Math.sin(frame.motion.yaw),z:-Math.cos(frame.motion.yaw)},frame.plan.traversal.impact,frame.plan.supportId,{drop:Math.max(0,(a.plan?.traversal?.baseY??frame.motion.position.y)-frame.motion.position.y)});
      }
      a.walk.setVitality(p.vitality);a.eating.restore();a.plan=frame.plan;a.walk.present(frame.motion,dt,frame.lookYaw);
      if(a.pickup&&isTraversing(frame.motion)){a.heldId=null;a.pickup=null;setHeld(a,heldId,false);}
      if(a.pickup&&a.pickup.update(dt,a.walk))a.pickup=null;
      if(s){
        if(!s.released&&s.item.kind==="pot")posePotCarry(a.character,s.mesh,a.walk);
        if(!s.actionDone&&!isTraversing(frame.motion)&&frame.tick>=s.transfer.startTick)s.actionDone=s.action.update(dt,a.walk);
        if(frame.tick>=s.transfer.releaseTick&&!s.released)s.release();
        if(s.released)poseTransferGroup(s,Math.max(0,(frame.tick-s.transfer.releaseTick)/tickRate),transfer,frame.tick);
      }else if(a.held&&itemView(a.heldId)?.kind==="pot")posePotCarry(a.character,a.held,a.walk);
      poseHeldTraversal(a.held,itemView(a.heldId),frame.motion);
      a.eating.update(p.foodAction,frame.tick,dt,visible&&!isTraversing(frame.motion));
      viewport.movePlayerShadow(a.shadow,a.character.root.position);
    }
  }
  return {update,count:()=>actors.size,appendPositions(out){for(const a of actors.values())if(a.character.root.isEnabled())out.push(a.character.root.position);}};
}
