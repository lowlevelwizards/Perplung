import {createDowsingPresenter} from "../character/dowsing-view.js";
import {isDiscovery,dowsingItem} from "../game/dowsing.js";
import {createFishingPresenter} from "../character/fishing-view.js";
import {fishingStand,validFishingStand,bobberAt,fishingPhase} from "../game/fishing.js";
import {isFish} from "../game/catalog.js";
import {createRopeView} from "./rope-view.js";
import {ropeHoldMs,ropeDropPlan,anchorReachable} from "../game/rope.js";
import { groundRecipe,canStoreBasket,recipeBook } from "../game/crafting.js";
import { foodKind,canNourish } from "../game/vitality.js";
import { isTraversing,planHandTraversal } from "../game/motor.js";
import { createTransferView, updateTransferView, disposeTransferGroup } from "../character/transfer-view.js";
import { createEatingPresenter } from "../character/eating.js";
import { consuming, consumeTicks, throwReach, pitReach,holdGestureMs,isBasket,basketUse,basketApproach } from "../game/actions.js";
import { dropAvailability, pendingDrops, canTakeFuel, interactionFor,campfireById,allCampfires } from "../game/campfire-state.js";
import { pickupReachable,itemSurfaceNormal,itemSurfaceY,resolveItemSurface,groundSupport } from "../game/item-surfaces.js";
import { changedItemIdsSince } from "../game/item-index.js";
import { inventorySlots, pocketSlot, planItemDrop, usesHandSlot, leftSlot,rightSlot,slotCount,availableHand,canUseHands,handForSlot,heldSlots,activeSlot,pickupSlot } from "../game/items.js";
import { angleDelta } from "../math.js";
import { firepitRadius } from "../game/layout.js";
import { bindHotbar, itemTitle } from "./hotbar.js";
import {poseStaffCarry} from "../character/staff.js";
import { createPickupAction } from "../character/pickup.js";
import { itemViewLookup, attachHeldModel, createHeldModel, disposeHeldModel, posePotCarry, setGripScale, poseHeldTraversal,handSide } from "../character/held.js";

