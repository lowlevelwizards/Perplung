// Food offerings and social memory are shared authoritative data. A meal
// consumes the existing item identity; animation never grants food or trust.
import {itemIndex,itemsChanged} from "../item-index.js";
import {distance,stepsTo,visitorSpeed,quietLinkClear} from "./common.js";
import {reverseLink} from "./habitats.js";
import {tickRate} from "../day-clock.js";

const offeredKinds=new Set(["berry"]);
export const foodRules=Object.freeze({notice:5.8,expires:120*tickRate,sated:24*tickRate,trustMax:4,trustEntries:8});
const groundFood=item=>item&&offeredKinds.has(item.kind)&&item.location?.type==="ground"&&item.supportId==="ground";
export function markWildlifeOffers(state,player,ids){
  const offers=state.wildlifeOffers??={};let marked=false;
  for(const id of ids){
    const item=state.items[id];if(!groundFood(item))continue;
    offers[id]={owner:player.id,tick:state.tick,x:item.x,z:item.z};marked=true;
  }
  if(!marked)return;
  // Offers are temporary intent, not a permanent second item index.
  pruneWildlifeOffers(state);
  for(const [id] of Object.entries(offers).sort((a,b)=>a[1].tick-b[1].tick).slice(0,Math.max(0,Object.keys(offers).length-48)))delete offers[id];
}
export function pruneWildlifeOffers(state){
  for(const [id,offer] of Object.entries(state.wildlifeOffers??{}))if(state.tick-offer.tick>foodRules.expires||!groundFood(state.items[id]))delete state.wildlifeOffers[id];
}
export function revokeWildlifeOffer(state,id){if(state.wildlifeOffers)delete state.wildlifeOffers[id];}
function validOffer(state,id,expected=null){
  const offer=state.wildlifeOffers?.[id],item=state.items?.[id];
  if(!offer||!groundFood(item)||state.tick-offer.tick>foodRules.expires||
    expected&&(expected.offerTick!==offer.tick||expected.owner!==offer.owner||distance(item,expected.food)>.13))return null;
  return {offer,item};
}
export function quietFoodOwner(state,owner,point,range=8){
  const p=state.players?.[owner];if(!p?.connected||p.transfer||visitorSpeed(p.motion)>.65)return false;
  const d=distance(p.motion.position,point);
  return d>=(p.resting?.70:.85)&&d<=range&&Math.abs(p.motion.position.y-(point.y??point.surfaceY??0))<2.4;
}
export function foodApproachSafe(state,owner,point){
  const p=state.players?.[owner];
  if(!p?.connected||distance(p.motion.position,point)>8||Math.abs(p.motion.position.y-(point.y??point.surfaceY??0))>2.4)return true;
  return quietFoodOwner(state,owner,point);
}
export function findWildlifeOffers(state,f,others,acceptedKinds){
  if((f.satedUntil??0)>state.tick||!Object.keys(state.wildlifeOffers??{}).length)return [];
  const here=f.nodes[f.node];
  return itemIndex(state).near(here.x,here.z,foodRules.notice)
    .filter(i=>acceptedKinds.includes(i.kind)&&groundFood(i)&&distance(here,i)<foodRules.notice&&
      !others.some(o=>o!==f&&o.feeding?.id===i.id&&!o.feeding.consumed&&!o.feeding.withdraw)&&validOffer(state,i.id))
    .sort((a,b)=>distance(here,a)-distance(here,b)||a.id.localeCompare(b.id))
    .map(item=>({item,offer:state.wildlifeOffers[item.id]}));
}
export function feedingOfferValid(state,f){
  const plan=f.feeding;
  if(!plan||plan.consumed||plan.withdraw||state.tick>plan.until)return false;
  const found=validOffer(state,plan.id,plan);
  return !!found&&foodApproachSafe(state,plan.owner,plan.food);
}
export function trustLevel(f,id){return f.trust&&Object.hasOwn(f.trust,id)?f.trust[id]:0;}
function earnTrust(f,id){
  const trust=f.trust??={};
  if(!Object.hasOwn(trust,id)&&Object.keys(trust).length>=foodRules.trustEntries){
    const oldest=Object.keys(trust).sort((a,b)=>trust[a]-trust[b]||a.localeCompare(b))[0];delete trust[oldest];
  }
  trust[id]=Math.min(foodRules.trustMax,trustLevel(f,id)+1);
}
export function consumeWildlifeOffer(state,f){
  if(!feedingOfferValid(state,f))return false;
  const p=f.feeding,a=f.action,here=f.nodes[f.node];
  if(f.node!==p.index||!here||distance(here,p.food)>.36||a.kind!=="foodEat"||state.tick<a.startTick+(a.endTick-a.startTick)*.52)return false;
  const found=validOffer(state,p.id,p);
  // Transaction is synchronous and checks the same item again. A second
  // bird or a player retrieving it can never consume an already changed ID.
  if(!found)return false;
  found.item.location={type:"consumed"};revokeWildlifeOffer(state,p.id);itemsChanged(state,[p.id]);
  f.feeding={...p,consumed:true};f.satedUntil=state.tick+foodRules.sated;
  if(quietFoodOwner(state,p.owner,p.food))earnTrust(f,p.owner);return true;
}
const rulesCache=new WeakMap();
export function trustedRules(f,id,base,actor=null){
  const level=Math.min(foodRules.trustMax,trustLevel(f,id)),seated=!!actor?.resting;
  if(!level&&!seated)return base;
  let tiers=rulesCache.get(base);if(!tiers){
    tiers=Array.from({length:(foodRules.trustMax+1)*2},(_,i)=>{
      const n=Math.floor(i/2),sit=i%2;
      return n===0&&!sit?base:{...base,stillAlarm:base.stillAlarm*(1-.09*n-.12*sit),
        walkAlarm:base.walkAlarm*(1-.075*n),curiosityRange:base.curiosityRange+.42*n+.4*sit,
        curiosityStop:Math.max(.55,base.curiosityStop-.07*n-.10*sit)};
    });
    rulesCache.set(base,tiers);
  }
  return tiers[level*2+(seated?1:0)];
}
export function familiarVisitor(f,players,range=6){
  const here=f.nodes[f.node];let best=null,d=range;
  for(const p of players){if(trustLevel(f,p.id)<2||visitorSpeed(p.motion)>.65)continue;
    const v=distance(here,p.motion.position);if(v>1.15&&v<d&&Math.abs(here.y-p.motion.position.y)<1.8){d=v;best=p.motion.position;}}
  return best;
}
// One temporary contact, appended to the stable seeded graph. Only the
// authoritative bounded route is sent; clients rehydrate the same node.
const routeCache=new WeakMap(),sharedContacts=new WeakMap();
export function installFeedingContact(f,plan){
  if(!plan)return;
  const n=plan.index;
  if(f.nodes[n]?.temporaryFood)return;
  if(n!==f.nodes.length)throw Error("Invalid wildlife food contact");
  if(f.livingHabitat){
    sharedContacts.set(f,{nodes:f.nodes,links:f.links});
    f.nodes=f.nodes.slice();f.links=f.links.slice();
    for(const l of plan.links)f.links[l.to]=f.links[l.to].slice();
  }
  f.nodes.push({...plan.contact,temporaryFood:true});
  f.links.push(plan.links.map(l=>({...l})));
  for(const l of plan.links)f.links[l.to].push(reverseLink({...l,bend:l.bend??0},n));
  routeCache.delete(f);
}
function detachFeedingContact(f,plan){
  const n=plan.index;
  const shared=sharedContacts.get(f);
  if(shared){f.nodes=shared.nodes;f.links=shared.links;sharedContacts.delete(f);routeCache.delete(f);return;}
  if(f.nodes[n]?.temporaryFood&&n===f.nodes.length-1){
    for(const l of f.links[n])f.links[l.to]=f.links[l.to].filter(e=>e.to!==n);
    f.nodes.pop();f.links.pop();
  }
  routeCache.delete(f);
}
export function clearFeedingContact(f){
  const plan=f.feeding;if(!plan)return true;
  const n=plan.index;
  if(f.node===n||f.action.from===n||f.action.to===n)return false;
  detachFeedingContact(f,plan);f.feeding=null;return true;
}
export function syncFeedingContact(f,plan){
  const old=f.feeding;
  if(old&&(!plan||old.index!==plan.index||old.id!==plan.id||old.offerTick!==plan.offerTick||old.token!==plan.token))detachFeedingContact(f,old);
  f.feeding=plan??null;
  if(plan)installFeedingContact(f,plan);
}
export function foodRoute(f,others,players,rules){
  const plan=f.feeding;if(!plan)return null;
  let cached=routeCache.get(f);
  if(!cached||cached.plan!==plan){cached={plan,steps:stepsTo(f,(_p,i)=>i===plan.index)};routeCache.set(f,cached);}
  let best=null,score=-Infinity;
  for(const l of f.links[f.node]){
    const path=cached.steps[l.to];if(path<0||path>=cached.steps[f.node]||!quietLinkClear(f,l,players,rules))continue;
    const p=f.nodes[l.to];
    if(others.some(o=>o!==f&&distance(p,o.nodes[o.action.to])<.35))continue;
    const value=-path*8+(l.kind==="hop"?2:0)-distance(p,f.nodes[f.node])*.3;
    if(value>score){best=l;score=value;}
  }
  return best;
}
