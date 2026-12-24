import { angleDelta } from "../math.js";
import { bindHotbar, itemTitle } from "./hotbar.js";
import { createThrowAction } from "../character/throw.js";
import { createPickupAction } from "../character/pickup.js";
import { attachHeldModel, createHeldModel, disposeHeldModel, posePotCarry, setGripScale } from "../character/held.js";

export function bindPickups(viewport,character,walk,release,assets,firepit,surfaceEffects){
  const B=BABYLON,root=character.root,slots=Array(5).fill(null);
  let lastPocket=0,queuedSelect=null,potLift=null;
  let selected=0,enabled=false,candidate=null,pending=null,held=null,check=0;
  let equipWanted=false,equipped=null,equippedSlot=-1,popTime=0,toss=null;
  const range=.64,approachRange=4.5;
  const outlines=Object.fromEntries(Object.entries(assets).map(([kind,asset])=>[kind,viewport.outlines.proxy(asset.mesh,"selected "+kind)]));
  let outlined=null;
  function outline(item){
    if(outlined===item)return;
    if(outlined)outlines[outlined.kind].hide();
    outlined=item;
    if(item)outlines[item.kind].show(item.matrix);
  }
  const busy=()=>!!pending||!!toss;
  const hotbar=bindHotbar({
    state:()=>({slots,selected,equipWanted,enabled,busy:busy()}),
    onSelect:selectSlot,onDrop:drop,onPickup:()=>begin(),
    onHover:(item,x,y)=>firepit.setHover((item?.kind==="stick"||item?.kind==="pot")&&firepit.hit(x,y))
  });
  firepit.setHandSource(()=>equipped?slots[equippedSlot]?.kind:held?slots[selected]?.kind:null);
  function selectSlot(i){
    if(busy())return;
    if(slots[4]){queuedSelect=i===4?null:i;dropPotAtFeet();return;}
    if(i===4)return;lastPocket=i;
    equipWanted=i===selected&&equipWanted?false:!!slots[i];
    selected=i;hotbar.render();syncEquip();
  }
  function emptySlot(){return selected<4&&slots[selected]===null?selected:slots.slice(0,4).indexOf(null);}
  function distance(item){return Math.hypot(item.x-root.position.x,item.z-root.position.z);}
  const flash=hotbar.flash;
  function setCandidate(item){
    candidate=item;outline(item&&item.active&&enabled?item:null);
    hotbar.candidate(item,{enabled,busy:busy(),toss:!!toss,full:item?.kind!=="pot"&&emptySlot()<0});
  }
  function refresh(){
    let nearest=null,best=range;
    for(const item of viewport.getCollectibles()){
      if(!item.active)continue;
      const d=distance(item);if(d<best){best=d;nearest=item;}
    }
    if(nearest!==candidate)setCandidate(nearest);

  }
  function begin(item=null){
    if(!enabled||pending||toss)return;
    if(!item){refresh();item=candidate;}
    if(!item?.active)return;
    if(slots[4]){flash("Set the pot down first");return;}
    const slot=item.kind==="pot"?4:emptySlot();
    if(slot<0){flash("Hotbar full");return;}
    const d=distance(item);
    if(d>approachRange){flash("Move closer");return;}
    pending={item,slot,grabbed:false};
    clearEquipped();setCandidate(item);
  }
  viewport.onTap((x,y)=>{
    if(!enabled||toss||pending)return false;
    const item=viewport.pickCollectible(x,y);
    if(!item)return false;
    begin(item);return true;
  });
  function approachPit(mode,index=selected){
    const camp=firepit.campfire,n=camp.fuelCount;
    if(mode==="placePot"&&camp.potItem){flash("Firepit already has a pot");return;}
    if(mode==="feed"&&n>=5){flash("Firepit full · 5/5");return;}
    if(mode==="take"&&emptySlot()<0){flash("Hotbar full");return;}
    if(Math.hypot(root.position.x,root.position.z)>approachRange+camp.radius){flash("Move closer to the firepit");return;}
    pending={pit:mode,index};
    release();setCandidate(null);firepit.setSelected(true);
  }
  firepit.onInteract((x,y)=>{
    if(!enabled)return false;
    if(pending||toss)return true;
    const camp=firepit.campfire;
    if(slots[4]){approachPit("placePot",4);return true;}
    if(camp.potItem&&firepit.potHit(x,y)&&!equipWanted&&(camp.lit||camp.fuelCount<3)){approachPit("takePot",4);return true;}
    if(equipWanted&&slots[selected]?.kind==="stick"){approachPit("feed");return true;}
    if(!equipWanted&&!camp.lit&&camp.fuelCount>0&&camp.fuelCount<3){approachPit("take");return true;}
    if(!camp.lit&&camp.fuelCount>=3){approachPit("light");return true;}
    return false;
  });
  window.addEventListener("keydown",e=>{
    if(!enabled||["INPUT","SELECT","BUTTON"].includes(e.target.tagName))return;
    if(e.code==="KeyE"){e.preventDefault();begin();}
    if(/^Digit[1-4]$/.test(e.code))selectSlot(Number(e.code.slice(-1))-1);
  });
  const makeHandModel=(item,side,name)=>createHeldModel(character,assets,item,side,name);
  const disposeHand=disposeHeldModel;
  function clearHeld(){disposeHand(held);held=null;}
  function clearEquipped(){disposeHand(equipped);equipped=null;equippedSlot=-1;walk.setCarrying(false);}
  function syncEquip(acquired=null){
    const item=enabled&&!pending&&!toss&&equipWanted?slots[selected]:null;
    if(item&&equippedSlot===selected&&equipped){disposeHand(acquired);return;}
    clearEquipped();
    if(!item){disposeHand(acquired);return;}
    const name="equipped item: "+item.kind;
    equipped=acquired?attachHeldModel(character,acquired,item,"R",name):makeHandModel(item,"R",name);
    equippedSlot=selected;popTime=0;
    if(item.kind==="pot"){setGripScale(B,equipped,item);posePotCarry(character,equipped,walk,potLift);popTime=.22;}
    else setGripScale(B,equipped,item,.12);
    walk.setCarrying(item.kind);hotbar.pop(selected);
  }
  function cancel(message,resetRig=true){
    const acquired=pending?.grabbed?held:null;
    if(acquired)held=null;else clearHeld();
    if(!acquired)potLift=null;
    pending=null;firepit.setSelected(false);if(resetRig)walk.reset();
    if(message)flash(message);setCandidate(null);refresh();syncEquip(acquired);
  }
  function setActive(on){
    if(enabled===on)return;
    enabled=on;hotbar.setActive(on);
    if(!on){potLift=null;finishDrop();clearHeld();clearEquipped();pending=null;candidate=null;outline(null);firepit.setSelected(false);}
    else {candidate=null;refresh();syncEquip();}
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
  function grab(side){
    const {item,slot}=pending;
    if(slots[slot]||!viewport.takeCollectible(item))return;
    slots[slot]={kind:item.kind,color:item.color?.toHexString(),scale:[...item.scale],record:item};
    if(slot===4)lastPocket=selected<4?selected:lastPocket;
    selected=slot;equipWanted=true;pending.grabbed=true;hotbar.render();
    held=makeHandModel(slots[slot],side,"pickup in hand");
    if(item.kind==="pot"){beginPotLift(item.matrix);walk.setCarrying("pot");posePotCarry(character,held,walk,potLift);}
    flash(itemTitle(item.kind)+" collected");outline(null);
  }
  function dropPotAtFeet(){
    const B=BABYLON,point=root.position.add(new B.Vector3(-Math.sin(root.rotation.y)*.50,0,-Math.cos(root.rotation.y)*.50));
    const radius=firepit.campfire.radius+.24;
    if(Math.hypot(point.x,point.z)<radius){
      const length=Math.hypot(root.position.x,root.position.z)||1;
      point.set(root.position.x/length*radius,root.position.y,root.position.z/length*radius);
      if(Math.hypot(point.x,point.z)<.01)point.x=radius;
    }
    startDrop(4,point,false);
  }
  function drop(index,screenX,screenY,feed=false){
    const item=slots[index];
    if(!enabled||pending||toss||!item||item.record.active)return;
    if(slots[4]&&index!==4){flash("Set the pot down first");return;}
    const camp=firepit.campfire,point=feed?camp.root.position:viewport.groundAt(screenX,screenY);
    const intoPit=(item.kind==="stick"||item.kind==="pot")&&(feed||firepit.hit(screenX,screenY)||point&&Math.hypot(point.x,point.z)<camp.radius);
    if(intoPit&&!feed){approachPit(item.kind==="pot"?"placePot":"feed",index);return;}
    if(!point){flash("Aim at the ground");return;}
    const reach=Math.hypot(point.x-root.position.x,point.z-root.position.z);
    if(!intoPit&&reach>4.5){flash("Too far away");return;}
    if(!intoPit&&item.kind==="pot"&&reach>.60){pending={potDrop:true,point,index};release();setCandidate(null);return;}
    startDrop(index,point,intoPit);
  }
  function startDrop(index,point,intoPit){
    const item=slots[index],camp=firepit.campfire;
    if(!item)return;
    const direction=point.subtract(root.position);direction.y=0;
    const reach=direction.length(),d=Math.hypot(point.x,point.z),radius=camp.radius+.10;
    if(!intoPit&&d<radius){flash("Choose clear ground");return;}
    const front=new B.Vector3(-Math.sin(root.rotation.y),0,-Math.cos(root.rotation.y));
    const alignment=reach>.03?B.Vector3.Dot(front,direction.scale(1/reach)):1;
    const pot=item.kind==="pot";
    const style=pot||reach<.50&&alignment>-.30?"place":alignment<-.52&&reach<2.0?"behind":reach<1.65?"underhand":"overhand";
    const placement=intoPit?(pot?camp.nextPot(root.rotation.y):camp.nextFuel()):item.record.prepareDrop(point.x,point.z,pot?root.rotation.y:Math.atan2(direction.x,direction.z));
    if(!placement){flash(pot?"Firepit already has a pot":"Firepit full · 5/5");return;}
    let mesh;
    if(equipped&&equippedSlot===index){mesh=equipped;equipped=null;equippedSlot=-1;setGripScale(B,mesh,item);}
    else{clearEquipped();mesh=makeHandModel(item,"R","dropping item");}
    mesh.name="dropping item: "+item.kind;
    toss={item,index,placement,mesh,style,reach,point,time:0,released:false,intoPit,pot};
    slots[index]=null;if(selected===index)equipWanted=false;
    if(pot){potLift=null;selected=queuedSelect??lastPocket;equipWanted=queuedSelect!==null&&!!slots[selected];queuedSelect=null;}
    hotbar.render();walk.setCarrying(item.kind);setCandidate(null);firepit.setSelected(intoPit);
  }
  function releaseDrop(){
    const s=toss;if(s.pot){posePotCarry(character,s.mesh,walk);if(s.intoPit)s.placement=firepit.campfire.nextPot(root.rotation.y)||s.placement;}
    character.rig.skeleton.computeAbsoluteMatrices();
    const world=s.mesh.computeWorldMatrix(true).clone();
    const scale=new B.Vector3(),startQ=new B.Quaternion(),start=new B.Vector3();
    world.decompose(scale,startQ,start);
    s.mesh.parent=null;s.mesh.position.copyFrom(start);s.mesh.rotationQuaternion=startQ.clone();
    const startScale=scale.clone();s.mesh.scaling.copyFrom(startScale);
    const endQ=new B.Quaternion(),end=new B.Vector3(),endScale=new B.Vector3();
    s.placement.matrix.decompose(endScale,endQ,end);
    Object.assign(s,{released:true,start,startQ,startScale,end,endQ,endScale});
    walk.setCarrying(false);
  }
  function finishDrop(){
    if(!toss)return;
    const s=toss;toss=null;
    // Even if the player changes view mid-toss, the world receives the same item.
    const dropped=s.intoPit?(s.pot?firepit.campfire.placePot(s.item,s.placement):firepit.campfire.addFuel(s.placement,s.item)):viewport.dropCollectible(s.item.record,s.placement);
    if(dropped&&s.pot&&!s.intoPit&&enabled)surfaceEffects?.potImpact(s.placement.x,s.placement.z);
    if(!dropped){slots[s.index]=s.item;if(s.pot){selected=4;equipWanted=true;}hotbar.render();}
    disposeHand(s.mesh);firepit.setSelected(false);setCandidate(null);
    if(enabled){refresh();syncEquip();flash(dropped?s.intoPit?(s.pot?"Pot placed":firepit.campfire.fuelCount===3?"Fire ready · Tap to light":`Stick added · ${firepit.campfire.fuelCount}/5`):itemTitle(s.item.kind)+" dropped":"Could not drop item");}
  }
  function updateDrop(dt,direction){
    const s=toss;
    walk.update(dt,s.pot&&s.intoPit&&!s.released?B.Vector3.Zero():direction);
    if(!s.motion){
      const end=s.placement.matrix.getTranslation();
      s.motion=s.style==="place"?createPickupAction(character,{kind:s.item.kind,x:s.point.x,y:end.y+.04,z:s.point.z},releaseDrop,"R"):
        createThrowAction(character,s.style,releaseDrop,s.point);
    }
    if(!s.motionDone){
      s.motionDone=s.motion.update(dt,walk);
      if(s.motionDone&&!s.released)releaseDrop();
    }
    if(!s.released){if(s.pot)posePotCarry(character,s.mesh,walk);return true;}
    s.time+=dt;
    const duration=s.style==="place"?.18:Math.min(.95,.28+s.reach*.16);
    const t=Math.min(1,s.time/duration);
    s.mesh.position.copyFrom(B.Vector3.Lerp(s.start,s.end,t));
    const arc=s.style==="place"?.025:s.style==="behind"?.52:s.style==="underhand"?.30:.65;
    s.mesh.position.y+=arc*4*t*(1-t);
    s.mesh.scaling.copyFrom(B.Vector3.Lerp(s.startScale,s.endScale,t));
    // One brief wobble, scaled by throw distance and mass; the shortest
    // quaternion path restores the real ground orientation without full spins.
    const profile={stick:.42,mushroom:.24,stone:.14,pot:0},amount=s.style==="place"?0:profile[s.item.kind]*Math.min(1,s.reach/2);
    const tumble=B.Quaternion.RotationAxis(B.Axis.Z,Math.sin(Math.PI*t)*amount);
    s.mesh.rotationQuaternion=B.Quaternion.Slerp(s.startQ,s.endQ,s.style==="place"?t:Math.min(1,t*.8+t*t*.2)).multiply(tumble);
    if(t>=1&&s.motionDone)finishDrop();
    return true;
  }
  function liftPot(){
    const camp=firepit.campfire,mesh=camp.cooking.mesh;
    const world=mesh.computeWorldMatrix(true).clone();
    const item=camp.takePot();if(!item)return;
    lastPocket=selected;slots[4]=item;selected=4;equipWanted=true;pending.grabbed=true;
    beginPotLift(world);
    held=makeHandModel(item,"R","pickup in hand");
    walk.setCarrying("pot");posePotCarry(character,held,walk,potLift);
    hotbar.render();flash("Pot recovered");
  }
  function advancePit(dt){
    const p=pending,camp=firepit.campfire,d=Math.hypot(root.position.x,root.position.z);
    const direction=new B.Vector3(-root.position.x,0,-root.position.z);
    if(p.pit==="takePot"){
      // Approach the nearest edge, face the vessel and reach with both hands.
      // The existing reach action hands the actual pot to the carry pose.
      if(p.action){
        walk.update(dt,B.Vector3.Zero());
        if(p.action.update(dt,walk))cancel(p.grabbed?null:"Move closer to the pot",false);
        return true;
      }
      if(!camp.potItem){cancel(null,false);return true;}
      if(d>.87){walk.update(dt,direction.normalize().scale(d>2.2?1:d>1.65?.58:.23));return true;}
      const delta=angleDelta(root.rotation.y,Math.atan2(-direction.x,-direction.z));
      if(Math.abs(delta)>.65){walk.update(dt,direction.normalize().scale(.30),true);return true;}
      walk.update(dt,B.Vector3.Zero());
      const target=camp.cooking.mesh.getAbsolutePosition(),edge=direction.normalize().scale(-.40);
      const reach={kind:"pot",x:target.x+edge.x,y:target.y+.075,z:target.z+edge.z};
      p.action=createPickupAction(character,reach,liftPot,"R");
      return true;
    }
    if(d>1.25){
      walk.update(dt,direction.normalize().scale(d>2.2?1:d>1.65?.58:.25));return true;
    }
    if(p.pit==="placePot"){
      const delta=angleDelta(root.rotation.y,Math.atan2(-direction.x,-direction.z));
      if(d>.08&&Math.abs(delta)>.18){walk.update(dt,direction.normalize().scale(.35),true);return true;}
    }
    walk.update(dt,B.Vector3.Zero());
    pending=null;firepit.setSelected(false);
    if(p.pit==="feed"||p.pit==="placePot"){drop(p.index,0,0,true);return true;}
    if(p.pit==="light"){camp.light();return true;}
    const slot=emptySlot(),item=slot>=0?camp.takeFuel():null;
    if(item){slots[slot]=item;selected=slot;equipWanted=true;hotbar.render();syncEquip();flash("Stick recovered");}
    return true;
  }
  function advance(dt,manual){
    if(toss)return updateDrop(dt,manual);
    if(!pending)return false;
    if(pending.pit)return advancePit(dt);
    if(pending.potDrop){const p=pending,dir=p.point.subtract(root.position);dir.y=0;if(dir.length()>.52){walk.update(dt,dir.normalize().scale(.35));return true;}pending=null;startDrop(p.index,p.point,false);return true;}
    const item=pending.item,d=distance(item);
    if(!pending.action&&manual.lengthSquared()>.01&&d>1.1){cancel(null,false);walk.update(dt,manual);return true;}
    if(!item.active&&!pending.grabbed){cancel("Item no longer available",false);return true;}
    const direction=new B.Vector3(item.x-root.position.x,0,item.z-root.position.z);
    const delta=angleDelta(root.rotation.y,Math.atan2(-direction.x,-direction.z));
    // Run when there's room, ease into a reach while still stepping. Manual
    // movement always wins once the crouch begins; the hand keeps tracking.
    let move=manual,faceOnly=false;
    if(manual.lengthSquared()<.01&&!pending.grabbed){
      if(d>.34)move=direction.normalize().scale(d>1.9?1:d>1.25?.73:d>.85?.44:.20);
      else if(Math.abs(delta)>.95&&d>.08){move=direction.normalize().scale(.35);faceOnly=true;}
    }
    walk.update(dt,move,faceOnly);
    if(!pending.action&&distance(item)<.92)pending.action=createPickupAction(character,item,grab);
    if(pending.action&&pending.action.update(dt,walk))cancel(pending.grabbed?null:"Move a little closer",false);
    return true;
  }
  function update(dt){
    if(!enabled)return;
    hotbar.update(dt);
    if(slots[4]){
      const mesh=equippedSlot===4?equipped:held;
      if(potLift){potLift.age+=dt;const t=Math.min(1,potLift.age/.26);potLift.weight=t*t*(3-2*t);if(t>=1)potLift=null;}
      if(mesh)posePotCarry(character,mesh,walk,potLift);
    }
    if(equipped&&popTime<.22){
      popTime=Math.min(.22,popTime+dt);
      const t=popTime/.22,q=t-1;
      // Small, damped overshoot, pivoted around the actual grasp.
      const scale=.12+.88*(1+2.15*q*q*q+1.15*q*q);
      setGripScale(B,equipped,slots[equippedSlot],scale);
    }
    if(!pending&&!toss){check+=dt;if(check>=.10){check=0;refresh();}}
  }
  hotbar.render();
  return {setActive,advance,update,cancel:(resetRig=true)=>{hotbar.clearDrag();finishDrop();if(pending)cancel(null,resetRig);},interruptApproach:()=>{if(pending&&!pending.action&&(pending.pit||pending.potDrop||distance(pending.item)>.92))cancel(null,false);},busy};
}
