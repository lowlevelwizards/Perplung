import {wildlifeCheckpoint} from "./wildlife/index.js";
// A compact checkpoint stores only authoritative changes from a versioned
// seed. The runtime still uses the same item table and rules in every mode.
const baselineCache=new WeakMap();
const changeKeys=["kind","x","z","rotation","burial","supportId","surfaceY","cooked","fuelTicks","burnUntil","renewalCycle","location","rope"];
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function rememberSeededItems(state,layout){
  baselineCache.set(state,new Map(layout.items.map(i=>[i.id,{...i,location:{type:"ground"}}])));
}
export function itemOverride(state,item){
  const base=baselineCache.get(state)?.get(item.id);
  if(!base)return {full:item}; // Explicitly created items can be preserved too.
  const change={};
  for(const key of changeKeys)if(!equal(item[key],base[key]))change[key]=item[key];
  return Object.keys(change).length?change:null;
}
export function changedSeededItems(state){
  const out={};
  for(const item of Object.values(state.items)){const change=itemOverride(state,item);if(change)out[item.id]=change;}
  return out;
}
export function compactWorld(state){
  const {items,wildlife,...rest}=state;
  return JSON.parse(JSON.stringify({...rest,wildlife:wildlifeCheckpoint(wildlife),format:"seed+changes",changes:changedSeededItems(state)}));
}
export function applyWorldChanges(state,changes){
  for(const [id,change] of Object.entries(changes??{})){
    if(change.full){state.items[id]=JSON.parse(JSON.stringify(change.full));continue;}
    const item=state.items[id];if(!item)throw Error("Unknown seeded item in checkpoint: "+id);
    Object.assign(item,JSON.parse(JSON.stringify(change)));
  }
  return state;
}
