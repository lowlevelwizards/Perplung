import {smooth} from "../math.js";

// Canonical landforms determine connectivity before ecology is placed.
// The high western shelf and its cross-cut are regional terrain, not bumps
// smoothed away by paths. Only the smaller local landforms yield to trails.
export const landforms=Object.freeze([
  {id:"west-ravine",kind:"ravine",x:-17,z:-9,yaw:.19,length:9.5,width:3.8,depth:2.55,floor:.95,bank:1.35},
  {id:"woodland-bluff",kind:"bluff",x:-17,z:10,yaw:-.16,length:9.5,width:9.0,height:2.9,top:1.65,west:6.5,east:1.25},
  {id:"north-berm",kind:"berm",x:-15,z:-25,yaw:1.04,length:6.8,width:4.0,height:.82,depth:.66},
  {id:"south-valley",kind:"valley",x:-20,z:35,yaw:.48,length:10.5,width:7.2,depth:1.8},
  {id:"east-cut",kind:"ravine",x:27,z:-17,yaw:-.42,length:6.8,width:3.8,depth:1.85,floor:.8,bank:1.55},
  {id:"western-highwoods",kind:"shelf",regional:true,x:-32,z:0,yaw:0,length:44,width:16,height:5.8,top:9.2,westTop:13.6,west:2.4,east:2.25},
  {id:"highwoods-gorge",kind:"ravine",regional:true,x:-30.6,z:-6.0,yaw:Math.PI/2,length:14.5,westLength:10.8,width:6.2,depth:5.1,floor:1.40,bank:2.0},
  {id:"southern-hollow",kind:"valley",regional:true,x:-8,z:29,yaw:-.16,length:15,width:12,depth:2.7}
].map(f=>Object.freeze({...f,c:Math.cos(f.yaw),s:Math.sin(f.yaw),radius:Math.hypot(f.width,f.length)})));

// Real terrain trailheads, not interaction objects. Both ends are on
// safe ground and can later be used by installed traversal equipment.
export const regionalCrossings=Object.freeze({
  escarpment:Object.freeze({lower:Object.freeze([-19.65,20]),upper:Object.freeze([-23.6,20])}),
  gorge:Object.freeze({north:Object.freeze([-32.6,-11.15]),south:Object.freeze([-32.6,-1])})
});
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
const localForms=landforms.filter(f=>!f.regional);
const shelf=landforms.find(f=>f.id==="western-highwoods");
const gorge=landforms.find(f=>f.id==="highwoods-gorge");
const hollow=landforms.find(f=>f.id==="southern-hollow");
export function localRelief(x,z){
  let height=0;for(const f of localForms)height+=reliefProfile(f,x,z);return height;
}
export function regionalRelief(x,z){
  const height=reliefProfile(shelf,x,z);
  // The gorge cuts the shelf down to the underlying lowland, rather
  // than digging a closed pit at its mouth. Its east end drains out.
  const cut=Math.max(0,height-.40)*reliefProfile(gorge,x,z)/gorge.depth;
  return height+cut+reliefProfile(hollow,x,z);
}
export function terrainRelief(x,z){return localRelief(x,z)+regionalRelief(x,z);}
