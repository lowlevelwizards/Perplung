import { createSpatialIndex,around } from "../../game/spatial.js";
import { isTorchKind,featherFallSeconds } from "../../game/catalog.js";
import { torchDisplayTint } from "../../objects/crafting.js";
import { waterSupport } from "../../game/item-surfaces.js";
import { changedItemIdsSince } from "../../game/item-index.js";
import { createItemSettling } from "../../environment/settle.js";
import {tickRate} from "../../game/day-clock.js";
import { itemSplashStrength } from "../../effects/surface.js";

// Presentation mirror only. One item ID, one render record, one spatial
// entry and one revision cursor shared by local and online world updates.
export function createWorldItemView(scene,terrain){
  let outdoor,shadow,animateBasket,collectibles=[],records=new Map(),itemSpatial=createSpatialIndex(3),lastItemRevision=-1,worldTick=0;
  function initialize(scatter,contacts,makeBasketAnimation){
    animateBasket=makeBasketAnimation;
    outdoor=scatter;shadow=contacts;collectibles=outdoor.collectibles;
    records=new Map(collectibles.map((record,order)=>{record.spatialOrder=order;return [record.id,record];}));
    lastItemRevision=-1;worldTick=0;itemSpatial=createSpatialIndex(3);
  }
  const settling=createItemSettling(scene,()=>outdoor?.flushUpdates());let splash=null;
  function hideCollectible(item){itemSpatial.remove(item.id);settling.stop(item.id);if(!item.take())return false;shadow?.hideContact(item.contact);return true;}
  function showCollectible(item,placement,changedCook){
    if(placement.supportId!==waterSupport&&item.supportId!==waterSupport)settling.stop(item.id);
    const placed=item.active?item.relocate(placement,changedCook):item.restore(placement,terrain.isEnabled());
    if(placed){if(placement.supportId===waterSupport){if(item.contact[6]!==waterSupport)shadow?.hideContact(item.contact);item.contact.splice(0,item.contact.length,...placement.contact);}else shadow?.moveContact(item.contact,placement.contact);}
    return placed;
  }
  function syncWorld(world){
    worldTick=world.tick;
    if(lastItemRevision===world.itemRevision)return;
    const initial=lastItemRevision<0,ids=initial?null:changedItemIdsSince(world,lastItemRevision);
    const changedRows=ids?ids.map(id=>world.items[id]).filter(Boolean):Object.values(world.items);
    lastItemRevision=world.itemRevision;
    const lidChanges=[];
    if(!initial&&animateBasket)for(const state of changedRows){
      if(state.location.type!=="ground"||!["basket","openBasket"].includes(state.kind))continue;
      const open=state.kind==="openBasket",previous=records.get(open?state.id.slice(0,-5):state.id+":open");
      if(previous?.active&&terrain.isEnabled()&&previous.pool?.mesh?.isEnabled())lidChanges.push({id:state.id,open});
    }
    // Renewable fruit may receive a new identity while its previous item
    // remains in inventory. Register it through the same regional pool.
    for(const state of changedRows){
      if(records.has(state.id))continue;
      const record=outdoor?.addItem(state);if(!record)continue;
      record.spatialOrder=collectibles.length-1;record.settlesAt=state.settlesAt??0;records.set(record.id,record);
      if(state.location.type==="ground"){
        itemSpatial.set(record.id,record,around(record.x,record.z),record.spatialOrder);
        if(record.supportId!==waterSupport)shadow?.moveContact(record.contact,[...record.contact]);
        if(state.settlesAt>worldTick&&state.popFrom){
          const from=record.matrix.clone(),duration=featherFallSeconds(state.popFrom.y,state.surfaceY),elapsed=Math.max(0,duration-(state.settlesAt-worldTick)/tickRate);
          from.setTranslationFromFloats(state.popFrom.x,state.popFrom.y,state.popFrom.z);
          settling.start(record,from,"feather",elapsed,duration);
        }else if(!initial&&state.popped&&!state.settlesAt){const from=record.matrix.clone();if(state.popFrom)from.setTranslationFromFloats(state.popFrom.x,state.popFrom.y,state.popFrom.z);settling.start(record,from,state.id.startsWith("craft:")?null:state.id.startsWith("fish:")?"fish":"basket");}
      }
    }
    // Keep the pre-confirmed endpoint for incoming props. A late-joining
    // client starts at the already-confirmed pile, not the old world scatter.
    for(const p of Object.values(world.players))for(const l of p.transfer?.landings??[]){
      const r=records.get(l.id);if(!r)continue;
      r.pendingLanding=l;
      if(r.pendingSplash?.startTick!==p.transfer.startTick)r.pendingSplash={startTick:p.transfer.startTick,style:p.transfer.style,originY:p.motion.position.y};
    }
    const joining=new Set();
    if(!initial)for(const state of changedRows){
      const r=records.get(state.id),pile=state.location.type==="ground"?state.location.containerId:null;
      if(r&&pile?.startsWith("pile:")&&(!r.active||r.pileId!==pile))joining.add(pile);
    }
    for(const state of changedRows){
      const record=records.get(state.id);if(!record)continue;
      const onGround=state.location.type==="ground",spent=state.kind==="burntTorch",changedCook=!!record.cooked!==!!state.cooked||!!record.spent!==spent;
      if(isTorchKind(state.kind)){record.spent=spent;const tint=torchDisplayTint(state,world.tick);if(record.charTint!==tint){record.charTint=tint;record.tint(new BABYLON.Color3(tint,tint,tint));}}
      const pile=onGround?state.location.containerId??null:null,animate=onGround&&joining.has(pile);
      const priorContainer=record.containerId;record.containerId=state.location.type==="basket"?state.location.containerId:null;
      const l=record.pendingLanding,wasFloating=record.active&&record.supportId===waterSupport,nowFloating=state.supportId===waterSupport;
      record.cooked=!!state.cooked;record.pileId=pile;
      if(!onGround){if(record.active)hideCollectible(record);if(state.location.type!=="transfer"){record.pendingLanding=null;record.pendingSplash=null;}continue;}
      const changed=changedCook||!record.active||record.x!==state.x||record.z!==state.z||record.rotation[1]!==state.rotation[1]||record.burial!==state.burial||record.supportId!==state.supportId||Math.abs(record.surfaceY-state.surfaceY)>1e-5;
      let from=null;
      if((nowFloating||wasFloating)&&record.active)from=(record.displayMatrix??record.matrix).clone();
      else if(animate)from=record.active?(record.displayMatrix??record.matrix).clone():l?record.prepareDrop(l.x,l.z,l.yaw,l.burial,l).matrix:null;
      if(changed){
        showCollectible(record,record.prepareDrop(state.x,state.z,state.rotation[1],state.burial,state),changedCook);
        record.rotation=[...state.rotation];
        if(nowFloating||wasFloating)settling.float(record,from,!nowFloating);
        if(!initial&&nowFloating&&l&&terrain.isEnabled()){
          const from=record.pendingSplash;
          splash?.(l.x,l.z,itemSplashStrength(state,from?.style??"place",from?.originY??l.surfaceY,l.surfaceY));
        }
      }
      if(record.active&&(changed||initial))itemSpatial.set(record.id,record,around(record.x,record.z),record.spatialOrder);
      if(animate&&!nowFloating&&!wasFloating&&record.active)settling.start(record,from??record.matrix);
      if(!initial&&priorContainer&&onGround&&record.active){const basket=world.items[priorContainer];if(basket){const pop=record.matrix.clone();pop.setTranslationFromFloats(basket.x,basket.surfaceY+.45,basket.z);settling.start(record,pop,"basket");}}
      record.pendingLanding=null;record.pendingSplash=null;
    }
    for(const {id,open} of lidChanges){const record=records.get(id);if(record?.active)settling.basket(record,open,animateBasket);}
    outdoor?.flushUpdates();shadow?.flushContacts();
  }
  return {initialize,syncWorld,flushItems:()=>outdoor?.flushUpdates(),stopItemSettling:id=>settling.stop(id),getCollectibles:()=>collectibles,
    collectibleReady:r=>!(r.settlesAt>worldTick),
    nearbyCollectibles:(x,z,r)=>itemSpatial.query(around(x,z,r)).filter(r=>!(r.settlesAt>worldTick)),getRecord:id=>records.get(id),setWaterSplash:fn=>{splash=fn;}};
}
