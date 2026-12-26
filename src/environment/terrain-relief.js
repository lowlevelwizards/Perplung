import {smooth} from "../math.js";

// A few authored geological profiles, not a noisy second terrain generator.
// Coordinates belong to the canonical landscape, so every room has the same
// physical routes. Broad ends are the natural walkaround alternatives.
export const landforms=Object.freeze([
  {id:"west-ravine",kind:"ravine",x:-17,z:-9,yaw:.19,length:9.5,width:3.8,depth:2.55,floor:.95,bank:1.35},
  {id:"woodland-bluff",kind:"bluff",x:-17,z:10,yaw:-.16,length:9.5,width:9.0,height:2.9,top:1.65,west:6.5,east:1.25},
  {id:"north-berm",kind:"berm",x:-15,z:-25,yaw:1.04,length:6.8,width:4.0,height:.82,depth:.66},
  {id:"south-valley",kind:"valley",x:-20,z:35,yaw:.48,length:10.5,width:7.2,depth:1.8},
  {id:"east-cut",kind:"ravine",x:27,z:-17,yaw:-.42,length:6.8,width:3.8,depth:1.85,floor:.8,bank:1.55}
].map(f=>Object.freeze({...f,c:Math.cos(f.yaw),s:Math.sin(f.yaw),radius:Math.hypot(f.width,f.length)})));

export function reliefLocal(feature,x,z){
  const dx=x-feature.x,dz=z-feature.z;
  return {u:dx*feature.c-dz*feature.s,v:dx*feature.s+dz*feature.c};
}
export function reliefWorld(feature,u,v){
  return {x:feature.x+u*feature.c+v*feature.s,z:feature.z-u*feature.s+v*feature.c};
}
export function reliefProfile(f,x,z){
  if(Math.abs(x-f.x)>f.radius||Math.abs(z-f.z)>f.radius)return 0;
  let {u,v}=reliefLocal(f,x,z);
  if(Math.abs(v)>=f.length||Math.abs(u)>f.width)return 0;
  const taper=smooth((1-Math.abs(v)/f.length)/(f.kind==="valley"?.68:f.kind==="bluff"?.81:f.kind==="ravine"?.68:.45));
  if(f.kind==="ravine"){
    u-=.42*Math.sin(v*.64)+.19*Math.sin(v*1.41);
    const floor=f.floor*(.91+.13*Math.cos(v*.55)),bank=f.bank*(1+.14*Math.sin(v*.47));
    const trough=1-smooth((Math.abs(u)-floor)/bank);
    const shoulder=.26*(1-smooth(Math.abs(Math.abs(u)-(floor+bank+.32))/.75));
    return (-f.depth*trough+shoulder)*taper;
  }
  if(f.kind==="bluff"){
    u-=.36*Math.sin(v*.72)+.14*Math.cos(v*1.32);
    const edge=u<0?f.west:f.east;
    return f.height*(1-smooth((Math.abs(u)-f.top)/edge))*taper;
  }
  if(f.kind==="berm"){
    u-=.32*Math.sin(v*.8);
    const ridge=1-smooth(Math.abs(u+.95)/1.55),ditch=1-smooth(Math.abs(u-1.15)/1.40);
    return (f.height*ridge-f.depth*ditch)*taper;
  }
  return -f.depth*(1-smooth(Math.abs(u)/f.width))*taper;
}
export function terrainRelief(x,z){
  let height=0;for(const f of landforms)height+=reliefProfile(f,x,z);return height;
}
