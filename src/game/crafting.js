import { ecologyAnchors,anchorPoint } from "../environment/ecology.js";
import { randomStream } from "../environment/generation.js";
import { clearOfTrails,clearOfWater,playableExtent,waterAt } from "../environment/terrain.js";
import { resolveItemSurface,pickupReachable,itemSupport,itemSurfaceY,waterSupport,groundSupport } from "./item-surfaces.js";
import { itemIndex,itemsChanged,changedItemIdsSince } from "./item-index.js";
import { basketSize,basketLoot,basketLootKinds,fishKinds,featherKinds,bulkyFish } from "./catalog.js";
import { tickRate } from "./day-clock.js";

export const torchFuelTicks=90*tickRate;
export const craftHoldMs=850;
export const torchChar=(item,tick)=>Math.max(0,Math.min(1,1-fuelRemaining(item,tick)/torchFuelTicks));
export const isBurning=(i,tick)=>i?.kind==="torch"&&i.burnUntil>tick;
export const fuelRemaining=(i,tick)=>Math.max(0,i.burnUntil?i.burnUntil-tick:i.fuelTicks??torchFuelTicks);
export const canLightTorch=(i,camp)=>i?.kind==="torch"&&camp.lit&&!i.burnUntil&&i.fuelTicks>0;
export const recipeBook=Object.freeze([{ingredients:["stick","cloth"],result:"torch",radius:.38,scale:[.56,.56,.56],initial:{fuelTicks:torchFuelTicks,burnUntil:0}},{ingredients:["stick","thread"],result:"rod",radius:.38,scale:[.72,.72,.72],initial:{}}]);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const ground=i=>i?.location?.type==="ground";
const makeItem=(kind,id,point,scale,yaw,extra={})=>({id,kind,x:point.x,z:point.z,surfaceY:point.surfaceY,supportId:point.supportId,scale,rotation:[0,yaw,0],burial:.035,location:{type:"ground"},...extra});

