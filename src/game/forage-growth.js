// Renewable sources are authored locations, not player possessions. The
// item journal detects depletion; one staggered queue owns replenishment in
// every world. No camera, renderer, elapsed wall time or per-item timer.
import {caveForageContacts,caveGroundReachable,dungeonLayout} from "./dungeon-layout.js";
import {chartAt,chartContains,forestSpace,pointSpace} from "./spaces.js";
import {tickRate} from "./day-clock.js";
import {consuming} from "./actions.js";
import {itemsChanged,itemIndex,changedItemIdsSince,resourceSource} from "./item-index.js";
import {renewableGroup,basketLootKinds} from "./catalog.js";
import {basketFind} from "./crafting.js";
import {dormantBerryTemplates} from "../environment/forage.js";
import {ecologyAnchors,resourceAnchorId,anchorPoint,habitatRules} from "../environment/ecology.js";
import {randomStream} from "../environment/generation.js";
import {groundSurface,surfaceAt,clearOfWater,clearOfSteepTerrain,playableExtent,dirtMaskForLayout} from "../environment/terrain.js";
import {chunkAt,nearbyHulls,around,indexHulls} from "./spatial.js";
import {hullContains,bodyRadius} from "./collision.js";
import {resolveItemSurface,pickupReachable,groundSupport} from "./item-surfaces.js";
export {berrySource} from "./item-index.js";

