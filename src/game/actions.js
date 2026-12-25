// Timing and reachable distances are shared between authority and authored
// action poses. Poses may decorate these intervals, never extend authority.
// Hold chooses a different interaction; it never changes authoritative reach.
export const holdGestureMs=340,throwReach=4.5,pitReach=1.35;
export const reachSeconds=.18,recoverSeconds=.23,pickupContactSeconds=.14,pickupReach=.72;
export const throwArc={place:.025,behind:.52,underhand:.30,overhand:.65};
export const throwTiming={
  underhand:{duration:.38,release:.12},
  overhand:{duration:.43,release:.15},
  behind:{duration:.38,release:.12}
};
export function dropProfile(kind,position,yaw,point){
  const dx=point.x-position.x,dz=point.z-position.z,reach=Math.hypot(dx,dz);
  const align=reach>.03?(-Math.sin(yaw)*dx-Math.cos(yaw)*dz)/reach:1;
  const dy=Number.isFinite(point.surfaceY)?point.surfaceY-(position.y??point.surfaceY):0;
  const style=kind==="pot"||reach<.50&&align>-.30&&Math.abs(dy)<=.24?"place":dy>.30?"overhand":align<-.52&&reach<2?"behind":reach<1.65?"underhand":"overhand";
  const release=style==="place"?reachSeconds:throwTiming[style].release;
  const flight=style==="place"?.18:Math.min(.95,.28+reach*.16);
  const duration=Math.max(style==="place"?reachSeconds+recoverSeconds:throwTiming[style].duration,release+flight);
  return {style,reach,release,flight,duration,yaw:kind==="pot"?yaw:Math.atan2(dx,dz)};
}

// One brief upper-body food gesture. Inventory/servings commit at acceptance.
export const consumeTicks=38;
export const consuming=(action,tick)=>!!action&&tick<action.startTick+consumeTicks;
