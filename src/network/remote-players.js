import {sameSpace} from "../game/spaces.js";
import {createDowsingPresenter} from "../character/dowsing-view.js";
import {createFishingPresenter} from "../character/fishing-view.js";
import {heldSlots,leftSlot} from "../game/items.js";
import { isTraversing } from "../game/motor.js";
import { createEatingPresenter } from "../character/eating.js";
import { createCharacter } from "../character/model.js";
import { createWalkController } from "../character/walk.js";
import { itemViewLookup, createHeldModel, disposeHeldModel, posePotCarry, poseHeldTraversal,handSide } from "../character/held.js";
import {poseStaffCarry} from "../character/staff.js";
import { createPickupAction } from "../character/pickup.js";
import { createTransferView, sameTransferView, updateTransferView, disposeTransferGroup } from "../character/transfer-view.js";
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
        const start=x.tick-(x.plan.step||x.plan.traversal?x.elapsed-(x.plan.traversal?.slopeSlide?.startElapsed??0):x.idleTime)*tickRate;
        if(x.tick<=t||x.plan!==f.plan&&start<=t&&x.plan.traversal?.kind!=="rope")f=x;else break;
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
        if(motion.traversal.kind==="rope"){
          if(lo.plan.traversal?.ropeId===hi.plan.traversal?.ropeId){
            motion.traversal.progress=lerp(lo.plan.traversal.progress,hi.plan.traversal.progress,alpha);
            const a=lo.plan.traversal.swing,b=hi.plan.traversal.swing;
            if(a&&b)motion.traversal.swing={...a,angle:lerp(a.angle,b.angle,alpha),speed:lerp(a.speed,b.speed,alpha)};
          }
          if(f.plan.step&&(motion.traversal.phase==="ground"||motion.traversal.phase==="edge"))motion.step={...f.plan.step,elapsed:clamp(f.plan.step.elapsed+age,0,f.plan.step.duration)};
        }
      }else if(f.plan.step)motion.step={...f.plan.step,elapsed:clamp(f.elapsed+age,0,f.plan.step.duration)};
      else motion.idleTime=Math.max(0,f.idleTime+age);
      return {motion,plan:f.plan,tick:t,lookYaw:f.lookYaw};
    }
  };
}
export function createRemotePlayers(viewport,client,assets,campfire,surfaceEffects,foodEffects){
  const actors=new Map(),{scene}=viewport,itemView=itemViewLookup(client.world,viewport.getRecord,assets);
  viewport.ropeActors=new Map();
  function make(id){
    const character=createCharacter(scene);viewport.lighting.registerCharacter(character);character.root.name="remote-player:"+id;
    character.root.position.y=viewport.referenceSpot.y;
    const walk=createWalkController(character,null,viewport.surfaceAt,viewport.colliders,null,(point,heading,speed,profile)=>surfaceEffects?.slopeContact(point,heading,speed,profile)),shadow=viewport.createPlayerShadow();
    const actor={id,character,walk,shadow,dowsing:createDowsingPresenter(character),eating:createEatingPresenter(character,assets,itemView,foodEffects),fishing:createFishingPresenter(viewport,character,assets,surfaceEffects),track:motionTrack(),held:null,heldId:null,leftHeld:null,leftId:null,transfer:null,plan:null,slots:[],pickup:null};
    return actor;
  }
  function clearHeld(a){a.dowsing.reset();disposeHeldModel(a.held);a.held=null;a.heldId=null;a.pickup=null;}
  function clearLeft(a){disposeHeldModel(a.leftHeld);a.leftHeld=null;a.leftId=null;a.leftPickup=null;a.walk.setLeftCarrying(null);}
  function setLeft(a,id,newPickup=false){
    if(a.leftId===id)return;clearLeft(a);const item=itemView(id);if(!item)return;
    a.leftId=id;
    const acquire=()=>{if(a.leftId===id&&!a.leftHeld){a.leftHeld=createHeldModel(a.character,assets,item,"L","remote-left:"+id);a.walk.setLeftCarrying(item.kind);}};
    const r=item.record;
    if(newPickup&&r&&Math.hypot(a.character.root.position.x-r.x,a.character.root.position.z-r.z)<.95){
      a.leftPickup=createPickupAction(a.character,r,acquire,"L");return;
    }
    acquire();
  }
  function clearTransfer(a){if(a.transfer){disposeTransferGroup(a.transfer);a.transfer=null;}}
  function dispose(a){
    viewport.ropeActors.delete(a.id);
    clearHeld(a);clearLeft(a);clearTransfer(a);a.eating.clear();a.fishing.dispose();a.shadow.dispose();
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
      const left=(t.hand??handSide(item))==="L";
      let mesh=left?(a.leftId===t.id?a.leftHeld:null):(a.heldId===t.id?a.held:null);
      if(mesh){if(left){a.leftHeld=null;a.leftId=null;a.leftPickup=null;}else{a.held=null;a.heldId=null;a.pickup=null;}}
      else {if(left)clearLeft(a);else clearHeld(a);mesh=createHeldModel(a.character,assets,item,t.hand??handSide(item),"remote-transfer:"+t.id);}
      mesh.name="remote-transfer:"+item.id;return mesh;
    });
    if(!s)return null;
    a.transfer=s;
    return s;
  }
  function update(dt,now,gameVisible){
    for(const [id,a] of actors){
      const p=client.world().players[id];if(!p)continue;
      const frame=a.track.sample(now),visible=!!(gameVisible&&frame&&sameSpace(p.motion.position,client.motion().position)&&sameSpace(frame.motion.position,client.motion().position));
      if(a.visible!==visible){
        a.visible=visible;a.character.root.setEnabled(visible);a.shadow.setEnabled(visible);
        if(!visible){a.eating.clear();a.fishing.clear();clearTransfer(a);}
      }
      if(!visible){viewport.ropeActors.delete(id);continue;}
      if(!frame)continue;
      const transfer=p.transfer,h=heldSlots(client.world(),p);
      if(consuming(p.foodAction,frame.tick)&&h[p.foodAction?.hand??"R"]<leftSlot)h[p.foodAction?.hand??"R"]=-1;
      const leftId=p.slots[h.L]??null,heldId=p.slots[h.R]??null,
        transferSide=transfer?(transfer.hand??handSide(itemView(transfer.id))):null;
      if(!sameTransferView(a.transfer,transfer))clearTransfer(a);
      if(transfer&&!a.transfer)beginTransfer(a,transfer);
      if(!transfer||transferSide==="L"||a.transfer?.released)setHeld(a,heldId,a.initialized&&heldId&&!a.slots.includes(heldId));
      if(!transfer||transferSide==="R"||a.transfer?.released)setLeft(a,leftId,a.initialized&&leftId&&!a.slots.includes(leftId));
      if(!a.initialized||p.slots.some((id,i)=>id!==a.slots[i]))a.slots=[...p.slots];a.initialized=true;
      const s=a.transfer,heldItem=itemView(a.heldId),traversing=isTraversing(frame.motion);
      a.walk.setCarrying(s&&!s.released&&(s.transfer.hand??handSide(s.item))==="R"?s.item.kind:a.held?heldItem?.kind:null);
      a.walk.setLeftCarrying(s&&!s.released&&(s.transfer.hand??handSide(s.item))==="L"?s.item.kind:a.leftHeld?itemView(a.leftId)?.kind:null);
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
      if(a.pickup&&traversing){a.heldId=null;a.pickup=null;setHeld(a,heldId,false);}
      if(a.pickup&&a.pickup.update(dt,a.walk))a.pickup=null;
      if(a.leftPickup&&traversing){a.leftId=null;a.leftPickup=null;setLeft(a,leftId,false);}
      if(a.leftPickup&&a.leftPickup.update(dt,a.walk))a.leftPickup=null;
      if(s)updateTransferView(s,a.character,a.walk,campfire,transfer,frame.tick,dt,traversing,true);
      const currentHeld=a.heldId===heldItem?.id?heldItem:itemView(a.heldId);
      if(!s&&a.held&&currentHeld?.kind==="pot")posePotCarry(a.character,a.held,a.walk);
      poseHeldTraversal(a.held,currentHeld,frame.motion);
      if((!s||(s.transfer.hand??handSide(s.item))==="L")&&!a.pickup&&currentHeld?.kind==="branch")poseStaffCarry(a.character,a.held,currentHeld,frame.motion,viewport.colliders,dt);
      if(a.leftHeld)poseHeldTraversal(a.leftHeld,itemView(a.leftId),frame.motion);
      a.eating.update(p.foodAction,frame.tick,dt,visible&&!traversing);
      a.dowsing.update(client.world(),p,frame.motion,a.held,currentHeld,dt,!s&&!a.pickup&&!traversing);
      a.fishing.update(p.fishing,frame.tick,dt,visible&&!traversing,currentHeld?.kind==="rod"?a.held:null,currentHeld);
      viewport.movePlayerShadow(a.shadow,a.character.root.position);
      viewport.ropeActors.set(id,{character:a.character,motion:frame.motion});
    }
  }
  return {update,count:()=>actors.size,appendPositions(out){for(const a of actors.values())if(a.character.root.isEnabled())out.push(a.character.root.position);}};
}