export const berryGrowthSeconds=Object.freeze([100,180]);
export const renewalRules=Object.freeze({
  wood:[120,240],stone:[240,360],mushroom:[180,300],berry:berryGrowthSeconds,basket:[180,300],
  playerDistance:28,livePerSource:3,attemptsPerSecond:4,retrySeconds:[15,35]
});
const catalogs=new WeakMap(),cursors=new WeakMap();
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const hash=(seed,key)=>{let h=seed^2166136261;for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
const rngFor=(state,id)=>randomStream(hash(state.seed,id+":"+state.tick));
const delay=(state,id,range)=>Math.round((range[0]+rngFor(state,id)()*(range[1]-range[0]))*tickRate);
const live=i=>i&&i.location.type!=="consumed";
const natural=i=>i&&i.location.type==="ground"&&!i.cooked&&!i.location.containerId;
const visible=(state,p)=>Object.values(state.players).some(a=>a.connected&&dist(a.motion.position,p)<renewalRules.playerDistance);
const increment=(map,key,n=1)=>map.set(key,(map.get(key)??0)+n);
const regionKey=(group,p)=>group+":"+chunkAt(p.x,p.z);
const sourceSpace=(catalog,id)=>catalog.sources.get(resourceSource(id))?.space??catalog.origins.get(resourceSource(id))??forestSpace;
const populationKey=(group,space)=>space===forestSpace?group:space+":"+group;

export function renewableSources(layout){
  let catalog=catalogs.get(layout);if(catalog)return catalog;
  const ecology=ecologyAnchors(layout.placements.boulder,layout.bushes,layout.rockHulls,layout.woodHulls,layout.treeHulls,layout.ruinHulls),
    anchors=new Map(["rock","wood","tree","bush"].flatMap(k=>ecology[k].map(a=>[resourceAnchorId(a),a]))),
    placements=new Map(),sources=new Map(),targets=new Map(),totals=new Map();
  for(const [kind,rows] of Object.entries(layout.placements))if(renewableGroup(kind))for(const [i,p] of rows.entries())placements.set(p.id??kind+"-"+i,p);
  function add(template,dormant=false){
    const group=template.kind==="basket"?"basket":renewableGroup(template.kind);if(!group)return;
    const space=pointSpace(template),cave=space!==forestSpace;if(cave&&group!=="mushroom")return;
    const p=placements.get(template.id),source={cave,space,id:template.id,group,template,anchor:anchors.get(p?.anchorId),habitat:p?.habitat,region:chunkAt(template.x,template.z),dormant};
    sources.set(source.id,source);
    if(!dormant&&group!=="basket"){increment(targets,regionKey(group,template));increment(totals,populationKey(group,space));}
  }
  for(const item of layout.items)add(item);
  for(const item of dormantBerryTemplates(layout))add(item,true);
  const dungeon=dungeonLayout(layout);
  catalog={sources,targets,totals,origins:new Map(layout.items.map(i=>[i.id,pointSpace(i)])),ecology,hulls:indexHulls(dungeon.hulls),caveHulls:[...dungeon.interior,...(dungeon.hollow?.interior??[])],mask:dirtMaskForLayout(layout)};
  catalogs.set(layout,catalog);return catalog;
}
function setDue(state,s,range=renewalRules[s.group]){
  state.resourceGrowth[s.id]={due:state.tick+delay(state,s.id,range)};
}
// Reconstruct old saves from actual inventory/attachments. Existing held
// fruit, dropped items, player-stored loot and pending old timers survive.
export function initializeResourceGrowth(state,layout){
  if(state.resourceGrowth)return;
  const legacy=state.berryGrowth??{};state.resourceGrowth={};delete state.berryGrowth;
  const {sources}=renewableSources(layout),berries=new Map();
  for(const item of Object.values(state.items))if(item.kind==="berry"&&natural(item)&&item.supportId?.startsWith("bush:"))berries.set(resourceSource(item.id),item);
  for(const s of sources.values()){
    const current=state.items[s.id];
    if(s.group==="basket"){if(current?.location.type==="consumed")setDue(state,s);continue;}
    const active=s.group==="berry"?berries.get(s.id):natural(current)&&dist(current,s.template)<.05?current:null;
    if(active&&(s.group!=="berry"||active.supportId===s.template.supportId)){if(active.id!==s.id)state.resourceGrowth[s.id]={active:active.id};continue;}
    if(legacy[s.id]?.due!=null)state.resourceGrowth[s.id]={due:legacy[s.id].due};
    else setDue(state,s,s.dormant?[180,420]:renewalRules[s.group]);
  }
}
function activeId(state,s){return state.resourceGrowth[s.id]?.active??(state.resourceGrowth[s.id]?.due!=null?null:s.id);}
export function scheduleResourceGrowth(state,item,layout){
  if(item.location.type!=="ground")return;
  initializeResourceGrowth(state,layout);
  const s=renewableSources(layout).sources.get(resourceSource(item.id));
  if(s&&s.group!=="basket"&&activeId(state,s)===item.id)setDue(state,s);
}
function observe(state,catalog){
  const previous=cursors.get(state),ids=previous==null?null:changedItemIdsSince(state,previous);
  if(ids?.length===0)return;
  const candidates=ids==null?catalog.sources.values():new Set(ids.map(id=>catalog.sources.get(resourceSource(id))).filter(Boolean));
  for(const s of candidates){
    if(s.group==="basket"){
      if(state.items[s.id]?.location.type==="consumed"){if(state.resourceGrowth[s.id]?.due==null)setDue(state,s);}
      else if(state.resourceGrowth[s.id])delete state.resourceGrowth[s.id];
      continue;
    }
    const id=activeId(state,s);if(!id)continue;
    const i=state.items[id];
    if(!natural(i)||s.group==="berry"&&i.supportId!==s.template.supportId)setDue(state,s);
  }
  cursors.set(state,state.itemRevision);
}
const radius=i=>({branch:.95,forkedStick:.54,stick:.84,stone:.67,mushroom:.55,berry:.42,basket:.50,openBasket:.50}[i.kind]??.55)*Math.max(i.scale?.[0]??.3,i.scale?.[2]??.3);
function reachable(catalog,p){
  const {hulls}=catalog;
  return [.32,.47,.63,.78].some(r=>Array.from({length:8},(_,i)=>i*Math.PI/4).some(a=>{
    const x=p.x+Math.cos(a)*r,z=p.z+Math.sin(a)*r;
    if(!clearOfSteepTerrain(x,z,bodyRadius)||!clearOfWater(x,z,bodyRadius)||nearbyHulls(hulls,around(x,z,bodyRadius)).some(h=>hullContains(h,x,z,bodyRadius)))return false;
    return pickupReachable({x,z,y:groundSurface(hulls,x,z).y},p,hulls);
  }));
}
function uncrowded(state,p,group){
  const near=itemIndex(state).near(p.x,p.z,2.25),r=radius(p);
  // Player piles, transfers' final landings and nearby resources are
  // obstacles to a new spawn, never candidates for deletion.
  if(near.some(i=>dist(i,p)<r+radius(i)+.10&&Math.abs((i.surfaceY??0)-p.surfaceY)<.45))return false;
  const cap=group==="mushroom"?3:group==="berry"?3:2;
  if(near.filter(i=>renewableGroup(i.kind)===group&&dist(i,p)<1.6).length>=cap)return false;
  return !Object.values(state.players).some(a=>a.transfer?.landings?.some(l=>dist(l,p)<r+.4));
}
function groundClear(catalog,p){
  const {ecology,hulls}=catalog,r=radius(p);
  if(p.kind==="branch"||p.kind==="forkedStick"){
    const c=Math.cos(p.rotation[1]),s=Math.sin(p.rotation[1]),scale=p.scale[0];
    const steps=p.kind==="branch"?[[-.84,0],[-.56,0],[-.28,0],[0,0],[.29,0],[.58,0],[.88,0]]:[[.55,0],[0,0],[-.45,.36],[-.45,-.36]];
    if(!steps.every(([u,v])=>{const x=p.x+(u*c+v*s)*scale,z=p.z+(-u*s+v*c)*scale,rr=p.kind==="branch"&&u>.5?.20:.12;
      return ecology.clear(x,z,rr)&&clearOfWater(x,z,rr)&&clearOfSteepTerrain(x,z,rr)&&Math.abs(groundSurface(hulls,x,z).y-p.surfaceY)<.30;}))return false;
  }else if(!ecology.clear(p.x,p.z,r)||!clearOfWater(p.x,p.z,r)||!clearOfSteepTerrain(p.x,p.z,r))return false;
  return reachable(catalog,p);
}
function choosePoint(state,catalog,s){
  const base=s.template,random=rngFor(state,s.id),angle=s.anchor?Math.atan2(base.z-s.anchor.z,base.x-s.anchor.x):random()*Math.PI*2,
    gap=habitatRules[s.group==="wood"?"stick":s.group]?.gap??[.02,.16];
  if(s.cave){
    for(const candidate of caveForageContacts(base)){
      const c=chartAt(candidate.x,candidate.z);if(!c||!chartContains(c,candidate.x,candidate.z,.22)||visible(state,candidate))continue;
      const contact=resolveItemSurface(catalog.caveHulls,candidate,base.kind);
      if(!contact||contact.supportId!==groundSupport)continue;
      const {normal,...point}=contact,p={...base,...point};
      if(caveGroundReachable(catalog.caveHulls,p)&&uncrowded(state,p,s.group))return p;
    }
    return null;
  }
  if(s.group==="berry")return !visible(state,base)&&uncrowded(state,base,s.group)?base:null;
  for(let i=0;i<19;i++){
    const turn=(random()-.5)*2.8,a=angle+turn,groundFallback=i>=13&&base.kind==="mushroom"&&s.anchor&&base.supportId!==groundSupport;
    if(i>=13&&!groundFallback)break;
    const support=groundFallback?groundSupport:base.supportId;let x,z,yaw=base.rotation[1]-turn;
    if(i===12){x=base.x;z=base.z;yaw=base.rotation[1];}
    else if(support!==groundSupport||!s.anchor){
      const r=base.supportId!==groundSupport?.07+random()*.20:.22+random()*.85;
      x=base.x+Math.cos(a)*r;z=base.z+Math.sin(a)*r;
    }else{
      const r=base.kind==="branch"||base.kind==="forkedStick"?.22:radius(base);
      [x,z]=anchorPoint(s.anchor,a,r,gap[0]+random()*(gap[1]-gap[0]));
    }
    if(chunkAt(x,z)!==s.region||Math.max(Math.abs(x),Math.abs(z))>playableExtent-.35||visible(state,{x,z}))continue;
    if(state.campfire&&[state.campfire,...Object.values(state.campfires??{})].some(c=>dist(c,{x,z})<1.05))continue;
    if(support===groundSupport){
      const surface=surfaceAt(x,z,catalog.mask).kind;
      const dirtEdge=s.group==="stone"&&s.habitat==="dirt"&&[0,1,2,3].some(k=>surfaceAt(x+Math.cos(k*Math.PI/2)*.55,z+Math.sin(k*Math.PI/2)*.55,catalog.mask).kind==="dirt");
      if(s.habitat==="dirt"?surface!=="dirt"&&!dirtEdge:surface!=="grass")continue;
    }
    const contact=resolveItemSurface(catalog.hulls,{x,z,supportId:support},base.kind);
    if(!contact||contact.supportId!==support)continue;
    const {normal,...point}=contact,p={...base,...point,rotation:[base.rotation[0],yaw,base.rotation[2]]};
    if(support===groundSupport?!groundClear(catalog,p):!reachable(catalog,p))continue;
    if(uncrowded(state,p,s.group))return p;
  }
  return null;
}
const groupKinds={wood:["stick","branch","forkedStick"],stone:["stone"],mushroom:["mushroom"],berry:["berry"]};
function hasRoom(state,catalog,s){
  const index=itemIndex(state),family=index.resourceFamily(s.id);
  if(family.filter(live).length>=renewalRules.livePerSource)return false;
  const group=s.group,rows=groupKinds[group].flatMap(k=>index.kind(k)).filter(i=>sourceSpace(catalog,i.id)===s.space),total=catalog.totals.get(populationKey(group,s.space))??0;
  if(rows.filter(live).length>=Math.max(3,Math.ceil(total*2)))return false;
  const onGround=rows.filter(i=>i.location.type==="ground");
  if(onGround.length>=Math.max(2,Math.ceil(total*1.15)+1))return false;
  const target=catalog.targets.get(regionKey(group,s.template))??0;
  return onGround.filter(i=>chunkAt(i.x,i.z)===s.region).length<Math.max(1,target+1);
}
function reusable(state,rows){
  return rows.find(i=>i.location.type==="consumed"&&!Object.values(state.players).some(p=>consuming(p.foodAction,state.tick)&&p.foodAction.id===i.id));
}
function restoreIdentity(state,template,id,location,old=null){
  const next={...template,id,scale:[...template.scale],rotation:[...template.rotation],renewalCycle:state.tick,location};
  if(old){for(const key of Object.keys(old))if(!(key in next))delete old[key];Object.assign(old,next);}
  else state.items[id]=next;
}
function restockBasket(state,s){
  const basket=state.items[s.id],open=state.items[s.id+":open"],index=itemIndex(state);
  if(!basket||!open||basket.location.type!=="consumed"||!natural(open)||visible(state,basket))return null;
  if(index.members(s.id).some(i=>i.location.type==="basket"))return null;
  const family=basketLootKinds.flatMap(k=>index.kind(k)).filter(i=>i.id.startsWith(s.id+":"));
  if(family.filter(live).length>=renewalRules.livePerSource)return null;
  const find=basketFind(state.seed,s.id+":"+state.tick),prior=reusable(state,family.filter(i=>i.kind===find.kind)),
    id=prior?.id??s.id+":"+find.kind+"~"+state.tick,template={kind:find.kind,x:basket.x,z:basket.z,surfaceY:basket.surfaceY,supportId:basket.supportId,scale:[find.scale,find.scale,find.scale],rotation:[0,basket.rotation[1],0],burial:.035};
  restoreIdentity(state,template,id,{type:"basket",containerId:s.id},prior);
  open.location={type:"consumed"};basket.location={type:"ground"};
  return [basket.id,open.id,id];
}
export function advanceResourceGrowth(state,layout){
  initializeResourceGrowth(state,layout);
  const catalog=renewableSources(layout);observe(state,catalog);
  // Sort by due time only when jobs are ready; a blocked source is retried
  // later, leaving other depleted regions free to replenish.
  const due=Object.entries(state.resourceGrowth).filter(([,j])=>j.due!=null&&j.due<=state.tick).sort((a,b)=>a[1].due-b[1].due||a[0].localeCompare(b[0]));
  for(const [id] of due.slice(0,renewalRules.attemptsPerSecond)){
    const s=catalog.sources.get(id);if(!s){delete state.resourceGrowth[id];continue;}
    if(s.group==="basket"){
      const changed=restockBasket(state,s);
      if(changed){delete state.resourceGrowth[id];itemsChanged(state,changed);continue;}
    }else if(!visible(state,s.template)&&hasRoom(state,catalog,s)){
      const p=choosePoint(state,catalog,s);
      if(p){
        const old=reusable(state,itemIndex(state).resourceFamily(id)),next=old?.id??id+"~"+state.tick;
        restoreIdentity(state,p,next,{type:"ground"},old);
        state.resourceGrowth[id]={active:next};itemsChanged(state,[next]);continue;
      }
    }
    setDue(state,s,renewalRules.retrySeconds);
  }
}
