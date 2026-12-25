// Fruit grows back at its original authored attachment after a deterministic
// delay. The bush is a source, not the owner of a picked item. If a previous
// fruit is still in someone's pocket or on the ground, grow a fresh identity.
import { tickRate } from "./day-clock.js";
import { consuming } from "./actions.js";
import { itemsChanged } from "./item-index.js";
export const berryGrowthSeconds=Object.freeze([100,180]);
export const berrySource=id=>id.split("~")[0];

export function scheduleBerryGrowth(state,item){
  if(item.kind!=="berry"||item.location.type!=="ground"||!item.supportId?.startsWith("bush:"))return;
  const source=berrySource(item.id);
  let hash=(state.seed^state.tick)>>>0;
  for(const c of source)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
  const [min,max]=berryGrowthSeconds,delay=min+hash%(max-min+1);
  state.berryGrowth[source]={due:state.tick+delay*tickRate};
}

const sources=new WeakMap();
function sourceMap(layout){
  let map=sources.get(layout);
  if(!map){map=new Map(layout.items.filter(i=>i.kind==="berry").map(i=>[i.id,i]));sources.set(layout,map);}
  return map;
}
export function advanceBerryGrowth(state,layout){
  const pending=state.berryGrowth;if(!pending)return;
  const grown=[];
  for(const [source,job] of Object.entries(pending)){
    if(state.tick<job.due)continue;
    const template=sourceMap(layout).get(source);if(!template){delete pending[source];continue;}
    const family=Object.values(state.items).filter(i=>i.kind==="berry"&&berrySource(i.id)===source);
    // Safety invariant: at most one live crop at a source. Harvested,
    // dropped or held members of the family do not use the attachment.
    if(family.some(i=>i.location.type==="ground"&&i.supportId===template.supportId)){delete pending[source];continue;}
    const reusable=family.find(i=>i.location.type==="consumed"&&!Object.values(state.players).some(p=>p.foodAction?.id===i.id&&consuming(p.foodAction,state.tick)));
    const id=reusable?.id??source+"~"+state.tick;
    const next={...template,id,scale:[...template.scale],rotation:[...template.rotation],location:{type:"ground"}};
    if(reusable)Object.assign(reusable,next);else state.items[id]=next;
    delete pending[source];grown.push(id);
  }
  if(grown.length)itemsChanged(state,grown);
}
