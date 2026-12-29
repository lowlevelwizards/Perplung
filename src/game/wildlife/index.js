// Shared wildlife authority. Add a species only when it has a concrete
// habitat and behavior; presentation never owns its simulation.
import {generateFrogs,advanceFrogs,frogSample,frogRules} from "./frog.js";
import {generateRabbits,advanceRabbits,rabbitSample,rabbitRules} from "./rabbit.js";
import {generateBirds,advanceBirds,birdSample,birdRules} from "./bird.js";
import {generateDragonflies,advanceDragonflies,dragonflySample,dragonflyRules} from "./dragonfly.js";
import {generateButterflies,advanceButterflies,butterflySample,butterflyRules} from "./butterfly.js";
import {advanceFeatherFalls} from "./feathers.js";
import {wildlifeDecisionContext} from "./common.js";
import {syncFeedingContact} from "./feeding.js";
export const wildlifeSpecies=Object.freeze({
  frog:Object.freeze({generate:generateFrogs,advance:advanceFrogs,sample:frogSample,decisionTicks:frogRules.decisionTicks}),
  rabbit:Object.freeze({generate:generateRabbits,advance:advanceRabbits,sample:rabbitSample,decisionTicks:rabbitRules.decisionTicks}),
  bird:Object.freeze({generate:generateBirds,advance:advanceBirds,sample:birdSample,decisionTicks:birdRules.decisionTicks}),
  dragonfly:Object.freeze({generate:generateDragonflies,advance:advanceDragonflies,sample:dragonflySample,decisionTicks:dragonflyRules.decisionTicks}),
  butterfly:Object.freeze({generate:generateButterflies,advance:advanceButterflies,sample:butterflySample,decisionTicks:butterflyRules.decisionTicks})
});
const species=Object.values(wildlifeSpecies);
export function createWildlife(layout){
  const world={};for(const s of species)Object.assign(world,s.generate(layout,world));return world;
}
export function advanceWildlife(state,layout=null){
  if(!state.wildlife)return;
  if(state.tick%6===0)advanceFeatherFalls(state);
  let context;for(const s of species)if(state.tick%s.decisionTicks===0)s.advance(state,layout,context??=wildlifeDecisionContext(state));
}
export function sampleWildlife(entity,tick,out={}){
  return wildlifeSpecies[entity.species]?.sample(entity,tick,out);
}
// The graph, home and appearance regenerate from the same seed and
// versioned layout. Checkpoints/patches keep only mutable decisions.
export function wildlifeCheckpoint(wildlife){
  return Object.fromEntries(Object.entries(wildlife??{}).map(([id,f])=>[id,{node:f.node,serial:f.serial,yaw:f.yaw,action:f.action,calmUntil:f.calmUntil,roamTarget:f.roamTarget??null,...(f.livingHabitat?{lastHabitat:f.lastHabitat??null,settledUntil:f.settledUntil??0}:{}),...(f.species==="bird"||f.feeding||f.trust?{feeding:f.feeding??null,trust:f.trust??{},satedUntil:f.satedUntil??0,shedUntil:f.shedUntil??0}:{}),...(f.species==="frog"?{hunt:f.hunt??null,huntUntil:f.huntUntil??0}:{})}]));
}
export function restoreWildlife(wildlife,changes){
  for(const [id,change] of Object.entries(changes??{})){
    const f=wildlife[id];if(!f)continue;
    Object.assign(f,{node:change.node,serial:change.serial,yaw:change.yaw,action:change.action,calmUntil:change.calmUntil,roamTarget:change.roamTarget??null});
    if(f.livingHabitat){f.lastHabitat=change.lastHabitat??null;f.settledUntil=change.settledUntil??0;}
    if(f.species==="frog"){f.hunt=change.hunt??null;f.huntUntil=change.huntUntil??0;}
    if(f.species==="bird"||change.feeding||change.trust){
      f.trust=change.trust??{};f.satedUntil=change.satedUntil??0;f.shedUntil=change.shedUntil??0;syncFeedingContact(f,change.feeding);
    }
  }
  // A v79 save may be in mid-snap at a now-cosmetic firefly.
  // Retire only that invalid target; other wildlife decisions stay intact.
  for(const f of Object.values(wildlife))if(f.species==="frog"&&f.hunt&&!wildlife[f.hunt.id]){
    f.hunt=null;f.huntUntil=0;
    if(f.action.kind==="snap")f.action={...f.action,kind:"rest",from:f.node,to:f.node};
  }
  return wildlife;
}
