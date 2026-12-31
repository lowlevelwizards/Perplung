import {smooth} from "../math.js";
import {referenceGeography} from "./world-geography.js";

// Canonical landforms determine connectivity before ecology is placed.
// The high western shelf and its cross-cut are regional terrain, not bumps
// smoothed away by paths. Only the smaller local landforms yield to trails.
export function reliefLocal(feature,x,z){
  const dx=x-feature.x,dz=z-feature.z;
  return {u:dx*feature.c-dz*feature.s,v:dx*feature.s+dz*feature.c};
}
export function reliefWorld(feature,u,v){
  return {x:feature.x+u*feature.c+v*feature.s,z:feature.z-u*feature.s+v*feature.c};
}
const bermRidgeCenter=-.95,bermRidgeRadius=1.55,bermDitchCenter=1.15,bermDitchRadius=1.40;
function bermSection(u,v){
  const cross=u-.32*Math.sin(v*.8);
  return {cross,ridgeDistance:Math.abs(cross-bermRidgeCenter)/bermRidgeRadius,
    ditchDistance:Math.abs(cross-bermDitchCenter)/bermDitchRadius};
}
// The sculpted ridge crest is turf; the connected cut below it is soil.
// Use the actual berm cross-section instead of inferring color from the
// signed height (which passes through zero in the middle of the bank).
export function bermPaintProfile(f,x,z){
  const {u,v}=reliefLocal(f,x,z);
  if(Math.abs(v)>=f.length||Math.abs(u)>f.width)return null;
  const {cross,ridgeDistance}=bermSection(u,v),taper=smooth((1-Math.abs(v)/f.length)/.45),
    left=bermRidgeCenter-bermRidgeRadius,right=bermDitchCenter+bermDitchRadius;
  // Full turf over the raised crown, then a feather into the exposed face.
  const cap=1-smooth((ridgeDistance-.21)/.14),bank=smooth((cross-left+.14)/.52)*smooth((right+.14-cross)/.52),
    weight=smooth(taper/.60)*smooth((cross-left+.30)/.32)*smooth((right+.30-cross)/.32);
  return {soil:bank*(1-cap),weight};
}
export function reliefProfile(f,x,z){
  if(Math.abs(x-f.x)>f.radius||Math.abs(z-f.z)>f.radius)return 0;
  let {u,v}=reliefLocal(f,x,z);
  if(Math.abs(v)>=f.length||Math.abs(u)>f.width)return 0;
  if(f.kind==="shelf"){
    // Broad undulating elevated woodland. The north and south ends lower
    // over a long distance; the scalloped inner escarpment remains abrupt.
    u-=.70*Math.sin(v*.16)+.42*Math.sin(v*.39);
    const edge=u<0?f.west:f.east;
    const side=1-smooth((Math.abs(u)-(u<0?f.westTop:f.top))/edge);
    const ends=1-smooth((Math.abs(v)-27)/(f.length-27));
    return (f.height+.18*Math.sin(v*.27)+.16*Math.cos(u*.4+v*.12))*side*ends;
  }
  const taper=f.westLength?smooth((v+f.westLength)/2.4)*smooth((f.length-v)/1.6):
    smooth((1-Math.abs(v)/f.length)/(f.kind==="valley"?.68:f.kind==="bluff"?.81:f.kind==="ravine"?.68:.45));
  if(f.kind==="ravine"){
    u-=.42*Math.sin(v*.64)+.19*Math.sin(v*1.41);
    const floor=f.floor*(.91+.13*Math.cos(v*.55)),bank=f.bank*(1+.14*Math.sin(v*.47));
    const trough=1-smooth((Math.abs(u)-floor)/bank);
    const shoulder=(f.regional?0:.26)*(1-smooth(Math.abs(Math.abs(u)-(floor+bank+.32))/.75));
    return (-f.depth*trough+shoulder)*taper;
  }
  if(f.kind==="bluff"){
    u-=.36*Math.sin(v*.72)+.14*Math.cos(v*1.32);
    const edge=u<0?f.west:f.east;
    return f.height*(1-smooth((Math.abs(u)-f.top)/edge))*taper;
  }
  if(f.kind==="berm"){
    const {ridgeDistance,ditchDistance}=bermSection(u,v),ridge=1-smooth(ridgeDistance),ditch=1-smooth(ditchDistance);
    return (f.height*ridge-f.depth*ditch)*taper;
  }
  return -f.depth*(1-smooth(Math.abs(u)/f.width))*taper;
}
// Prepared transforms and related landforms belong to a single recipe.
export function compileRelief(geography){
  const landforms=Object.freeze(geography.landforms.map(f=>Object.freeze({...f,c:Math.cos(f.yaw),s:Math.sin(f.yaw),radius:Math.hypot(f.width,f.length)})));
  const byId=new Map(landforms.map(f=>[f.id,f])),localForms=landforms.filter(f=>!f.regional);
  const groups=geography.regionalGroups.map(g=>({base:byId.get(g.base),cut:byId.get(g.cut),outlet:g.outlet??0}));
  function localRelief(x,z){
    let height=0;for(const f of localForms)height+=reliefProfile(f,x,z);return height;
  }
  function regionalRelief(x,z){
    let total=0;
    for(const {base,cut,outlet} of groups){
      const h=reliefProfile(base,x,z);
      // Paired ravines cut a raised form down toward its drainage outlet.
      total+=cut?h+Math.max(0,h-outlet)*reliefProfile(cut,x,z)/cut.depth:h;
    }
    return total;
  }
  return {landforms,localRelief,regionalRelief,terrainRelief:(x,z)=>localRelief(x,z)+regionalRelief(x,z)};
}
export const {landforms,localRelief,regionalRelief,terrainRelief}=compileRelief(referenceGeography);
export const regionalCrossings=referenceGeography.crossings;
