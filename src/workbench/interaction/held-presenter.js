import {leftSlot} from "../../game/items.js";
import {angleDelta} from "../../math.js";
import {attachHeldModel,createHeldModel,disposeHeldModel,posePotCarry,setGripScale,poseHeldTraversal,handSide} from "../../character/held.js";

// Local held-mesh lifetime: a reach acquires one visual, equip adopts it,
// and a confirmed transfer detaches it. Item identity and grip definitions
// are still shared with remote actors; this presenter never grants items.
export function createHeldPresentation({character,assets,walk,slots,displaySlots,enabled,pop,clearDowsing}){
  const B=BABYLON,root=character.root,leftItem=()=>slots[displaySlots().L]??null;
  let potLift=null,leftHeld=null,leftHeldId=null,held=null,equipped=null,equippedSlot=-1,equippedItemId=null,popTime=0;
  const makeHandModel=(item,side,name)=>createHeldModel(character,assets,item,side,name);
  const disposeHand=disposeHeldModel;
  function clearHeld(){disposeHand(held);held=null;}
  function clearEquipped(){clearDowsing();disposeHand(equipped);equipped=null;equippedSlot=-1;equippedItemId=null;walk.setCarrying(false);}
  function clearLeft(){disposeHand(leftHeld);leftHeld=null;leftHeldId=null;walk.setLeftCarrying(null);}
  function syncLeft(acquired=null){
    const item=enabled()?leftItem():null;
    if(item&&leftHeld&&leftHeldId===item.id){disposeHand(acquired);return;}
    clearLeft();
    if(!item){disposeHand(acquired);return;}
    const name=item.kind==="torch"?"left-hand torch":"left-hand item: "+item.kind;
    leftHeld=acquired?attachHeldModel(character,acquired,item,"L",name):makeHandModel(item,"L",name);
    leftHeldId=item.id;walk.setLeftCarrying(item.kind);
  }
  function syncEquip(acquired=null){
    const left=leftItem(),right=displaySlots().R,item=enabled()?slots[right]:null,acquiredId=acquired?.metadata?.heldItemId;
    if(acquired&&left?.id===acquiredId){syncLeft(acquired);acquired=null;}else syncLeft();
    if(item&&equippedSlot===right&&equipped&&equippedItemId===item.id){disposeHand(acquired);return;}
    clearEquipped();
    if(!item){disposeHand(acquired);return;}
    const name="equipped item: "+item.kind;
    if(acquired&&acquiredId!==item.id){disposeHand(acquired);acquired=null;}
    equipped=acquired?attachHeldModel(character,acquired,item,"R",name):makeHandModel(item,"R",name);
    equippedSlot=right;equippedItemId=item.id;popTime=0;
    if(item.kind==="pot"){setGripScale(B,equipped,item);posePotCarry(character,equipped,walk,potLift);popTime=.22;}
    else setGripScale(B,equipped,item,.12);
    walk.setCarrying(item.kind);pop(right);
  }
  function beginPotLift(world){
    const local=world.multiply(root.computeWorldMatrix(true).clone().invert());
    const rotation=new B.Quaternion(),position=new B.Vector3();
    local.decompose(new B.Vector3(),rotation,position);
    const angles=rotation.toEulerAngles(),yaw=angleDelta(0,angles.y);
    // Identical opposite handles make half-turns equivalent.
    const nearestYaw=Math.abs(yaw)>Math.PI*.5?yaw-Math.sign(yaw)*Math.PI:yaw;
    potLift={position,rotation:B.Quaternion.RotationYawPitchRoll(nearestYaw,angles.x,angles.z),age:0,weight:0};
  }
  function acquire(item,side){held=makeHandModel(item,side,"pickup in hand");}
  function posePickupPot(){walk.setCarrying("pot");posePotCarry(character,held,walk,potLift);}
  function finishPickup(grabbed){
    const acquired=grabbed?held:null;
    if(acquired)held=null;else clearHeld();
    if(!acquired)potLift=null;
    return acquired;
  }
  function takeForTransfer(item,index,transfer){
    let mesh;
    if(leftHeld&&leftHeldId===item.id){mesh=leftHeld;leftHeld=null;leftHeldId=null;setGripScale(B,mesh,item);}
    else if(equipped&&equippedSlot===index&&equippedItemId===item.id){mesh=equipped;equipped=null;equippedSlot=-1;equippedItemId=null;setGripScale(B,mesh,item);}
    else{if(transfer.hand==="L")clearLeft();else clearEquipped();mesh=makeHandModel(item,transfer.hand??handSide(item),"dropping item");}
    mesh.name="dropping item: "+item.kind;return mesh;
  }
  function update(dt,motion){
    if(slots[leftSlot]?.kind==="pot"){
      const mesh=equippedSlot===leftSlot?equipped:held;
      if(potLift){potLift.age+=dt;const t=Math.min(1,potLift.age/.26);potLift.weight=t*t*(3-2*t);if(t>=1)potLift=null;}
      if(mesh)posePotCarry(character,mesh,walk,potLift);
    }
    if(leftHeld&&leftItem()?.id===leftHeldId)poseHeldTraversal(leftHeld,leftItem(),motion);
    if(equipped&&slots[equippedSlot]&&slots[equippedSlot].kind!=="pot"){
      popTime=Math.min(.22,popTime+dt);
      const t=popTime/.22,q=t-1;
      // Small, damped overshoot, pivoted around the actual grasp.
      const scale=.12+.88*(1+2.15*q*q*q+1.15*q*q);
      poseHeldTraversal(equipped,slots[equippedSlot],motion,scale);
    }
  }
  return {
    sync:syncEquip,clearRight:clearEquipped,clearLeft,
    acquire,beginPotLift,posePickupPot,finishPickup,takeForTransfer,update,
    clearPotLift(){potLift=null;},clear(){clearHeld();clearEquipped();clearLeft();},
    get rightMesh(){return equipped;},get rightSlot(){return equippedSlot;},get rightId(){return equippedItemId;},
    get leftMesh(){return leftHeld;},get popTime(){return popTime;}
  };
}
