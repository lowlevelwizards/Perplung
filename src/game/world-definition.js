import {geographyForWorld} from "../environment/world-geography.js";
import {terrainForGeography} from "../environment/terrain.js";

// The seed and layout version are the existing authoritative wire/save
// identity. Derived geometry remains out of checkpoints and room patches.
export const defaultSeed=0,layoutVersion=44,legacyDungeonVersion=44;
export const supportedLayoutVersions=Object.freeze([39,40,41,42,43,44]);
export function parseWorldSeed(value){
  const text=String(value??"").trim();
  if(!/^\d{1,10}$/.test(text))return null;
  const n=Number(text);
  return n<=0xffffffff?n:null;
}
export const seedFromUrl=url=>parseWorldSeed(new URL(url).searchParams.get("seed"))??defaultSeed;
export function previewWorldUrl(url,seed){
  if(parseWorldSeed(seed)!==seed)throw RangeError("Invalid world seed");
  const next=new URL(url);
  for(const key of ["server","room","create"])next.searchParams.delete(key);
  if(seed===defaultSeed)next.searchParams.delete("seed");else next.searchParams.set("seed",String(seed));
  return next;
}
// Old content-only dungeon upgrades are intentionally explicit. Future
// geographic versions must never reinterpret an existing world seed.
export const checkpointLayoutVersion=version=>version===42||version===43?legacyDungeonVersion:version;
export function worldDefinition(seed=defaultSeed,version=layoutVersion){
  if(parseWorldSeed(seed)!==seed||!supportedLayoutVersions.includes(version))throw RangeError("Invalid world identity");
  const geography=geographyForWorld(seed,version);
  return Object.freeze({seed,version,geography,terrain:terrainForGeography(geography)});
}
const definitions=new WeakMap();
export function definitionForLayout(layout){
  let definition=definitions.get(layout);
  if(!definition){
    definition=worldDefinition(layout.seed??defaultSeed,layout.version??layoutVersion);
    definitions.set(layout,definition);
  }
  return definition;
}