// Independent seeded pass: existing plants, landmarks and resource placements
// do not reroll. Each cache is close to a tree, but has a dry accessible base.
export function addBaskets(layout){
  const rng=randomStream((layout.seed^0xb450a7)>>>0),chosen=[],trees=layout.trees,anchors=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls,layout.treeHulls,layout.ruinHulls);
  // A few existing caches now reward discovering the landmarks. Reserve
  // them from the same basket budget, without a new loot mechanic.
  for(const site of layout.landmarks??[]){
    const {cache}=site;if(!cache)continue;
    let point=null;
    for(const radius of [0,.35,.65,.92,1.20])for(let j=0;j<8&&!point;j++){
      const a=j*Math.PI/4+site.yaw,x=cache.x+Math.cos(a)*radius,z=cache.z+Math.sin(a)*radius;
      if(!anchors.clear(x,z,.46)||layout.items.some(i=>dist(i,{x,z})<.48)||dist(site,{x,z})>site.radius-.6)continue;
      const p=resolveItemSurface(layout.solidHulls,{x,z,supportId:groundSupport},"basket");if(p?.supportId===groundSupport)point=p;
    }
    if(point)chosen.push(makeItem("basket","basket-"+site.id,point,[basketSize,basketSize,basketSize],site.yaw+.3));
  }
  for(let sector=0;sector<12&&chosen.length<12;sector++){
    const angle=sector*Math.PI/6,ranked=trees.filter(t=>Math.hypot(t.x,t.z)>5&&(layout.version>=41?Math.max(Math.abs(t.x),Math.abs(t.z))<playableExtent-3:Math.hypot(t.x,t.z)<(sector%3===0?13:playableExtent-3))&&Math.cos(Math.atan2(t.z,t.x)-angle)>.75)
      .map(t=>({t,rank:rng()-(layout.version>=41&&chosen.length?Math.min(20,...chosen.map(b=>dist(t,b)))/20:0),hull:layout.treeHulls[trees.indexOf(t)]})).sort((a,b)=>a.rank-b.rank);
    let found=null;
    for(const {hull} of ranked){
      for(let n=0;n<12;n++){
        const a=rng()*Math.PI*2,[x,z]=anchorPoint(hull,a,.52,.22+n*.045);
        if(Math.max(Math.abs(x),Math.abs(z))>playableExtent-1||!clearOfWater(x,z,.55)||!clearOfTrails(x,z,.48)||chosen.some(b=>dist(b,{x,z})<5)||!anchors.clear(x,z,.52)||layout.items.some(i=>dist(i,{x,z})<.55))continue;
        const p=resolveItemSurface(layout.solidHulls,{x,z,supportId:groundSupport},"basket");
        if(p&&p.supportId===groundSupport){found=makeItem("basket","basket-"+sector,p,[basketSize,basketSize,basketSize],rng()*Math.PI*2);break;}
      }
      if(found)break;
    }
    if(found)chosen.push(found);
  }
  layout.placements.basket=chosen;layout.items.push(...chosen);
  return layout;
}
// A cache has one seeded find, not a reroll on each attempt to open.
export function basketFind(seed,id){
  let h=2166136261;
  for(const c of id)h=Math.imul(h^c.charCodeAt(0),16777619);
  h^=seed^0xb450a7;
  h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);h=(h^(h>>>16))>>>0;
  let roll=h/4294967296*basketLoot.reduce((sum,row)=>sum+row.weight,0);
  return basketLoot.find(row=>(roll-=row.weight)<0)??basketLoot.at(-1);
}
export function openBasket(state,basket,actor,hulls){
  if(!ground(basket)||basket.kind!=="basket")return null;
  // Pop the find toward the visitor, without placing it inside the
  // container or a nearby obstacle. Does not require a pocket slot.
  const a=Math.atan2(actor.z-basket.z,actor.x-basket.x);
  const stored=itemIndex(state).members(basket.id).find(i=>i.location.type==="basket");
  const find=basketFind(state.seed,basket.id),kind=stored?.kind??find.kind;
  let point=null,fallback=null;
  for(const r of [.94,1.12,1.32,.78,.69])for(const offset of [Math.PI/3,-Math.PI/3,Math.PI/2,-Math.PI/2,0,Math.PI*.75,-Math.PI*.75,Math.PI]){
    if(point)break;
    const b=a+offset,x=basket.x+Math.cos(b)*r,z=basket.z+Math.sin(b)*r;
    const q=resolveItemSurface(hulls,{x,z,supportId:groundSupport},kind);
    if(q?.supportId!==groundSupport)continue;
    fallback??=q;
    if(dist(actor,q)>.22&&pickupReachable(actor,{...q,kind},hulls))point=q;
  }
  point??=fallback;if(!point)return null;
  basket.location={type:"consumed"};
  const open=state.items[basket.id+":open"]??=makeItem("openBasket",basket.id+":open",basket,basket.scale,basket.rotation[1]);
  open.location={type:"ground"};
  const outgoing=stored??makeItem(kind,basket.id+":"+kind,point,[find.scale,find.scale,find.scale],a,{popped:true,popFrom:{x:basket.x,z:basket.z,y:basket.surfaceY+.45}});
  if(stored)Object.assign(outgoing,{x:point.x,z:point.z,surfaceY:point.surfaceY,supportId:point.supportId,rotation:[0,a,0],location:{type:"ground"},burial:.025});
  state.items[outgoing.id]=outgoing;
  itemsChanged(state,[basket.id,open.id,outgoing.id]);return outgoing;
}
const storableBasketKinds=new Set(["stick","forkedStick","relic","stone","mushroom","berry",...basketLootKinds,"torch","burntTorch",...fishKinds,...featherKinds]);
export const canStoreBasket=(basket,item)=>ground(basket)&&basket.kind==="openBasket"&&!!item&&storableBasketKinds.has(item.kind)&&!item.burnUntil&&!item.rope&&!bulkyFish(item);
export function closeBasket(state,open,item){
  if(!canStoreBasket(open,item))return false;
  const basket=state.items[open.id.slice(0,-5)];
  if(!basket||basket.kind!=="basket"||basket.location.type!=="consumed")return false;
  item.location={type:"basket",containerId:basket.id};
  open.location={type:"consumed"};basket.location={type:"ground"};
  itemsChanged(state,[basket.id,open.id,item.id]);return true;
}
// Matching is a bounded local query. Check exact support and elevation;
// rejected/overlapping/water recipes never consume their ingredients.
export function groundRecipe(state,item,point=item){
  if(!item||itemSupport(point)===waterSupport)return null;
  for(const recipe of recipeBook){
    if(!recipe.ingredients.includes(item.kind))continue;
    const candidates=itemIndex(state).near(point.x,point.z,recipe.radius).filter(i=>i.id!==item.id&&ground(i)&&itemSupport(i)===itemSupport(point)&&Math.abs(itemSurfaceY(i)-itemSurfaceY(point))<.19&&dist(i,point)<=recipe.radius);
    candidates.sort((a,b)=>dist(a,point)-dist(b,point)||a.id.localeCompare(b.id));
    const inputs=[],used=new Set();
    for(const kind of recipe.ingredients){
      const choice=kind===item.kind&&!used.has(item.id)?item:candidates.find(i=>i.kind===kind&&!used.has(i.id));
      if(!choice)break;
      inputs.push(choice);used.add(choice.id);
    }
    if(inputs.length===recipe.ingredients.length)return {recipe,inputs};
  }
  return null;
}
export function craftGround(state,ids,hulls,actor){
  // The gesture submits exact IDs. A competing pickup or craft invalidates
  // the whole recipe, rather than silently substituting a nearby item.
  if(!Array.isArray(ids)||ids.length<2||ids.length>8||ids.some(id=>typeof id!=="string"||!Object.hasOwn(state.items,id))||new Set(ids).size!==ids.length)return null;
  const inputs=ids.map(id=>state.items[id]),anchor=inputs[0];
  if(!inputs.every(i=>ground(i)&&(!actor||pickupReachable(actor,i,hulls))))return null;
  const recipe=recipeBook.find(r=>r.ingredients.length===inputs.length&&r.ingredients.slice().sort().join(",")===inputs.map(i=>i.kind).sort().join(","));
  if(!recipe||itemSupport(anchor)===waterSupport||!inputs.every(i=>itemSupport(i)===itemSupport(anchor)&&Math.abs(itemSurfaceY(i)-itemSurfaceY(anchor))<.19&&dist(i,anchor)<=recipe.radius))return null;
  const n=inputs.length;
  const p=resolveItemSurface(hulls,{x:inputs.reduce((s,i)=>s+i.x,0)/n,z:inputs.reduce((s,i)=>s+i.z,0)/n,supportId:itemSupport(anchor)},recipe.result);
  if(!p||p.supportId!==itemSupport(anchor))return null;
  const resultId="craft:"+recipe.ingredients.map((kind,index)=>{
    const item=inputs.filter(i=>i.kind===kind).sort((a,b)=>a.id.localeCompare(b.id))[recipe.ingredients.slice(0,index).filter(k=>k===kind).length];
    return item.id+(item.renewalCycle?"@"+item.renewalCycle:"");
  }).join(":");
  if(state.items[resultId])return null;
  for(const i of inputs)i.location={type:"consumed"};
  const result=state.items[resultId]=makeItem(recipe.result,resultId,p,recipe.scale,anchor.rotation[1],{...recipe.initial,popped:true,popFrom:{x:p.x,z:p.z,y:p.surfaceY+.28}});
  itemsChanged(state,[...ids,resultId]);return result;
}
export function igniteTorch(state,item,camp=state.campfire){
  if(!canLightTorch(item,camp))return false;
  item.burnUntil=state.tick+item.fuelTicks;itemsChanged(state,[item.id]);return true;
}
export function extinguishTorch(state,item){
  if(!item?.burnUntil)return;
  item.fuelTicks=fuelRemaining(item,state.tick);item.burnUntil=0;if(item.fuelTicks===0)item.kind="burntTorch";itemsChanged(state,[item.id]);
}
const activeCache=new WeakMap();
export function activeTorches(state){
  let cache=activeCache.get(state);
  if(cache?.revision!==state.itemRevision){
    const ids=cache?changedItemIdsSince(state,cache.revision):null;
    if(!ids){const items=itemIndex(state).kind("torch").filter(i=>i.burnUntil>0);cache={revision:state.itemRevision,items};activeCache.set(state,cache);}
    else{
      for(const id of ids){const item=state.items[id],i=cache.items.findIndex(t=>t.id===id),active=item?.kind==="torch"&&item.burnUntil>0;
        if(active&&i<0)cache.items.push(item);else if(!active&&i>=0)cache.items.splice(i,1);else if(active)cache.items[i]=item;}
      cache.revision=state.itemRevision;
    }
  }
  return cache.items;
}
// Sample the actual head end, not the avatar's feet or the item's centre.
// Ground torches use their shaft axis and floating wrap depth; the carried
// head uses the authored left-hand carry envelope in authoritative motion.
export function torchHeadSubmerged(state,item){
  let x,z,y;
  if(ground(item)){
    const yaw=item.rotation[1],length=(item.scale?.[0]??.56)*.61;
    x=item.x+Math.cos(yaw)*length;z=item.z-Math.sin(yaw)*length;
    y=itemSurfaceY(item)+(itemSupport(item)===waterSupport?-.025:.08);
  }else if(item.location.type==="inventory"||item.location.type==="transfer"){
    const p=state.players[item.location.playerId];if(!p)return false;
    const pos=p.motion.position,yaw=p.motion.yaw;
    if(item.location.type==="transfer"&&p.transfer?.point&&state.tick>=p.transfer.finishTick-1){
      const q=p.transfer.point;
      x=q.x+Math.cos(p.transfer.yaw)*.34;z=q.z-Math.sin(p.transfer.yaw)*.34;y=(q.surfaceY??pos.y)-.025;
    }else{
      x=pos.x+.40*Math.cos(yaw)-.25*Math.sin(yaw);z=pos.z-.40*Math.sin(yaw)-.25*Math.cos(yaw);y=pos.y+1.03;
    }
  }else return false;
  const w=waterAt(x,z);return !!w&&w.y>=y;
}
export function advanceTorches(state){
  for(const item of activeTorches(state))if(item.burnUntil<=state.tick||torchHeadSubmerged(state,item))extinguishTorch(state,item);
}
