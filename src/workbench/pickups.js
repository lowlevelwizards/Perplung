import { groundTransferPlacement, createTransferExtras, releaseTransferGroup, poseTransferGroup, disposeTransferGroup } from "../character/transfer-view.js";
import { createEatingPresenter } from "../character/eating.js";
import { consuming } from "../game/actions.js";
import { dropAvailability, pendingDrops, foodContents } from "../game/campfire-state.js";
import { slotItems, pocketSlot, pileTarget } from "../game/items.js";
import { angleDelta } from "../math.js";
import { bindHotbar, itemTitle } from "./hotbar.js";
import { createThrowAction } from "../character/throw.js";
import { createPickupAction } from "../character/pickup.js";
import { attachHeldModel, createHeldModel, disposeHeldModel, posePotCarry, setGripScale } from "../character/held.js";

export function bindPickups(viewport,character,walk,release,assets,firepit,surfaceEffects,client,foodEffects){
  const B=BABYLON,root=character.root,slots=Array(5).fill(null),counts=Array(5).fill(0);
  let inventoryRevision=-1;
  let queuedSelect=null,potLift=null,waiting=false;
  let selected=0,enabled=false,candidate=null,pending=null,held=null,check=0;
  let equipWanted=false,equipped=null,equippedSlot=-1,equippedItemId=null,popTime=0,toss=null;
  const range=.64,approachRange=4.5,views=new Map();
  function itemView(id){
    if(!id)return null;
    if(!views.has(id)){
      const record=viewport.getRecord(id),item=client.world().items[id];
      if(!record||!item)return null;
      views.set(id,{id,kind:item.kind,color:item.kind==="mushroom"?assets.mushroom.colorFor(id):item.color,scale:item.scale,cooked:!!item.cooked,record});
    }
    const view=views.get(id);view.cooked=!!client.world().items[id].cooked;return view;
  }
  function syncInventory(){
    const p=client.player();let changed=selected!==p.selected||equipWanted!==p.equipped;
    selected=p.selected;equipWanted=p.equipped;
    for(let i=0;i<5;i++){const item=itemView(p.slots[i]);if(slots[i]!==item){changed=true;slots[i]=item;}}
    if(inventoryRevision!==client.world().itemRevision){
      inventoryRevision=client.world().itemRevision;
      for(let i=0;i<5;i++){const count=slotItems(client.world(),p,i).length;if(counts[i]!==count){changed=true;counts[i]=count;}}
    }
    return changed;
  }
  function command(cmd,done){
    // Local authority replies synchronously; online authority replies after its
    // committed patch. Both drive the SAME UI and action callbacks.
    const finish=result=>{
      waiting=false;syncInventory();viewport.syncWorld(client.world());firepit.campfire.syncState();hotbar.render();
      if(enabled)done?.(result);
    };
    const result=client.command(cmd);
    if(result?.then){
      waiting=true;result.then(finish,()=>finish({ok:false,reason:"Connection interrupted"}));
    }else finish(result);
  }
  syncInventory();
  const outlines=Object.fromEntries(Object.entries(assets).map(([kind,asset])=>[kind,viewport.outlines.proxy(asset.mesh,"selected "+kind)]));
  const mushroomOutlines=assets.mushroom.variants.map((v,i)=>i===0?outlines.mushroom:viewport.outlines.proxy(v.mesh,"selected mushroom "+i));
  const outlineFor=item=>item.kind==="mushroom"?mushroomOutlines[assets.mushroom.profileIndex(item.id)]:outlines[item.kind];
  let outlined=null;
  function outline(item){
    if(outlined===item)return;
    if(outlined)outlineFor(outlined).hide();
    outlined=item;
    if(item)outlineFor(item).show(item.displayMatrix??item.matrix);
  }
  const eating=createEatingPresenter(character,assets,itemView,foodEffects);
  const isEating=()=>consuming(client.player().foodAction,client.world().tick);
  let wasEating=false;
  const busy=()=>waiting||!!pending||!!toss||!!client.player().transfer||isEating();
  const hotbar=bindHotbar({
    state:()=>({slots,counts,selected,equipWanted,enabled,busy:busy()}),
    onSelect:selectSlot,onDrop:(i,x,y,all)=>drop(i,x,y,false,all),onPickup:all=>begin(null,all),onEat:()=>{
      if(!busy()&&equipWanted&&slots[selected]?.cooked)command({type:"eatMushroom",id:slots[selected].id},r=>{if(r.ok){syncEquip();flash("A warm roasted mushroom!");}else flash(r.reason);});
    },
    onHover:previewDrop
  });
  const activeHand=()=>slots[4]??(equipWanted?slots[selected]:null);
  const modes={fuel:"feed",pot:"placePot",roast:"food",soup:"food"};
  function pitIntent(item,potTarget=false){
    const w=client.world(),camp=w.campfire,reserved=pendingDrops(w);
    if(item){
      const a=dropAvailability(camp,item,reserved);
      return a.ok?{mode:modes[a.destination],ready:false}:null;
    }
    const canTakePot=camp.potId&&!foodContents(camp)&&!reserved.some(t=>t.destination==="soup");
    if(camp.potId){
      if(camp.servings)return {mode:"serveSoup",ready:true};
      if(camp.ingredients===3&&camp.lit&&!camp.stirUntil)return {mode:"stirSoup",ready:true};
      if(canTakePot&&potTarget)return {mode:"takePot",ready:false};
    }
    if(!camp.lit&&camp.fuel.length>=3)return {mode:"light",ready:true};
    if(!camp.lit&&camp.fuel.length>0&&camp.fuel.length<3&&emptySlot(w.items[camp.fuel.at(-1).id])>=0)return {mode:"take",ready:false};
    return canTakePot?{mode:"takePot",ready:false}:null;
  }
  firepit.setActionSource(hover=>{
    if(isEating()||busy()&&!pending?.pit)return null;
    const item=hover||(pending?.pit&&["placePot","feed","food"].includes(pending.pit)?slots[pending.index]:activeHand());
    return pitIntent(item);
  });
  function selectSlot(i){
    if(busy())return;
    if(slots[4]){queuedSelect=i===4?null:i;dropPotAtFeet();return;}
    if(i===4)return;
    command({type:"select",slot:i},r=>{if(r.ok)syncEquip();else flash(r.reason);});
  }
  function emptySlot(item){return pocketSlot(client.world(),client.player(),client.world().items[item?.id]??item);}
  let landingMarker=null;
  function previewDrop(item,x,y,all=false){
    const pit=!!item&&firepit.hit(x,y);
    firepit.setHover(pit?item:null);
    const target=item&&!pit?viewport.groundAt(x,y):null;
    const valid=target&&Math.hypot(target.x-root.position.x,target.z-root.position.z)<=4.5&&Math.hypot(target.x,target.z)>firepit.campfire.radius+.10;
    if(!valid){landingMarker?.setEnabled(false);return;}
    if(!landingMarker){
      landingMarker=B.MeshBuilder.CreateTorus("projected drop circle",{diameter:.43,thickness:.014,tessellation:32},viewport.scene);
      const material=new B.StandardMaterial("drop circle white",viewport.scene);material.emissiveColor=B.Color3.White();material.disableLighting=true;landingMarker.material=material;landingMarker.isPickable=false;
    }
    const p=pileTarget(client.world(),client.world().items[item.id],target).point;
    landingMarker.position.set(p.x,viewport.surfaceAt(p.x,p.z).y+.025,p.z);
    landingMarker.scaling.setAll(all?1.45:1);landingMarker.setEnabled(true);
  }
  function distance(item){return Math.hypot(item.x-root.position.x,item.z-root.position.z);}
  const flash=hotbar.flash;
  function setCandidate(item){
    candidate=item;outline(item&&item.active&&enabled?item:null);
    hotbar.candidate(item?itemView(item.id):null,{enabled,busy:busy(),toss:!!toss,full:item?.kind!=="pot"&&emptySlot(item)<0});
  }
  function refresh(){
    let nearest=null,best=range;
    for(const item of viewport.getCollectibles()){
      if(!item.active)continue;
      const d=distance(item);if(d<best){best=d;nearest=item;}
    }
    if(nearest!==candidate)setCandidate(nearest);

  }
  function begin(item=null,all=false){
    if(!enabled||busy())return;
    if(!item){refresh();item=candidate;}
    if(!item?.active)return;
    if(slots[4]){flash("Set the pot down first");return;}
    const slot=item.kind==="pot"?4:emptySlot(item);
    if(slot<0){flash("Hotbar full");return;}
    const d=distance(item);
    if(d>approachRange){flash("Move closer");return;}
    pending={item,slot,all,grabbed:false};
    clearEquipped();setCandidate(item);
  }
  viewport.onTap((x,y,all)=>{
    if(!enabled||busy())return false;
    const item=viewport.pickCollectible(x,y);
    if(!item)return false;
    begin(item,all);return true;
  });
  function approachPit(mode,index=selected){
    const camp=firepit.campfire;
    if(["placePot","feed","food"].includes(mode)){
      const w=client.world(),available=dropAvailability(w.campfire,slots[index],pendingDrops(w));
      if(!available.ok){flash(available.reason);return;}
    }else if(pitIntent(null,mode==="takePot")?.mode!==mode){return;}
    if(Math.hypot(root.position.x,root.position.z)>approachRange+camp.radius){flash("Move closer to the firepit");return;}
    pending={pit:mode,index};
    release();setCandidate(null);firepit.setSelected(true);
  }
  firepit.onInteract((x,y)=>{
    if(!enabled)return false;
    if(busy())return true;
    const intent=pitIntent(activeHand(),firepit.potHit(x,y));
    if(!intent)return false;
    approachPit(intent.mode,intent.mode==="takePot"||intent.mode==="placePot"?4:selected);return true;
  });
  window.addEventListener("keydown",e=>{
    if(!enabled||["INPUT","SELECT","BUTTON"].includes(e.target.tagName))return;
    if(e.code==="KeyE"){e.preventDefault();begin();}
    if(/^Digit[1-4]$/.test(e.code))selectSlot(Number(e.code.slice(-1))-1);
  });
  const makeHandModel=(item,side,name)=>createHeldModel(character,assets,item,side,name);
  const disposeHand=disposeHeldModel;
  function clearHeld(){disposeHand(held);held=null;}
  function clearEquipped(){disposeHand(equipped);equipped=null;equippedSlot=-1;equippedItemId=null;walk.setCarrying(false);}
  function syncEquip(acquired=null){
    const item=enabled&&!pending&&!toss&&!isEating()&&equipWanted?slots[selected]:null;
    if(item&&equippedSlot===selected&&equipped&&equippedItemId===item.id){disposeHand(acquired);return;}
    clearEquipped();
    if(!item){disposeHand(acquired);return;}
    const name="equipped item: "+item.kind;
    equipped=acquired?attachHeldModel(character,acquired,item,"R",name):makeHandModel(item,"R",name);
    equippedSlot=selected;equippedItemId=item.id;popTime=0;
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
    if(!on){eating.clear();potLift=null;finishDrop();clearHeld();clearEquipped();pending=null;candidate=null;outline(null);firepit.setSelected(false);}
    else {syncInventory();hotbar.render();candidate=null;refresh();syncEquip();}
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
    const action=pending,{item}=action;
    // A predicted contact can lead the host by a few frames. Wait briefly
    // for its real position rather than firing an invalid pickup command.
    const confirmed=client.confirmedPose?.();
    if(confirmed&&distance(item)<.85&&Math.hypot(item.x-confirmed.x,item.z-confirmed.z)>.72){
      action.readySide=side;action.readyAge??=0;return;
    }
    action.readySide=null;action.requesting=true;
    command({type:"pickup",id:item.id,all:action.all===true},result=>{
      if(pending!==action){syncEquip();return;}
      action.requesting=false;
      if(!result.ok){flash(result.reason);return;}
      const slot=result.slot;action.grabbed=true;
      if(!slots[slot])return;
      held=makeHandModel(slots[slot],side,"pickup in hand");
      if(item.kind==="pot"){beginPotLift(item.matrix);walk.setCarrying("pot");posePotCarry(character,held,walk,potLift);}
      flash(itemTitle(item.kind,item.cooked)+" collected");outline(null);
    });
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
  function drop(index,screenX,screenY,feed=false,all=false){
    const item=slots[index];
    if(!enabled||busy()||!item||item.record.active)return;
    if(slots[4]&&index!==4){flash("Set the pot down first");return;}
    const camp=firepit.campfire,point=feed?camp.root.position:viewport.groundAt(screenX,screenY);
    const intoPit=(["stick","pot","mushroom"].includes(item.kind))&&(feed||firepit.hit(screenX,screenY)||point&&Math.hypot(point.x,point.z)<camp.radius);
    if(intoPit&&!feed){approachPit(item.kind==="pot"?"placePot":item.kind==="mushroom"?"food":"feed",index);return;}
    if(!point){flash("Aim at the ground");return;}
    const reach=Math.hypot(point.x-root.position.x,point.z-root.position.z);
    if(!intoPit&&reach>4.5){flash("Too far away");return;}
    if(!intoPit&&item.kind==="pot"&&reach>.60){pending={potDrop:true,point,index};release();setCandidate(null);return;}
    startDrop(index,point,intoPit,all);
  }
  function startDrop(index,point,intoPit,all=false){
    const item=slots[index],camp=firepit.campfire;
    if(!item)return;
    command({type:"drop",id:item.id,slot:index,point:{x:point.x,z:point.z},pitId:intoPit?camp.id:null,nextSlot:queuedSelect,all:!intoPit&&all},result=>{
    if(!result.ok){flash(result.reason);queuedSelect=null;return;}
    if(!client.player().transfer){clearEquipped();syncEquip();return;}
    const transfer=result.transfer,{style,reach,yaw}=transfer,pot=item.kind==="pot";
    const placement=intoPit?camp.nextDrop(item,transfer):groundTransferPlacement(item,transfer);
    point=new B.Vector3(transfer.point.x,0,transfer.point.z);
    if(!placement){flash("Waiting for placement");return;}
    let mesh;
    if(equipped&&equippedSlot===index){mesh=equipped;equipped=null;equippedSlot=-1;equippedItemId=null;setGripScale(B,mesh,item);}
    else{clearEquipped();mesh=makeHandModel(item,"R","dropping item");}
    mesh.name="dropping item: "+item.kind;
    toss={item,index,placement,mesh,extras:createTransferExtras(character,assets,transfer,itemView),style,reach,point,time:0,released:false,intoPit,pot,transfer};
    if(pot){potLift=null;queuedSelect=null;}
    hotbar.render();walk.setCarrying(item.kind);setCandidate(null);firepit.setSelected(intoPit);
    });
  }
  function releaseDrop(){
    const s=toss;if(s.pot){posePotCarry(character,s.mesh,walk);if(s.intoPit)s.placement=firepit.campfire.nextPot(s.transfer.yaw)||s.placement;}
    character.rig.skeleton.computeAbsoluteMatrices();
    releaseTransferGroup(s);
    walk.setCarrying(false);
  }
  function finishDrop(){
    if(!toss)return;
    const s=toss;toss=null;
    // Only the authority finishes transfers. Hiding the preview cannot move
    // or duplicate an item. Its confirmed result drives the local effects.
    const loc=client.world().items[s.item.id].location;
    const done=loc.type!=="transfer",dropped=done&&loc.type!=="inventory";
    syncInventory();viewport.syncWorld(client.world());firepit.campfire.syncState();
    if(dropped&&s.pot&&!s.intoPit&&enabled)surfaceEffects?.potImpact(s.placement.x,s.placement.z);
    disposeTransferGroup(s);firepit.setSelected(false);setCandidate(null);hotbar.render();
    if(enabled){
      refresh();syncEquip();
      if(done){
        const camp=firepit.campfire,destination=s.transfer.destination;
        const message=!dropped?"Could not drop item":!s.intoPit?itemTitle(s.item.kind,s.item.cooked)+" dropped":
          destination==="roast"?"Roasting mushroom…":destination==="soup"?(camp.ingredients===3?"3/3 · Ready to stir":`Mushroom added · ${camp.ingredients}/3`):
          s.pot?"Pot placed":camp.fuelCount===3?"Fire ready · Tap to light":`Stick added · ${camp.fuelCount}/5`;
        flash(message);
      }
    }
  }
  function updateDrop(dt,direction){
    const s=toss;
    walk.update(dt,s.pot&&s.intoPit&&!s.released?B.Vector3.Zero():direction);
    if(!client.player().transfer){finishDrop();return true;}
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
    const t=poseTransferGroup(s,s.time);
    if(t>=1&&s.motionDone&&!client.player().transfer)finishDrop();
    return true;
  }
  function liftPot(){
    const camp=firepit.campfire,mesh=camp.cooking.mesh;
    const world=mesh.computeWorldMatrix(true).clone();
    const action=pending;action.requesting=true;
    command({type:"takePot",pitId:camp.id},result=>{
      if(pending!==action){syncEquip();return;}
      action.requesting=false;if(!result.ok){flash(result.reason);return;}
      const item=slots[4];if(!item)return;action.grabbed=true;
      beginPotLift(world);
      held=makeHandModel(item,"R","pickup in hand");
      walk.setCarrying("pot");posePotCarry(character,held,walk,potLift);
      hotbar.render();flash("Pot recovered");
    });
  }
  function advancePit(dt){
    const p=pending,camp=firepit.campfire,d=Math.hypot(root.position.x,root.position.z);
    const direction=new B.Vector3(-root.position.x,0,-root.position.z);
    if(p.pit==="takePot"){
      // Approach the nearest edge, face the vessel and reach with both hands.
      // The existing reach action hands the actual pot to the carry pose.
      if(p.action){
        walk.update(dt,B.Vector3.Zero());
        if(p.action.update(dt,walk)&&!p.requesting)cancel(p.grabbed?null:"Move closer to the pot",false);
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
    if(p.pit==="placePot"||p.pit==="stirSoup"||p.pit==="serveSoup"){
      const delta=angleDelta(root.rotation.y,Math.atan2(-direction.x,-direction.z));
      if(d>.08&&Math.abs(delta)>.18){walk.update(dt,direction.normalize().scale(.35),true);return true;}
    }
    const confirmed=client.confirmedPose?.();
    if(confirmed){
      const cd=Math.hypot(confirmed.x,confirmed.z);
      const facing=cd<.08||Math.abs(angleDelta(confirmed.yaw,Math.atan2(confirmed.x,confirmed.z)))<.28;
      if(cd>1.35||p.pit==="placePot"&&!facing){
        p.confirmAge=(p.confirmAge??0)+dt;
        if(p.confirmAge>.65){cancel("Move closer to the firepit",false);walk.update(dt,B.Vector3.Zero());return true;}
        walk.update(dt,B.Vector3.Zero());return true;
      }
    }
    walk.update(dt,B.Vector3.Zero());
    pending=null;firepit.setSelected(false);
    if(p.pit==="feed"||p.pit==="placePot"||p.pit==="food"){drop(p.index,0,0,true);return true;}
    if(p.pit==="stirSoup"||p.pit==="serveSoup"){
      command({type:p.pit,pitId:camp.id},r=>{if(!r.ok)flash(r.reason);else flash(p.pit==="stirSoup"?"Stirring mushroom soup…":`Enjoyed soup · ${r.servings} left`);});
      return true;
    }
    if(p.pit==="light"){command({type:"light",pitId:camp.id},r=>{if(!r.ok)flash(r.reason);});return true;}
    command({type:"takeFuel",pitId:camp.id},result=>{if(result.ok){syncEquip();flash("Stick recovered");}else flash(result.reason);});
    return true;
  }
  function advance(dt,manual){
    if(toss)return updateDrop(dt,manual);
    if(!pending)return false;
    if(pending.pit)return advancePit(dt);
    if(pending.potDrop){const p=pending,dir=p.point.subtract(root.position);dir.y=0;if(dir.length()>.52){walk.update(dt,dir.normalize().scale(.35));return true;}pending=null;startDrop(p.index,p.point,false);return true;}
    const item=pending.item,d=distance(item);
    if(!pending.action&&manual.lengthSquared()>.01&&d>1.1){cancel(null,false);walk.update(dt,manual);return true;}
    if(!item.active&&!pending.grabbed&&!pending.requesting){cancel("Item no longer available",false);return true;}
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
    if(pending.readySide){
      pending.readyAge+=dt;
      if(pending.readyAge>.6){cancel("Move a little closer",false);return true;}
      grab(pending.readySide);
    }
    if(!pending.action&&distance(item)<.92)pending.action=createPickupAction(character,item,grab);
    if(pending.action&&pending.action.update(dt,walk)&&!pending.requesting&&!pending.readySide)cancel(pending.grabbed?null:"Move a little closer",false);
    return true;
  }
  function update(dt){
    if(!enabled)return;
    if(outlined?.active)outlineFor(outlined).show(outlined.displayMatrix??outlined.matrix);
    const changed=syncInventory();hotbar.update(dt);
    if(changed){hotbar.render();if(!pending&&!toss&&!waiting)syncEquip();}
    if(slots[4]){
      const mesh=equippedSlot===4?equipped:held;
      if(potLift){potLift.age+=dt;const t=Math.min(1,potLift.age/.26);potLift.weight=t*t*(3-2*t);if(t>=1)potLift=null;}
      if(mesh)posePotCarry(character,mesh,walk,potLift);
    }
    if(equipped&&slots[equippedSlot]&&popTime<.22){
      popTime=Math.min(.22,popTime+dt);
      const t=popTime/.22,q=t-1;
      // Small, damped overshoot, pivoted around the actual grasp.
      const scale=.12+.88*(1+2.15*q*q*q+1.15*q*q);
      setGripScale(B,equipped,slots[equippedSlot],scale);
    }
    const active=isEating();
    if(active!==wasEating){wasEating=active;hotbar.render();if(!active&&!pending&&!toss)syncEquip();}
    eating.update(client.player().foodAction,client.world().tick,dt,enabled);
    if(!pending&&!toss){check+=dt;if(check>=.10){check=0;refresh();}}
  }
  hotbar.render();
  return {setActive,advance,update,beforePose:eating.restore,cancel:(resetRig=true)=>{hotbar.clearDrag();landingMarker?.setEnabled(false);finishDrop();if(pending)cancel(null,resetRig);},interruptApproach:()=>{if(pending&&!pending.action&&(pending.pit||pending.potDrop||distance(pending.item)>.92))cancel(null,false);},busy:()=>!!pending||!!toss};
}
