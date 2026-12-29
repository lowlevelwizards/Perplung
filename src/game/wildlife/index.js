// Shared wildlife authority. Add a species only when it has a concrete
// habitat and behavior; presentation never owns its simulation.
import {generateFrogs,advanceFrogs,frogSample,frogRules} from "./frog.js";
import {generateRabbits,advanceRabbits,rabbitSample,rabbitRules} from "./rabbit.js";
import {generateBirds,advanceBirds,birdSample,birdRules} from "./bird.js";
import {advanceFeatherFalls} from "./feathers.js";
import {syncFeedingContact} from "./feeding.js";
export const wildlifeSpecies=Object.freeze({
  frog:Object.freeze({generate:generateFrogs,advance:advanceFrogs,sample:frogSample,decisionTicks:frogRules.decisionTicks}),
  rabbit:Object.freeze({generate:generateRabbits,advance:advanceRabbits,sample:rabbitSample,decisionTicks:rabbitRules.decisionTicks}),
  bird:Object.freeze({generate:generateBirds,advance:advanceBirds,sample:birdSample,decisionTicks:birdRules.decisionTicks})
});
export function createWildlife(layout){
  return Object.assign({},...Object.values(wildlifeSpecies).map(s=>s.generate(layout)));
}
export function advanceWildlife(state,layout=null){
  if(!state.wildlife)return;
  if(state.tick%6===0)advanceFeatherFalls(state);
  for(const s of Object.values(wildlifeSpecies))if(state.tick%s.decisionTicks===0)s.advance(state,layout);
}
export function sampleWildlife(entity,tick,out={}){
  return wildlifeSpecies[entity.species]?.sample(entity,tick,out);
}
// The graph, home and appearance regenerate from the same seed and
// versioned layout. Checkpoints/patches keep only mutable decisions.
export function wildlifeCheckpoint(wildlife){
  return Object.fromEntries(Object.entries(wildlife??{}).map(([id,f])=>[id,{node:f.node,serial:f.serial,yaw:f.yaw,action:f.action,calmUntil:f.calmUntil,roamTarget:f.roamTarget??null,...(f.species==="bird"||f.feeding||f.trust?{feeding:f.feeding??null,trust:f.trust??{},satedUntil:f.satedUntil??0,shedUntil:f.shedUntil??0}:{})}]));
}
export function restoreWildlife(wildlife,changes){
  for(const [id,change] of Object.entries(changes??{})){
    const f=wildlife[id];if(!f)continue;
    Object.assign(f,{node:change.node,serial:change.serial,yaw:change.yaw,action:change.action,calmUntil:change.calmUntil,roamTarget:change.roamTarget??null});
    if(f.species==="bird"||change.feeding||change.trust){
      f.trust=change.trust??{};f.satedUntil=change.satedUntil??0;f.shedUntil=change.shedUntil??0;syncFeedingContact(f,change.feeding);
    }
  }
  return wildlife;
}
