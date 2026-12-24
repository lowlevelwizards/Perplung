// Serializable campfire rules: no scene, meshes, UI, or wall-clock dependence.
// Local play calls these directly; a future host can execute the same rules.
export function createCampfireState(){
  return {fuel:[],lit:false,ember:0,potId:null,potYaw:0};
}
export function addFuel(state,id){
  if(typeof id!=="string"||state.fuel.length>=5||state.fuel.some(f=>f.id===id))return false;
  state.fuel.push({id,remaining:1,exposure:0});return true;
}
export function takeFuel(state){
  if(state.lit||!state.fuel.length||state.fuel.length>=3)return null;
  return state.fuel.pop().id;
}
export function placePot(state,id,yaw){
  if(state.potId!==null||typeof id!=="string"||!Number.isFinite(yaw))return false;
  state.potId=id;state.potYaw=yaw;return true;
}
export function takePot(state){
  const id=state.potId;state.potId=null;return id;
}
export function light(state){
  if(state.lit||state.fuel.length<3)return false;
  state.lit=true;state.ember=0;return true;
}
export function toggle(state){
  if(!state.lit)return light(state);
  state.lit=false;state.ember=1;return true;
}
// Advance by simulation elapsed time. Return the exact consumed item ID so
// the world can remove it and the presentation can settle the remaining stack.
export function advance(state,dt){
  if(!state.lit){
    state.ember=Math.max(0,state.ember-dt/9);return null;
  }
  for(const f of state.fuel)f.exposure=Math.min(1,f.exposure+dt/45);
  const first=state.fuel[0];
  first.remaining=Math.max(0,first.remaining-dt/24);
  if(first.remaining>1e-6)return null;
  state.fuel.shift();
  if(!state.fuel.length){state.lit=false;state.ember=1;}
  return first.id;
}
export const strength=state=>Math.min(1.4,Math.pow(state.fuel.reduce((n,f)=>n+f.remaining,0)/3,.66));