export function bindPickups(viewport,character,walk,release,assets,firepit,surfaceEffects,client,foodEffects,releaseRopeTap=null){
  const B=BABYLON,root=character.root,slots=Array(slotCount).fill(null),counts=Array(slotCount).fill(0);
  let inventoryRevision=-1,inventory=[],inventoryIds=new Set();
  let potLift=null,waiting=false,leftHeld=null,leftHeldId=null;
  let selected=0,enabled=false,candidate=null,pending=null,held=null,check=0;
  let equipWanted=false,equipped=null,equippedSlot=-1,equippedItemId=null,popTime=0,toss=null;
  let qPress=null,mouse=null,ropeHold=false;
  const ropeView=createRopeView(viewport,character,client,assets);
  const dowser=createDowsingPresenter(character);
  const fishingView=createFishingPresenter(viewport,character,assets,surfaceEffects,{ambient:true});
  const range=.64,approachRange=4.5,itemView=itemViewLookup(client.world,viewport.getRecord,assets);
  function syncInventory(){
    const p=client.player(),w=client.world();let changed=selected!==p.selected||equipWanted!==p.equipped;
    selected=p.selected;equipWanted=p.equipped;
    const slotChanged=slots.some((item,i)=>(item?.id??null)!==(p.slots[i]??null)),revisionChanged=inventoryRevision!==w.itemRevision;
    if(!slotChanged&&!revisionChanged)return changed;
    for(let i=0;i<slotCount;i++){
      const cooked=slots[i]?.cooked,burn=slots[i]?.burnUntil,fuel=slots[i]?.fuelTicks,item=itemView(p.slots[i]);
      if(slots[i]!==item||cooked!==item?.cooked||burn!==item?.burnUntil||fuel!==item?.fuelTicks){changed=true;slots[i]=item;}
    }
    const ids=revisionChanged?changedItemIdsSince(w,inventoryRevision):[];
    // Floating items, remote drops and berry regrowth may revise the whole
    // world while this player's pockets remain identical. Consult the
    // shared revision journal and only derive local inventory when relevant.
    if(inventoryRevision<0||slotChanged||ids===null||ids.some(id=>inventoryIds.has(id)||w.items[id]?.location.playerId===p.id)){
      inventory=inventorySlots(w,p);inventoryIds.clear();
      for(let i=0;i<slotCount;i++){
        const count=inventory[i].length;if(counts[i]!==count){changed=true;counts[i]=count;}
        for(const item of inventory[i])inventoryIds.add(item.id);
      }
    }
    inventoryRevision=w.itemRevision;
    return changed;
  }
  function command(cmd,done){
    // Local authority replies synchronously; online authority replies after its
    // committed patch. Both drive the SAME UI and action callbacks.
    const finish=result=>{
      waiting=false;const changed=syncInventory();viewport.syncWorld(client.world());firepit.campfire.syncState();hotbar.render();if(changed){probe.valid=false;updateCandidateOptions();}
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
  let pair=null,craftProgress=0,craftAge=0,craftBusy=false,craftDust=0,craftInterrupt=0,lightingHold=false,hintAge=9;
  const ring=document.createElement("div");ring.className="craft-progress";ring.hidden=true;ring.setAttribute("role","progressbar");ring.setAttribute("aria-label","Action progress");document.body.appendChild(ring);
  const progressPoint=new B.Vector3();
  function showProgress(progress,food=false,opacity=1){
    progressPoint.copyFrom(root.position);progressPoint.y+=1.15;
    const p=viewport.projection().project(progressPoint),canvas=viewport.engine.getRenderingCanvas().getBoundingClientRect();
    ring.hidden=false;ring.style.width=ring.style.height=food?"31px":"40px";ring.style.opacity=String(opacity);ring.style.left=Math.min(canvas.right-24,p.x+54)+"px";ring.style.top=Math.max(canvas.top+24,p.y-10)+"px";
    ring.style.setProperty("--craft",Math.max(0,Math.min(1,progress))*360+"deg");ring.style.setProperty("--action-color",food?"#8fe579":"#ffdb6b");
    ring.setAttribute("aria-valuenow",String(Math.round(progress*100)));
  }
  function hintHold(){hintAge=0;showProgress(.22);}

  function outline(item){
    if(outlined===item)return;
    if(outlined)outlineFor(outlined).hide();
    outlined=item;
    if(item)outlineFor(item).show(item.displayMatrix??item.matrix);
  }
  const eating=createEatingPresenter(character,assets,itemView,foodEffects);
  const isEating=()=>consuming(client.player().foodAction,client.world().tick);
  let wasEating=false;
  const busy=()=>craftBusy||lightingHold||ropeHold||waiting||!!pending||!!toss||!!client.player().transfer||isEating();
  const hotbar=bindHotbar({
    state:()=>({slots,counts,selected,equipWanted,enabled,canEat:canNourish(client.player().vitality,foodKind(slots[selected])),busy:busy()||isTraversing(client.motion())}),
    onSelect:selectSlot,onDrop:(i,x,y,all)=>drop(i,x,y,false,all),onPickup:all=>begin(null,all),onEat:()=>{
      if(!busy()&&!isTraversing(client.motion())&&equipWanted&&canNourish(client.player().vitality,foodKind(slots[selected])))command({type:"eatFood",id:slots[selected].id},r=>{if(r.ok){syncEquip();flash("Nourished");}else flash(r.reason);});
    },
    onHover:previewDrop
  });
  const potHeld=()=>slots[leftSlot]?.kind==="pot";
  const branchHeld=()=>slots[rightSlot]?.kind==="branch";
  const free=(count=1)=>canUseHands(client.world(),client.player(),count);
  const freeHand=(preferred="R")=>availableHand(client.world(),client.player(),preferred);
  const sideFor=(slot,item=slots[slot])=>handForSlot(client.world(),client.player(),slot,stateItem(item)??item);
  const displaySlots=()=>{
    const h=heldSlots(client.world(),client.player()),action=client.player().foodAction;
    if(isEating()&&h[action.hand??"R"]<leftSlot)h[action.hand??"R"]=-1;
    return h;
  };
  const activeIndex=()=>activeSlot(client.world(),client.player());
  const activeHand=()=>slots[activeIndex()]??null;
  const leftItem=()=>slots[displaySlots().L]??null;
  const storeHand=()=>activeHand()?.kind==="branch"?(slots[leftSlot]?.kind==="torch"&&!slots[leftSlot].burnUntil?slots[leftSlot]:null):activeHand()??(slots[leftSlot]?.kind==="torch"&&!slots[leftSlot].burnUntil?slots[leftSlot]:null);
  const itemSlot=item=>item?slots.findIndex(s=>s?.id===item.id):-1;
  const pitHand=()=>{const a=activeHand(),left=slots[leftSlot];return (!a||a.kind==="branch"||a.kind==="rod")&&(left?.kind==="torch"&&!left.burnUntil&&left.fuelTicks>0||isFish(left?.kind))?left:a;};
  function pitIntent(item,potTarget=false,view=firepit.campfire){
    const w=client.world(),camp=campfireById(w,view.id);
    if(item?.kind==="branch"||item?.kind==="rod"||item?.rope||item?.kind==="torch"&&item.burnUntil)item=null;
    if(!item&&!free())return null;
    const storeFuel=!item&&canTakeFuel(camp)&&emptySlot(w.items[camp.fuel.at(-1).id])>=0;
    const intent=interactionFor(camp,item,pendingDrops(w,camp.id),storeFuel,potTarget);
    if(intent?.mode==="takePot"&&!free(2))return null;
    if(intent?.mode==="lightTorch"&&sideFor(itemSlot(item),item)!=="L")return null;
    if((intent?.mode==="stirSoup"||intent?.mode==="serveSoup")&&!free())return null;
    return intent?.mode==="serveSoup"&&!canNourish(client.player().vitality,"soup")?null:intent;
  }
  firepit.setActionSource(hover=>{
    if(client.player().fishing||isTraversing(client.motion())||isEating()||busy()&&!pending?.pit)return null;
    const item=hover||(pending?.pit&&["placePot","feed","food","throwPit","restore"].includes(pending.pit)?slots[pending.index]:pitHand());
    return pitIntent(item??(slots[leftSlot]?.kind==="torch"&&!slots[leftSlot].burnUntil&&slots[leftSlot].fuelTicks>0?slots[leftSlot]:null));
  });
  function selectSlot(i){
    cancelQ();
    if(busy()||isTraversing(client.motion()))return;
    if(i>=leftSlot){if(slots[i])dropAtFeet(i);return;}
    command({type:"select",slot:i},r=>{if(r.ok)syncEquip();else{hotbar.blockHands();flash(r.reason);}});
  }
  function emptySlot(item){return pocketSlot(client.world(),client.player(),client.world().items[item?.id]??item,inventory);}
  const hulls=viewport.colliders;
  const stateItem=item=>client.world().items[item?.id];
  const reachable=(item,pos=client.motion().position)=>!!stateItem(item)&&pickupReachable(pos,stateItem(item),hulls);
  function dropPlan(item,point,all=false){
    if(!point||!item)return null;
    const w=client.world(),member=stateItem(item);
    if(member?.rope)return ropeDropPlan(member.rope,client.motion().position,point,hulls);
    const group=all?inventory.find(s=>s.some(i=>i.id===item.id))??[member]:[member];
    return planItemDrop(w,group.map(i=>i.id),client.motion().position,client.motion().yaw,point,hulls);
  }
  function craftTarget(item,x,y){
    if(recipeBook.some(r=>r.ingredients.includes(item.kind))){
      const hit=viewport.pickCollectible(x,y),other=stateItem(hit);
      if(other&&recipeBook.some(r=>item.kind!==other.kind&&r.ingredients.includes(item.kind)&&r.ingredients.includes(other.kind))){
        const angle=Math.atan2(root.position.z-other.z,root.position.x-other.x);
        // Show both ingredients rather than burying one inside the other.
        for(const offset of [Math.PI/2,-Math.PI/2,0,Math.PI,Math.PI/4,-Math.PI/4]){
          const a=angle+offset,q=resolveItemSurface(hulls,{x:other.x+Math.cos(a)*.23,z:other.z+Math.sin(a)*.23,supportId:other.supportId,surfaceY:other.surfaceY},item.kind);
          if(q&&q.supportId===other.supportId)return q;
        }
        return {x:other.x,z:other.z,supportId:other.supportId,surfaceY:other.surfaceY};
      }
    }
    return viewport.groundAt(x,y);
  }
  let landingMarker=null,hoverBasket=null,basketCue=null;
  function previewDrop(item,x,y,all=false){
    if(item&&(isTraversing(client.motion())||!sideFor(itemSlot(item),item))){landingMarker?.setEnabled(false);return;}
    const basket=item&&basketHit(x,y,item);
    if(hoverBasket&&!basket){hoverBasket=null;outline(!pair&&candidate?.active?candidate:null);}
    if(basket){firepit.setHover(null);hoverBasket=basket;outline(basket);outlineFor(basket).show(basket.displayMatrix??basket.matrix,false);landingMarker?.setEnabled(false);return;}
    const pit=!!item&&!item.rope&&firepit.hit(x,y);
    firepit.setHover(pit?item:null);
    const target=item&&!pit?(item.rope?viewport.throwDirectionAt(x,y,client.motion().position):craftTarget(item,x,y)):null;
    if(!target){landingMarker?.setEnabled(false);return;}
    const actor=client.motion().position,aimLength=Math.hypot(target.x-actor.x,target.z-actor.z)||1;
    const plan=item.rope?{point:{x:actor.x+(target.x-actor.x)/aimLength*.87,z:actor.z+(target.z-actor.z)/aimLength*.87,surfaceY:actor.y+.52,normal:[0,1,0],supportId:"ground"}}:dropPlan(item,target,all);
    const possibleApproach=item.kind==="pot"&&!plan&&Math.hypot(target.x-root.position.x,target.z-root.position.z)<=throwReach?resolveItemSurface(hulls,target,item.kind,true):null;
    const approach=possibleApproach&&(possibleApproach.supportId===client.motion().supportId||Math.abs(possibleApproach.surfaceY-client.motion().position.y)<=.28)?possibleApproach:null;
    const p=plan?.point??approach??target,n=p.normal??itemSurfaceNormal(hulls,p);
    if(!landingMarker){
      landingMarker=B.MeshBuilder.CreateTorus("projected drop circle",{diameter:.43,thickness:.014,tessellation:32},viewport.scene);
      const material=new B.StandardMaterial("drop circle",viewport.scene);material.disableLighting=true;landingMarker.material=material;landingMarker.isPickable=false;
    }
    landingMarker.material.emissiveColor=plan?(groundRecipe(client.world(),stateItem(item),plan.point)?new B.Color3(1,.78,.35):B.Color3.White()):approach?new B.Color3(1,.78,.35):new B.Color3(1,.25,.22);
    landingMarker.position.set(p.x,p.surfaceY+.025,p.z);
    const axis=new B.Vector3(n[2],0,-n[0]);
    landingMarker.rotationQuaternion=axis.lengthSquared()>1e-8?B.Quaternion.RotationAxis(axis,Math.acos(n[1])):B.Quaternion.Identity();
    landingMarker.scaling.setAll(all?1.45:1);landingMarker.setEnabled(true);
  }
  function distance(item){return Math.hypot(item.x-root.position.x,item.z-root.position.z);}
  const flash=hotbar.flash;
  function recipeFor(item){
    const source=stateItem(item),w=client.world();
    if(!source||source.location.type!=="ground"||!free(2))return null;
    const match=groundRecipe(w,source);
    if(!match||!match.inputs.every(i=>pickupReachable(client.motion().position,i,hulls)))return null;
    const records=match.inputs.map(i=>viewport.getRecord(i.id));
    return records.every(r=>r?.active&&r.pool?.mesh?.isEnabled())?records:null;
  }
  function setPair(records){
    if(pair&&records&&pair.every((r,i)=>r===records[i]))return;
    if(pair)for(const r of pair){outlineFor(r).hide();if(r.active)r.present(r.matrix,false);}
    if(pair)viewport.flushItems();
    pair=records;craftAge=0;craftProgress=0;
    if(pair){
      outline(null);
      for(const r of pair)viewport.stopItemSettling(r.id);
    }
  }
  function pairCenter(){
    return {x:pair.reduce((s,r)=>s+r.x,0)/pair.length,y:pair.reduce((s,r)=>s+r.surfaceY,0)/pair.length,z:pair.reduce((s,r)=>s+r.z,0)/pair.length};
  }
  function animatePair(dt){
    if(!pair||hoverBasket)return;
    if(!pair.every(r=>r.active&&reachable(r))){setPair(null);ring.hidden=true;craftBusy=false;return;}
    craftAge+=dt;const center=pairCenter();
    for(let i=0;i<pair.length;i++){
      const r=pair[i],scale=new B.Vector3(),q=new B.Quaternion(),p=new B.Vector3();
      r.matrix.decompose(scale,q,p);
      // Waiting ingredients do a gentle anticipatory hop. While held
      // they magnetize toward one another with escalating happy bounces.
      const phase=(craftAge*(craftBusy?2.4:1.12)+i*.17)%1,flight=Math.min(1,phase/(craftBusy?.80:.54)),h=4*flight*(1-flight);
      const progress=craftProgress*craftProgress*(3-2*craftProgress),pull=craftBusy?progress*.88:.065*h;
      p.x+=(center.x-p.x)*pull;p.z+=(center.z-p.z)*pull;
      p.y+=h*(craftBusy?.065+.09*progress:.047);
      scale.x*=1+.035*h;scale.z*=1+.035*h;scale.y*=1+.065*h;
      q.multiplyInPlace(B.Quaternion.RotationYawPitchRoll(Math.sin(flight*Math.PI*2)*(.06+.16*progress),0,Math.sin(flight*Math.PI)*.075));
      const m=B.Matrix.Compose(scale,q,p);r.present(m);outlineFor(r).show(m,true);
    }
    viewport.flushItems();
    if(craftBusy){
      showProgress(craftProgress);
      craftDust+=dt;if(craftProgress>.52&&craftDust>.16){craftDust=0;surfaceEffects?.craftPoof(center,5);}
    }
  }
  viewport.onHold((x,y)=>{
    if(!enabled||busy()||client.player().fishing||isTraversing(client.motion()))return null;
    const ropeTarget=ropeView.hit(x,y,true);
    if(ropeTarget){
      const interrupt=craftInterrupt;
      return {duration:ropeHoldMs,update(progress){
        if(!enabled||interrupt!==craftInterrupt||isTraversing(client.motion()))return false;
        if(!ropeHold){ropeHold=true;release();}showProgress(progress);return true;
      },complete(){ropeHold=false;ring.hidden=true;beginRopeAction(ropeTarget);},
      cancel(){ropeHold=false;ring.hidden=true;},hint(){const mount=ropeView.hit(x,y,false);if(ropeTarget.action==="untie"&&mount)beginRopeAction(mount);else hintHold();}};
    }
    if(firepit.hit(x,y)&&pitIntent(pitHand(),firepit.potHit(x,y))?.mode==="light"){
      const interrupt=craftInterrupt,fire=firepit.campfire;firepit.setSelected(true);
      return {duration:750,
        update(progress){if(!enabled||interrupt!==craftInterrupt||isTraversing(client.motion())||pitIntent(pitHand(),false,fire)?.mode!=="light")return false;
          if(!lightingHold){lightingHold=true;hintAge=9;release();}showProgress(progress);return true;},
        complete(){lightingHold=false;ring.hidden=true;approachPit("light");},
        cancel(){lightingHold=false;ring.hidden=true;firepit.setSelected(false);},
        hint:()=>{firepit.setSelected(false);hintHold();}};
    }
    const item=viewport.pickCollectible(x,y),records=recipeFor(item);
    if(!records)return null;
    const ids=records.map(r=>r.id),interrupt=craftInterrupt;
    function stop(){ring.hidden=true;craftBusy=false;craftProgress=0;setPair(null);probe.valid=false;}
    return {
      update(progress){
        if(interrupt!==craftInterrupt||!enabled||isTraversing(client.motion())||waiting||pending||toss||!records.every(r=>r.active&&reachable(r)))return false;
        if(!craftBusy){setPair(records);craftBusy=true;hintAge=9;craftAge=0;craftDust=0;release();}
        craftProgress=progress;showProgress(progress);return true;
      },
      complete(){
        const p=pairCenter();surfaceEffects?.craftPoof(p,15);
        stop();command({type:"craft",ids},r=>{if(!r.ok)flash(r.reason);else syncEquip();refresh(true);});
      },
      cancel:stop,hint:hintHold
    };
  });
  function basketHit(x,y,item){
    const basket=viewport.pickCollectible(x,y,true);
    return canStoreBasket(stateItem(basket),stateItem(item))?basket:null;
  }
  function beginStore(basket,index){
    if(!basket?.active||!enabled||busy()||isTraversing(client.motion())||!sideFor(index)||distance(basket)>approachRange||!canStoreBasket(stateItem(basket),stateItem(slots[index])))return false;
    if(index<leftSlot&&(index!==selected||!equipWanted)){command({type:"select",slot:index},r=>{if(r.ok){syncEquip();beginStore(basket,index);}});return true;}
    pending={item:basket,slot:index,hand:sideFor(index),store:true,grabbed:false};release();setCandidate(basket);return true;
  }
  function updateCandidateOptions(){
    hotbar.candidate(candidate?itemView(candidate.id):null,{enabled,busy:busy()||isTraversing(client.motion()),toss:!!toss,full:!!candidate&&((candidate.kind==="basket"||isDiscovery(candidate.kind))?!free():candidate.kind==="openBasket"?!storeHand():pickupSlot(client.world(),client.player(),stateItem(candidate),inventory)<0)});
  }
  const probe={valid:false};
  function setCandidate(item,records=undefined){
    candidate=item;probe.valid=false;
    if(!craftBusy)setPair(records===undefined?(item?recipeFor(item):null):records);
    outline(!pair&&item&&item.active&&enabled?item:null);updateCandidateOptions();
  }
  function refresh(force=false){
    const motion=client.motion(),position=motion.position,revision=client.world().itemRevision,searching=!!dowsingItem(client.world(),client.player());
    if(client.player().fishing||isTraversing(motion)){if(candidate)setCandidate(null);probe.valid=false;return;}
    // A stationary avatar and unchanged item table cannot gain a new
    // reachable item. A drop, moving float, crop, pickup or actual movement
    // invalidates the check; explicit taps can still force an exact query.
    if(!force&&probe.valid&&probe.revision===revision&&probe.rx===root.position.x&&probe.rz===root.position.z&&
       probe.x===position.x&&probe.y===position.y&&probe.z===position.z&&probe.searching===searching)return;
    let nearest=null,best=Infinity,nearestCraft=null,bestCraft=range;
    for(const item of viewport.nearbyCollectibles(root.position.x,root.position.z,basketUse.reach)){
      if(!item.active||isDiscovery(item.kind)&&!searching||item.kind==="openBasket"&&!canStoreBasket(stateItem(item),stateItem(storeHand())))continue;
      const d=distance(item);if(d>=(isBasket(item.kind)?basketUse.reach:range)||!reachable(item,position))continue;
      if(d<best){best=d;nearest=item;}
      if(!craftBusy&&d<bestCraft){const match=recipeFor(item);if(match){bestCraft=d;nearestCraft=match;}}
    }
    const basket=viewport.nearbyCollectibles(root.position.x,root.position.z,1.25).filter(r=>r.active&&r.kind==="openBasket"&&r.pool?.mesh?.isEnabled()&&distance(r)<1.25&&canStoreBasket(stateItem(r),stateItem(storeHand()))).sort((a,b)=>distance(a)-distance(b))[0]??null;
    if(basketCue!==basket){if(basketCue&&basketCue!==outlined)outlineFor(basketCue).hide();basketCue=basket;}
    if(nearest!==candidate||!craftBusy&&revision!==probe.revision)setCandidate(nearest,nearestCraft);
    else if(!craftBusy&&!pending&&!toss){setPair(nearestCraft);if(!pair)outline(nearest);}
    Object.assign(probe,{valid:probe.revision===revision,revision,searching,rx:root.position.x,rz:root.position.z,x:position.x,y:position.y,z:position.z});
  }
  function begin(item=null,all=false){
    if(isTraversing(client.motion()))return;
    if(!enabled||busy()||client.player().fishing)return;
    if(!item){refresh(true);item=candidate;}
    if(!item?.active)return;
    if(item.kind==="openBasket"){beginStore(item,itemSlot(storeHand()));return;}
    if(!free()){hotbar.blockHands();flash("Hands occupied");return;}
    const slot=item.kind==="basket"||isDiscovery(item.kind)?0:pickupSlot(client.world(),client.player(),stateItem(item),inventory);
    if(slot<0){if(usesHandSlot(stateItem(item),client.world().tick))hotbar.blockHands();flash(usesHandSlot(stateItem(item),client.world().tick)?"Hands occupied":"Hotbar full");return;}
    const d=distance(item);
    if(isDiscovery(item.kind)&&d>.85)return;
    if(d>approachRange){flash("Move closer");return;}
    const hand=item.kind==="basket"||isDiscovery(item.kind)?freeHand():sideFor(slot,item);
    pending={item,slot,hand,all,grabbed:false};
    if(equippedSlot<leftSlot&&(hand==="R"||item.kind==="pot"))clearEquipped();
    if(leftHeld&&itemSlot(leftItem())<leftSlot&&(hand==="L"||item.kind==="pot"))clearLeft();
    setCandidate(item,null);
  }
  function startCast(point){
    const rod=slots[rightSlot];if(rod?.kind!=="rod"||point?.supportId!=="water")return false;
    if(slots[leftSlot]){hotbar.blockHands();flash("Free your other hand");return true;}
    const stand=fishingStand(client.motion().position,point,hulls);
    if(!stand){flash("Find an open bank");return true;}
    viewport.waterEntryRipple?.(point.x,point.z,1,true);
    pending={fishingCast:{x:point.x,z:point.z},stand,bestDistance:Infinity,stalled:0};release();setCandidate(null);return true;
  }
  function advanceCast(dt,manual){
    const p=pending,m=client.motion(),point=p.fishingCast;
    if(manual.lengthSquared()>.01||slots[rightSlot]?.kind!=="rod"||slots[leftSlot]){cancel(null,false);walk.update(dt,manual);return true;}
    if(!validFishingStand(m.position,point,hulls)){
      const dx=p.stand.x-m.position.x,dz=p.stand.z-m.position.z,d=Math.hypot(dx,dz);
      if(d<p.bestDistance-.035){p.bestDistance=d;p.stalled=0;}else p.stalled+=dt;
      if(p.stalled>1.7||d<.09){cancel("Find an open bank",false);return true;}
      walk.update(dt,new B.Vector3(dx,0,dz).normalize().scale(d>1.7?.73:d>.7?.44:.25));return true;
    }
    const delta=new B.Vector3(point.x-m.position.x,0,point.z-m.position.z),wanted=Math.atan2(-delta.x,-delta.z);
    if(Math.abs(angleDelta(m.yaw,wanted))>.15){walk.update(dt,delta.normalize().scale(.34),true);return true;}
    walk.update(dt,B.Vector3.Zero());if(m.walking||m.step)return true;
    const id=slots[rightSlot]?.id;pending=null;
    command({type:"fishCast",id,point},r=>{if(!r.ok)flash(r.reason);syncEquip();});return true;
  }
  function reel(){
    if(!client.player().fishing)return false;
    command({type:"fishReel"},r=>{if(!r.ok&&fishingPhase(client.player().fishing,client.world().tick)!=="cast")flash(r.reason);});return true;
  }
  viewport.onTap((x,y,all)=>{
    if(!enabled||busy())return false;
    const fishing=client.player().fishing;
    if(fishing){
      const p=viewport.groundAt(x,y),b=bobberAt(fishing,client.world().tick),q=viewport.projection().project(new B.Vector3(b.x,b.y,b.z));
      if(p?.supportId==="water"||Math.hypot(q.x-x,q.y-y)<60)reel();
      return true;
    }
    const ropeTarget=ropeView.hit(x,y,false);if(ropeTarget){if(ropeTarget.action==="release"){releaseRopeTap?.();return true;}beginRopeAction(ropeTarget);return true;}
    const hand=storeHand(),basket=basketHit(x,y,hand);if(basket)return beginStore(basket,itemSlot(hand));
    const item=viewport.pickCollectible(x,y);
    if(!item)return startCast(viewport.groundAt(x,y));
    begin(item,all);return true;
  });
  function approachPit(mode,index=selected,all=false,allowReject=false){
    if(isTraversing(client.motion()))return;
    const camp=firepit.campfire;
    if(["placePot","feed","food","throwPit","restore"].includes(mode)){
      const w=client.world(),available=dropAvailability(campfireById(w,camp.id),slots[index],pendingDrops(w,camp.id));
      if(!available.ok&&!allowReject){flash(available.reason);return;}
    }else if(pitIntent(mode==="lightTorch"?slots[index]:null,mode==="takePot")?.mode!==mode){return;}
    if(Math.hypot(root.position.x-camp.root.position.x,root.position.z-camp.root.position.z)>approachRange+camp.radius){flash("Move closer to the firepit");return;}
    pending={pit:mode,pitId:camp.id,index,all,allowReject};
    release();setCandidate(null);firepit.setSelected(true);
  }
  firepit.onInteract((x,y)=>{
    if(!enabled)return false;
    if(client.player().fishing||busy())return true;
    const hand=pitHand();
    const intent=pitIntent(hand,firepit.potHit(x,y));
    if(!intent)return false;
    if(intent.mode==="light"){hintHold();return true;}
    approachPit(intent.mode,intent.mode==="takePot"||intent.mode==="placePot"?leftSlot:Math.max(0,itemSlot(hand)));return true;
  });
  // Q is another gesture for the same drop/preview owner as hotbar drag.
  // Capture the item's identity at keydown; a changed slot or interrupted
  // action must never throw the next item by accident.
  const qSlot=activeIndex;
  function cancelQ(){
    if(!qPress)return;
    qPress=null;previewDrop(null,0,0);
  }
  function qValid(){
    return qPress&&enabled&&!busy()&&!isTraversing(client.motion())&&qSlot()===qPress.index&&slots[qPress.index]?.id===qPress.id;
  }
  function aimPoint(){
    if(mouse)return mouse;
    const rect=viewport.engine.getRenderingCanvas().getBoundingClientRect();
    return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
  }
  function updateQ(dt){
    if(!qPress)return;
    if(!qValid()){cancelQ();return;}
    if(performance.now()-qPress.started<holdGestureMs)return;
    qPress.age+=dt;
    // Aiming may happen while walking or orbiting. Refresh at a bounded
    // rate; no picking work is added to ordinary movement or idle frames.
    if(qPress.age<.05)return;
    qPress.age=0;
    const p=aimPoint(),m=client.motion(),revision=viewport.projection().revision;
    const key=[p.x,p.y,revision,m.position.x,m.position.y,m.position.z,m.yaw,client.world().itemRevision].join("|");
    if(key===qPress.key&&!hoverBasket)return;
    qPress.key=key;previewDrop(slots[qPress.index],p.x,p.y);
  }
  window.addEventListener("pointermove",e=>{if(e.pointerType==="mouse")mouse={x:e.clientX,y:e.clientY};});
  window.addEventListener("pointerdown",e=>{if(e.pointerType==="mouse")mouse={x:e.clientX,y:e.clientY};cancelQ();});
  window.addEventListener("blur",cancelQ);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)cancelQ();});
  window.addEventListener("keydown",e=>{
    if(e.code==="Escape"){cancelQ();return;}
    if(!enabled||e.target.isContentEditable||["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.code==="KeyQ"){
      e.preventDefault();
      if(e.repeat||qPress||busy()||isTraversing(client.motion()))return;
      const index=qSlot(),item=slots[index];if(!item)return;
      hotbar.clearDrag();qPress={index,id:item.id,started:performance.now(),age:.05};return;
    }
    if(e.target.tagName==="BUTTON")return;
    if(e.code==="KeyE"){cancelQ();e.preventDefault();if(!reel())begin();}
    if(/^Digit[1-6]$/.test(e.code))selectSlot(Number(e.code.slice(-1))-1);
  });
  window.addEventListener("keyup",e=>{
    if(e.code!=="KeyQ"||!qPress)return;
    e.preventDefault();
    const valid=qValid(),{index,started}=qPress,p=aimPoint();
    cancelQ();if(!valid)return;
    if(performance.now()-started>=holdGestureMs)drop(index,p.x,p.y);
    else dropAtFeet(index);
  });
  const makeHandModel=(item,side,name)=>createHeldModel(character,assets,item,side,name);
  const disposeHand=disposeHeldModel;
  function clearHeld(){disposeHand(held);held=null;}
  function clearEquipped(){dowser.reset();disposeHand(equipped);equipped=null;equippedSlot=-1;equippedItemId=null;walk.setCarrying(false);}
  function clearLeft(){disposeHand(leftHeld);leftHeld=null;leftHeldId=null;walk.setLeftCarrying(null);}
  function syncLeft(acquired=null){
    const item=enabled?leftItem():null;
    if(item&&leftHeld&&leftHeldId===item.id){disposeHand(acquired);return;}
    clearLeft();
    if(!item){disposeHand(acquired);return;}
    const name=item.kind==="torch"?"left-hand torch":"left-hand item: "+item.kind;
    leftHeld=acquired?attachHeldModel(character,acquired,item,"L",name):makeHandModel(item,"L",name);
    leftHeldId=item.id;walk.setLeftCarrying(item.kind);
  }
  function syncEquip(acquired=null){
    const left=leftItem(),right=displaySlots().R,item=enabled?slots[right]:null,acquiredId=acquired?.metadata?.heldItemId;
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
    walk.setCarrying(item.kind);hotbar.pop(right);
  }
  function cancel(message,resetRig=true){
    const acquired=pending?.grabbed?held:null;
    if(acquired)held=null;else clearHeld();
    if(!acquired)potLift=null;
    pending=null;firepit.setSelected(false);if(resetRig)walk.reset();
    if(message)flash(message);setCandidate(null);refresh(true);syncEquip(acquired);
  }
  function setActive(on){
    if(enabled===on)return;
    enabled=on;cancelQ();ropeView.setActive(on);ropeHold=false;hotbar.setActive(on);
    if(!on){dowser.reset();fishingView.clear();if(basketCue)outlineFor(basketCue).hide();basketCue=null;craftBusy=false;lightingHold=false;hintAge=9;ring.hidden=true;setPair(null);eating.clear();potLift=null;finishDrop();clearHeld();clearEquipped();clearLeft();pending=null;candidate=null;outline(null);firepit.setSelected(false);}
    else {syncInventory();hotbar.render();candidate=null;refresh(true);syncEquip();}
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
    if(!reachable(item)||confirmed&&!reachable(item,confirmed)){
      action.readySide=side;action.readyAge??=0;return;
    }
    action.readySide=null;action.requesting=true;
    command(action.store?{type:"storeBasket",basketId:item.id,id:slots[action.slot]?.id,slot:action.slot}:{type:"pickup",id:item.id,all:action.all===true},result=>{
      if(pending!==action){syncEquip();return;}
      action.requesting=false;
      if(!result.ok){flash(result.reason);return;}
      action.grabbed=true;if(result.opened||action.store){if(result.discovery)surfaceEffects?.craftPoof(new B.Vector3(item.x,item.surfaceY+.07,item.z),9);if(action.store){if(!leftItem())clearLeft();if(equippedItemId&&!slots.some(i=>i?.id===equippedItemId))clearEquipped();}outline(null);return;}
      const slot=result.slot;
      if(!slots[slot])return;
      held=makeHandModel(slots[slot],result.hand??sideFor(slot)??side,"pickup in hand");
      if(item.kind==="pot"){beginPotLift(item.matrix);walk.setCarrying("pot");posePotCarry(character,held,walk,potLift);}
      flash((stateItem(item)?.burnUntil>client.world().tick?"Lit torch":itemTitle(stateItem(item)?.kind??item.kind,item.cooked))+" collected");outline(null);
    });
  }
  function dropAtFeet(index){
    const item=slots[index];if(!enabled||busy()||!item||isTraversing(client.motion()))return;
    const m=client.motion(),{position,yaw}=m,supportId=m.supportId??groundSupport,
      torch=item.kind==="torch"&&index===leftSlot,forward=item.kind==="pot"?.50:torch?.24:.38,side=torch?.29:0;
    const camps=allCampfires(client.world());
    // Prefer a gentle placement just ahead of the boots. If the forward
    // spot overlaps a pit or solid, try nearby sides on the same support.
    const candidates=[[forward,side],[.28,.28],[.28,-.28],[0,0]].map(([f,r])=>({
      x:position.x-Math.sin(yaw)*f+Math.cos(yaw)*r,z:position.z-Math.cos(yaw)*f-Math.sin(yaw)*r,supportId
    }));
    const near=camps.find(c=>Math.hypot(c.x-candidates[0].x,c.z-candidates[0].z)<firepitRadius+.24);
    if(near){
      const dx=position.x-near.x,dz=position.z-near.z,length=Math.hypot(dx,dz),radius=firepitRadius+.24;
      candidates.splice(1,0,{x:near.x+(length>1e-6?dx/length:1)*radius,z:near.z+(length>1e-6?dz/length:0)*radius,supportId});
    }
    for(const candidate of candidates){
      const point=resolveItemSurface(hulls,candidate,item.kind,true);
      if(!point||camps.some(c=>Math.hypot(point.x-c.x,point.z-c.z)<firepitRadius+.10))continue;
      const plan=dropPlan(item,point);
      if(plan&&camps.every(c=>Math.hypot(plan.point.x-c.x,plan.point.z-c.z)>=firepitRadius+.10)){
        startDrop(index,point,false);return;
      }
    }
    flash("Choose a flat spot");
  }
  function drop(index,screenX,screenY,feed=false,all=false,allowReject=false){
    if(isTraversing(client.motion()))return;
    const item=slots[index];
    if(!enabled||busy()||!item||item.record.active)return;
    if(!sideFor(index)){hotbar.blockHands();flash("Free a hand first");return;}
    if(item.rope){
      const point=viewport.throwDirectionAt(screenX,screenY,client.motion().position);
      startDrop(index,point,false);return;
    }
    const basket=!feed&&basketHit(screenX,screenY,item);if(basket){beginStore(basket,index);return;}
    const point=feed?firepit.campfire.root.position:craftTarget(item,screenX,screenY);
    const intoPit=feed||firepit.hit(screenX,screenY)||firepit.atPoint(point);
    if(intoPit&&!feed&&item.kind==="torch"&&pitIntent(item)?.mode==="lightTorch"){
      if(index>=leftSlot||index===selected&&equipWanted)approachPit("lightTorch",index);else command({type:"select",slot:index},r=>{if(r.ok){syncEquip();approachPit("lightTorch",index);}});return;
    }
    if(intoPit&&!feed){approachPit(item.kind==="pot"?"placePot":item.kind==="mushroom"||isFish(item.kind)?"food":(item.kind==="stick"||item.kind==="forkedStick")?"feed":item.kind==="stone"?"restore":"throwPit",index,all,true);return;}
    if(!point){flash("Aim at the ground");return;}
    const reach=Math.hypot(point.x-root.position.x,point.z-root.position.z);
    if(!intoPit&&reach>throwReach){flash("Too far away");return;}
    if(!intoPit&&item.kind==="pot"&&reach>.60){
      const target=resolveItemSurface(hulls,point,item.kind,true);if(!target||target.supportId!==client.motion().supportId&&Math.abs(target.surfaceY-client.motion().position.y)>.28){flash("Choose a reachable flat spot");return;}
      pending={potDrop:true,point:target,index};release();setCandidate(null);return;
    }
    if(!intoPit&&!dropPlan(item,point,all)){flash("Choose a reachable landing");return;}
    startDrop(index,point,intoPit,all,allowReject);
  }
  function startDrop(index,point,intoPit,all=false,allowReject=false){
    const item=slots[index],camp=firepit.campfire;
    if(!item)return;
    command({type:"drop",id:item.id,slot:index,point:{x:point.x,z:point.z,...(!intoPit?{supportId:point.supportId,surfaceY:point.surfaceY}:{})},pitId:intoPit?camp.id:null,all,allowReject},result=>{
    if(!result.ok){flash(result.reason);return;}
    if(!client.player().transfer){clearEquipped();syncEquip();return;}
    const transfer=result.transfer;
    dowser.reset();
    const view=createTransferView(character,assets,item,transfer,camp,itemView,()=>{
      let mesh;
      if(leftHeld&&leftHeldId===item.id){mesh=leftHeld;leftHeld=null;leftHeldId=null;setGripScale(B,mesh,item);}
      else if(equipped&&equippedSlot===index){mesh=equipped;equipped=null;equippedSlot=-1;equippedItemId=null;setGripScale(B,mesh,item);}
      else{if(transfer.hand==="L")clearLeft();else clearEquipped();mesh=makeHandModel(item,transfer.hand??handSide(item),"dropping item");}
      mesh.name="dropping item: "+item.kind;return mesh;
    });
    if(!view){flash("Waiting for placement");return;}
    toss={...view,index,time:0};
    if(view.pot||item.kind==="branch"){potLift=null;}
    hotbar.render();if((transfer.hand??handSide(item))==="L")walk.setLeftCarrying(item.kind);else walk.setCarrying(item.kind);setCandidate(null);firepit.setSelected(intoPit);
    });
  }
  function finishDrop(){
    if(!toss)return;
    const s=toss;toss=null;
    // Only the authority finishes transfers. Hiding the preview cannot move
    // or duplicate an item. Its confirmed result drives the local effects.
    const loc=client.world().items[s.item.id].location;
    const done=loc.type!=="transfer",dropped=done&&loc.type!=="inventory";
    syncInventory();viewport.syncWorld(client.world());firepit.get(s.transfer.pitId).syncState();
    if(dropped&&s.pot&&!s.intoPit&&enabled)surfaceEffects?.potImpact(s.placement.x,s.placement.z);
    disposeTransferGroup(s);firepit.setSelected(false);setCandidate(null);hotbar.render();
    if(enabled){
      refresh(true);syncEquip();
      if(done){
        const camp=firepit.get(s.transfer.pitId),destination=s.transfer.destination;
        const message=!dropped?"Could not drop item":!s.intoPit?itemTitle(s.item.kind,s.item.cooked)+" dropped":
          loc.type==="ground"&&s.intoPit?"Bounced off the firepit":destination==="roast"?"Roasting mushroom…":destination==="soup"?(camp.ingredients===3?"3/3 · Ready to stir":`Mushroom added · ${camp.ingredients}/3`):
          destination==="stone"?"Stone placed":s.pot?"Pot placed":camp.fuelCount===3?"Fire ready · Hold to light":`Stick added · ${camp.fuelCount}/5`;
        flash(message);
      }
    }
  }
  function updateDrop(dt,direction){
    const s=toss;
    walk.update(dt,s.pot&&s.intoPit&&!s.released?B.Vector3.Zero():direction);
    const transfer=client.player().transfer;
    if(!transfer){finishDrop();return true;}
    updateTransferView(s,character,walk,firepit.get(s.transfer.pitId),transfer,client.world().tick,dt,isTraversing(client.motion()));
    return true;
  }
  function liftPot(){
    const camp=firepit.campfire,mesh=camp.cooking.mesh;
    const world=mesh.computeWorldMatrix(true).clone();
    const action=pending;action.requesting=true;
    command({type:"takePot",pitId:camp.id},result=>{
      if(pending!==action){syncEquip();return;}
      action.requesting=false;if(!result.ok){flash(result.reason);return;}
      const item=slots[leftSlot];if(!item)return;action.grabbed=true;
      beginPotLift(world);
      held=makeHandModel(item,"R","pickup in hand");
      walk.setCarrying("pot");posePotCarry(character,held,walk,potLift);
      hotbar.render();flash("Pot recovered");
    });
  }
  function advancePit(dt){
    const p=pending,camp=firepit.get(p.pitId),pos=camp.root.position,d=Math.hypot(root.position.x-pos.x,root.position.z-pos.z);
    const direction=new B.Vector3(pos.x-root.position.x,0,pos.z-root.position.z);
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
    if(p.pit==="lightTorch"&&p.action){
      walk.update(dt,B.Vector3.Zero());if(p.action.update(dt,walk)&&!p.requesting){pending=null;firepit.setSelected(false);syncEquip();}return true;
    }
    if(d>(p.pit==="lightTorch"?.97:1.25)){
      walk.update(dt,direction.normalize().scale(d>2.2?1:d>1.65?.58:.25));return true;
    }
    if(p.pit==="placePot"||p.pit==="stirSoup"||p.pit==="serveSoup"||p.pit==="lightTorch"){
      const delta=angleDelta(root.rotation.y,Math.atan2(-direction.x,-direction.z));
      if(d>.08&&Math.abs(delta)>.18){walk.update(dt,direction.normalize().scale(.35),true);return true;}
    }
    const confirmed=client.confirmedPose?.();
    if(confirmed){
      const cd=Math.hypot(confirmed.x-pos.x,confirmed.z-pos.z);
      const facing=cd<.08||Math.abs(angleDelta(confirmed.yaw,Math.atan2(confirmed.x-pos.x,confirmed.z-pos.z)))<.28;
      if(cd>pitReach||p.pit==="placePot"&&!facing){
        p.confirmAge=(p.confirmAge??0)+dt;
        if(p.confirmAge>.65){cancel("Move closer to the firepit",false);walk.update(dt,B.Vector3.Zero());return true;}
        walk.update(dt,B.Vector3.Zero());return true;
      }
    }
    walk.update(dt,B.Vector3.Zero());
    if(p.pit==="lightTorch"){
      const edge=direction.normalize().scale(-.45),target={kind:"torch",x:pos.x+edge.x,z:pos.z+edge.z,y:pos.y+.30};
      p.action=createPickupAction(character,target,()=>{p.requesting=true;command({type:"lightTorch",pitId:camp.id,id:slots[p.index]?.id},r=>{p.requesting=false;if(!r.ok)flash(r.reason);});},"L");return true;
    }
    pending=null;firepit.setSelected(false);
    if(p.pit==="feed"||p.pit==="placePot"||p.pit==="food"||p.pit==="throwPit"||p.pit==="restore"){drop(p.index,0,0,true,p.all,p.allowReject);return true;}
    if(p.pit==="stirSoup"||p.pit==="serveSoup"){
      command({type:p.pit,pitId:camp.id},r=>{if(!r.ok)flash(r.reason);else flash(p.pit==="stirSoup"?"Stirring mushroom soup…":`Enjoyed soup · ${r.servings} left`);});
      return true;
    }
    if(p.pit==="light"){command({type:"light",pitId:camp.id},r=>{if(!r.ok)flash(r.reason);});return true;}
    command({type:"takeFuel",pitId:camp.id},result=>{if(result.ok){syncEquip();flash("Stick recovered");}else flash(result.reason);});
    return true;
  }
  function beginRopeAction(target){
    if(!enabled||busy()||isTraversing(client.motion()))return;
    if(branchHeld()||target.action==="mount"&&!free(2)){hotbar.blockHands();flash("Free your hands first");return;}
    pending={ropeAction:target,age:0,best:Infinity,stalled:0};release();setCandidate(null);
  }
  function advanceRopeAction(dt,manual){
    const p=pending,target=p.ropeAction,m=client.motion();
    if(isTraversing(m)||manual.lengthSquared()>.01&&(target.action!=="mount"||Math.hypot(target.stand.x-m.position.x,target.stand.z-m.position.z)>.92)){cancel(null,false);walk.update(dt,manual);return true;}
    const stand=target.stand,dx=stand.x-m.position.x,dz=stand.z-m.position.z,d=Math.hypot(dx,dz);
    if(target.action==="mount"&&d<.90&&Math.abs(stand.y-m.position.y)<.56&&!m.step){
      pending=null;ring.hidden=true;
      command({type:"ropeMount",id:target.id,end:target.end,progress:target.progress},r=>{if(!r.ok)flash(r.reason);syncEquip();});return true;
    }
    if(d>.52){
      if(d<p.best-.025){p.best=d;p.stalled=0;}else p.stalled+=dt;
      if(p.stalled>1.7){cancel(null,false);return true;}
      walk.update(dt,new B.Vector3(dx,0,dz).normalize().scale(d>1.8?.73:.32));return true;
    }
    if(target.anchor){
      const a=target.anchor.point,ax=a.x-m.position.x,az=a.z-m.position.z,yaw=Math.atan2(-ax,-az);
      if(Math.abs(angleDelta(m.yaw,yaw))>.24){walk.update(dt,new B.Vector3(ax,0,az).normalize().scale(.34),true);return true;}
    }
    walk.update(dt,B.Vector3.Zero());
    if(m.walking||m.step)return true;
    p.age+=dt;
    if(target.action!=="mount"&&p.age<.46){
      // Both hands gather around the same visible loop placement. A
      // small tug at the end follows the completed hold interaction.
      const a=target.point,delta=new B.Vector3(a.x-root.position.x,a.y-root.position.y,a.z-root.position.z),c=Math.cos(m.yaw),sn=Math.sin(m.yaw),
        phase=p.age/.46,w=Math.sin(Math.PI*Math.min(1,phase*1.15))**.55;
      for(const [side,sign] of [["L",1],["R",-1]]){
        const hand=new B.Vector3(delta.x*c-delta.z*sn+sign*.10,delta.y+.055*Math.sin(phase*Math.PI*2+sign),delta.x*sn+delta.z*c);
        character.rig.ik.blendHand(side,hand,w,new B.Vector3(sign*.6,-.4,.3));
      }
      showProgress(Math.min(1,phase));return true;
    }
    pending=null;ring.hidden=true;
    const slot=slots[leftSlot]?.id===target.id?leftSlot:selected;
    command({type:target.action==="attach"?"ropeAttach":target.action==="untie"?"ropeUntie":"ropeMount",id:target.id,slot,anchorId:target.anchor?.id,side:target.anchor?.side,end:target.end,progress:target.progress},r=>{if(!r.ok)flash(r.reason);syncEquip();});
    return true;
  }
  function advance(dt,manual){
    if(craftBusy||lightingHold||ropeHold){if(manual.lengthSquared()>.01){craftInterrupt++;craftBusy=false;lightingHold=false;ropeHold=false;ring.hidden=true;setPair(null);}else{walk.update(dt,B.Vector3.Zero());return true;}}
    if(toss)return updateDrop(dt,manual);
    if(!pending)return false;
    if(pending.ropeAction)return advanceRopeAction(dt,manual);
    if(pending.fishingCast)return advanceCast(dt,manual);
    if(isTraversing(client.motion())){
      // A ledge can disappear beneath a reach; finish/cancel its visual
      // overlay immediately and never start a second hand action midair.
      if(pending.action&&!pending.requesting){cancel(null,false);walk.update(dt,manual);return true;}
      const p=pending,target=p.pit?firepit.get(p.pitId).root.position:p.potDrop?p.point:p.item;
      const d=target?new B.Vector3(target.x-root.position.x,0,target.z-root.position.z):B.Vector3.Zero();
      walk.update(dt,manual.lengthSquared()>.01?manual:d.length()>.05?d.normalize().scale(.36):B.Vector3.Zero(),false,p.climbToken??0);
      if(manual.lengthSquared()>.01&&!p.action)cancel(null,false);
      return true;
    }
    // A direct tap approach may now meet a solid obstacle. Don't walk in
    // place forever: cancel only if it remains outside interaction reach
    // and makes no meaningful progress for a full settling/turn interval.
    if(!pending.action&&!pending.requesting&&manual.lengthSquared()<.01){
      const target=pending.pit?firepit.get(pending.pitId).root.position:pending.potDrop?pending.point:pending.item;
      const remaining=target?Math.hypot(target.x-root.position.x,target.z-root.position.z):0;
      const reach=pending.pit?1.4:pending.potDrop?.60:.92;
      const needsReach=!pending.pit&&!pending.potDrop&&pending.item&&!reachable(pending.item);
      const metric=remaining+(needsReach?Math.abs(itemSurfaceY(stateItem(pending.item))-client.motion().position.y)*.55:0);
      if(remaining>reach||needsReach){
        if(pending.bestDistance==null||metric<pending.bestDistance-.06){pending.bestDistance=metric;pending.stalled=0;}
        else if((pending.stalled=(pending.stalled??0)+dt)>2){cancel(null,false);walk.update(dt,B.Vector3.Zero());return true;}
      }
    }
    if(pending.pit)return advancePit(dt);
    if(pending.potDrop){const p=pending,dir=new B.Vector3(p.point.x-root.position.x,0,p.point.z-root.position.z);if(dir.length()>.52){walk.update(dt,dir.normalize().scale(.35));return true;}pending=null;startDrop(p.index,p.point,false);return true;}
    const item=pending.item,d=distance(item);
    if(isBasket(item.kind)){
      // Ordinary pickups may reach while jogging. Container interactions
      // must stop beside the rim; manual movement cancels the assist.
      if(manual.lengthSquared()>.01&&!pending.requesting){cancel(null,false);walk.update(dt,manual);return true;}
      if(!item.active&&!pending.grabbed&&!pending.requesting){cancel("Basket no longer available",false);return true;}
      const m=client.motion(),control=basketApproach(m.position,m.yaw,item,m.step?.end,m.walking);
      walk.update(dt,pending.action?B.Vector3.Zero():new B.Vector3(control.x,0,control.z),!pending.action&&control.faceOnly);
      if(isTraversing(client.motion()))return true;
      if(pending.readySide){
        pending.readyAge+=dt;if(pending.readyAge>.6){cancel("Move a little closer",false);return true;}grab(pending.readySide);
      }
      if(!pending.action&&control.ready&&reachable(item))pending.action=createPickupAction(character,item,grab,pending.hand??freeHand());
      if(pending.action&&pending.action.update(dt,walk)&&!pending.requesting&&!pending.readySide)cancel(pending.grabbed?null:"Move a little closer",false);
      return true;
    }
    if(!pending.action&&manual.lengthSquared()>.01&&d>1.1){cancel(null,false);walk.update(dt,manual);return true;}
    if(!item.active&&!pending.grabbed&&!pending.requesting){cancel("Item no longer available",false);return true;}
    const direction=new B.Vector3(item.x-root.position.x,0,item.z-root.position.z);
    const delta=angleDelta(root.rotation.y,Math.atan2(-direction.x,-direction.z));
    // Run when there's room, ease into a reach while still stepping. Manual
    // movement always wins once the crouch begins; the hand keeps tracking.
    let move=manual,faceOnly=false;
    if(manual.lengthSquared()<.01&&!pending.grabbed){
      const canReach=reachable(item),surface=stateItem(item);
      // Only a visible tapped item can request a direct climb. Reserve the
      // same contextual plan as the manual jump button, never auto-jump.
      pending.climbProbe=(pending.climbProbe??0)-dt;
      if(pending.climbProbe<=0&&!canReach&&surface&&surface.supportId!==groundSupport&&itemSurfaceY(surface)>client.motion().position.y+.25&&d<1.5){
        pending.climbProbe=.12;
        const approach=direction.length()>.02?direction.normalize():B.Vector3.Zero(),plan=planHandTraversal(client.motion(),approach, hulls);
        if(plan?.obstacleId===surface.supportId){
          pending.climbToken=Math.max(client.motion().lastJumpId??0,pending.climbToken??0)+1;
          walk.update(dt,approach.scale(.35),false,pending.climbToken);return true;
        }
      }
      if(d>.34||!canReach&&d>.045)move=direction.normalize().scale(d>1.9?1:d>1.25?.73:d>.85?.44:.20);
      else if(Math.abs(delta)>.95&&d>.08){move=direction.normalize().scale(.35);faceOnly=true;}
    }
    walk.update(dt,move,faceOnly);
    if(isTraversing(client.motion()))return true;
    if(pending.readySide){
      pending.readyAge+=dt;
      if(pending.readyAge>.6){cancel("Move a little closer",false);return true;}
      grab(pending.readySide);
    }
    if(!pending.action&&distance(item)<.92&&(reachable(item)||Math.abs(itemSurfaceY(stateItem(item))-root.position.y)<.65&&distance(item)>.68))pending.action=createPickupAction(character,item,grab,pending.hand??freeHand());
    if(pending.action&&pending.action.update(dt,walk)&&!pending.requesting&&!pending.readySide)cancel(pending.grabbed?null:"Move a little closer",false);
    return true;
  }
  function update(dt){
    if(!enabled)return;
    if(outlined?.active)outlineFor(outlined).show(outlined.displayMatrix??outlined.matrix,false);
    if(basketCue&&(!basketCue.active||distance(basketCue)>1.25||!canStoreBasket(stateItem(basketCue),stateItem(storeHand())))){outlineFor(basketCue).hide();basketCue=null;}
    if(basketCue&&!hoverBasket)outlineFor(basketCue).show(basketCue.displayMatrix??basketCue.matrix,false);
    animatePair(dt);
    const changed=syncInventory();hotbar.update(dt);
    // Small equipped items remain in their slots while both hands mantle.
    if(isTraversing(client.motion())&&candidate)setCandidate(null);
    if(changed){hotbar.render();updateCandidateOptions();if(!pending&&!toss&&!waiting)syncEquip();}
    if(potHeld()){
      const mesh=equippedSlot===leftSlot?equipped:held;
      if(potLift){potLift.age+=dt;const t=Math.min(1,potLift.age/.26);potLift.weight=t*t*(3-2*t);if(t>=1)potLift=null;}
      if(mesh)posePotCarry(character,mesh,walk,potLift);
    }
    if(leftHeld&&leftItem()?.id===leftHeldId)poseHeldTraversal(leftHeld,leftItem(),client.motion());
    if(equipped&&slots[equippedSlot]&&slots[equippedSlot].kind!=="pot"){
      popTime=Math.min(.22,popTime+dt);
      const t=popTime/.22,q=t-1;
      // Small, damped overshoot, pivoted around the actual grasp.
      const scale=.12+.88*(1+2.15*q*q*q+1.15*q*q);
      poseHeldTraversal(equipped,slots[equippedSlot],client.motion(),scale);
    }
    const active=isEating();
    if(active!==wasEating){wasEating=active;hotbar.render();if(!active){ring.hidden=true;if(!pending&&!toss)syncEquip();}}
    if(active){const action=client.player().foodAction;showProgress((client.world().tick-action.startTick)/consumeTicks,true);}
    else if(!craftBusy&&!lightingHold&&!ropeHold&&hintAge<.65){hintAge+=dt;showProgress(.18+.18*Math.min(1,hintAge/.18),false,Math.max(0,1-Math.max(0,hintAge-.16)/.46));if(hintAge>=.65)ring.hidden=true;}
    eating.update(client.player().foodAction,client.world().tick,dt,enabled&&!isTraversing(client.motion()));
    if(!pending&&!toss){check+=dt;if(check>=.10){check=0;refresh();hotbar.updateButton();}}
    ropeView.update(dt,stateItem(slots[leftSlot]?.rope?slots[leftSlot]:equipWanted&&slots[selected]?.kind==="rope"&&!slots[leftSlot]?slots[selected]:null));
    updateQ(dt);
  }
  function presentStaff(dt){
    const action=client.player().fishing;
    dowser.update(client.world(),client.player(),client.motion(),equipped,slots[equippedSlot],dt,enabled&&!busy()&&popTime>=.20);
    fishingView.update(action,client.world().tick,dt,enabled,equippedSlot===rightSlot&&slots[rightSlot]?.kind==="rod"?equipped:null,slots[rightSlot]);
    if(enabled&&(!pending||pending.hand==="L"||pending.pit&&pending.index!==rightSlot)&&(!toss||toss.transfer.hand==="L")&&equipped&&slots[equippedSlot]?.kind==="branch"&&popTime>=.20)
      poseStaffCarry(character,equipped,slots[equippedSlot],client.motion(),hulls,dt);
  }
  hotbar.render();
  return {setActive,advance,update,presentStaff,presentRopes:ropeView.present,beforePose:eating.restore,jumpBlocked:()=>craftBusy||lightingHold||ropeHold||!!pending?.ropeAction||waiting||!!toss||!!pending?.action||!!pending?.requesting,cancel:(resetRig=true)=>{cancelQ();craftInterrupt++;craftBusy=false;lightingHold=false;ropeHold=false;hintAge=9;ring.hidden=true;setPair(null);hotbar.clearDrag();landingMarker?.setEnabled(false);finishDrop();if(pending)cancel(null,resetRig);},interruptApproach:(all=false)=>{if(pending&&!pending.action&&!pending.requesting&&(all||pending.pit||pending.potDrop||pending.ropeAction||pending.fishingCast||distance(pending.item)>.92))cancel(null,false);},busy};
}
