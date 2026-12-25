// One shared world clock: the existing fixed simulation tick is authoritative.
// Cooking, fuel and locomotion continue to use simulation seconds, not game hours.
export const tickRate=60;
export const daySettings=Object.freeze({startHour:9,durationSeconds:18*60,tickRate});
export const wrapHour=hour=>((hour%24)+24)%24;
export function worldHour(tick,settings=daySettings){
  return wrapHour(settings.startHour+tick/settings.tickRate/settings.durationSeconds*24);
}
export function formatHour(hour){
  const minute=Math.floor(wrapHour(hour)*60+1e-7)%1440;
  return `${String(Math.floor(minute/60)).padStart(2,"0")}:${String(minute%60).padStart(2,"0")}`;
}
