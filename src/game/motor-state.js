import {pointSpace,forestSpace} from "./spaces.js";
import {stanceDimensions} from "./stance.js";
import {nearRock,supportOn} from "./collision.js";
import {hullById} from "./spatial.js";
import {groundSurface} from "../environment/terrain.js";
import {clamp,lerp,angleDelta} from "../math.js";

// One height-aware motor: planted strides and airborne traversal share the same state.
// All state is JSON data, including an in-progress step.
export const v=(x=0,z=0)=>({x,y:0,z}),add=(a,b)=>v(a.x+b.x,a.z+b.z),sub=(a,b)=>v(a.x-b.x,a.z-b.z);
export const scale=(a,n)=>v(a.x*n,a.z*n),length=a=>Math.hypot(a.x,a.z),distance=(a,b)=>length(sub(a,b)),dot=(a,b)=>a.x*b.x+a.z*b.z;
export const mix=(a,b,t)=>v(lerp(a.x,b.x,t),lerp(a.z,b.z,t));
export const cubic=(t,a,b)=>t*t*(3-2*t)+t*(1-t)**2*a-t*t*(1-t)*b;
export const other=side=>side==="L"?"R":"L";
export const walkDefaults={speed:1.15,stride:.30,height:.07};
export const {ankleY,width}=stanceDimensions;
const gaitCurve=[
  [.06,.23,.10,.025,0,.50],[.20,.55,.18,.040,0,.70],[.44,1.15,.30,.070,0,1],
  [.73,1.90,.40,.105,.54,1.12],[1,2.60,.46,.145,1,1.22]
];
export function gaitAt(input,settings=walkDefaults){
  const strength=clamp(input,.06,1);
  let i=1;while(i<gaitCurve.length-1&&strength>gaitCurve[i][0])i++;
  const a=gaitCurve[i-1],b=gaitCurve[i],t=(strength-a[0])/(b[0]-a[0]);
  const [,speed,stride,height,flight,energy]=a.map((n,k)=>lerp(n,b[k],t));
  return {speed:speed*settings.speed/walkDefaults.speed,stride:Math.min(.48,stride*settings.stride/walkDefaults.stride),
    height:Math.min(.16,height*settings.height/walkDefaults.height),flight,energy,
    name:strength<.32?"Relaxed walk":strength<.60?"Steady walk":strength<.86?"Jog":"Run"};
}
export const forward=a=>v(-Math.sin(a),-Math.cos(a));
export const lateral=(a,side,stance=1)=>v(Math.cos(a)*width*stance*(side==="L"?1:-1),-Math.sin(a)*width*stance*(side==="L"?1:-1));
export const absoluteFoot=(center,a,side,stance=1)=>add(center,lateral(a,side,stance));
// Balance depends on authoritative support, never nearby scenery.
export const logSupport=(m,obstacles)=>m.supportId!=="ground"&&hullById(obstacles,m.supportId)?.kind==="log";
export function footPivot(anchor,a,pitch){
  const z=pitch>=0?.081:-.193;
  const lift=-ankleY*(1-Math.cos(pitch))+z*Math.sin(pitch);
  const dz=z*(1-Math.cos(pitch))+ankleY*Math.sin(pitch);
  return {point:add(anchor,v(dz*Math.sin(a),dz*Math.cos(a))),lift,pitch,yaw:a};
}
export function createMotion(x=0,z=0,yaw=0,obstacles=null){
  const position={x,y:groundSurface(obstacles,x,z).y,z},feet={};
  for(const side of ["L","R"]){
    const point=absoluteFoot(position,yaw,side);point.y=groundSurface(obstacles,point.x,point.z).y;
    feet[side]={point,supportId:"ground",yaw,lift:0,pitch:0,heel:0,grounded:true};
  }
  return {position,yaw,feet, ...(pointSpace(position)!==forestSpace&&pointSpace(position)?{spaceId:pointSpace(position)}:{}),supportId:"ground",velocityY:0,traversal:null,traversalSerial:0,lastJumpId:0,jumpBuffer:0,
    step:null,next:"L",walking:false,edgeTime:0,edgeDir:null,logTravel:0,pace:0,slopeMomentum:0,runGrade:0,lastSpeed:0,lastFlight:0,lastEnergy:0,lastTurn:0,lastVelocity:v(),idleTime:0,idleShift:0};
}
// Reserve once, then commit. The motor remains the sole movement owner.
export function beginHand(m,plan){
  m.traversal={...plan,id:++m.traversalSerial};m.step=null;m.walking=false;
  m.supportId=null;m.supportLost=false;m.velocityY=0;m.idleTime=0;m.logTravel=0;m.autoProbe=null;m.autoLaunch=null;
}
export function shouldProbe(m,obstacles,requested,yaw,air=false){
  if(!obstacles?.length||!nearRock(obstacles,m.position,requested,.50))return false;
  const p=m.autoProbe,pos=m.position;
  if(p&&p.air===air&&Math.abs(p.y-pos.y)<(air?.020:.07)&&Math.hypot(p.x-pos.x,p.z-pos.z)<(air?.040:.065)&&Math.abs(angleDelta(p.yaw,yaw))<(air?.12:.18)&&p.next===m.next&&p.supportId===m.supportId)return false;
  m.autoProbe={x:pos.x,y:pos.y,z:pos.z,yaw,air,next:m.next,supportId:m.supportId};
  return true;
}
export function supportedEnd(obstacles,id,start,end){
  if(supportOn(obstacles,id,end.x,end.z,true))return end;
  let a=0,b=1;
  for(let i=0;i<8;i++){const t=(a+b)*.5,q=mix(start,end,t);if(supportOn(obstacles,id,q.x,q.z,true))a=t;else b=t;}
  return mix(start,end,Math.max(0,a-.025));
}
export function settleFeet(m,obstacles){
  for(const side of ["L","R"]){
    let point=absoluteFoot(m.position,m.yaw,side,logSupport(m,obstacles)?.68:1),contact=supportOn(obstacles,m.supportId,point.x,point.z);
    if(!contact){point=add(m.position,scale(lateral(m.yaw,side),.50));contact=supportOn(obstacles,m.supportId,point.x,point.z);}
    point.y=contact?.y??m.position.y;
    m.feet[side]={point,supportId:m.supportId,yaw:m.yaw,lift:0,pitch:0,heel:0,grounded:true};
  }
}
export function takeoffFeet(m){
  const s=m.step,out={},c=Math.cos(m.yaw),sn=Math.sin(m.yaw);
  for(const side of ["L","R"]){
    const f=m.feet[side],swing=s?.swing===side;
    const p=(swing?s?.swingPoint:s?.supportPoint)??f.point,lift=(swing?s?.swingLift:s?.supportLift)??f.lift??0;
    const dx=p.x-m.position.x,dz=p.z-m.position.z;
    out[side]={x:dx*c-dz*sn,y:(p.y??m.position.y)-m.position.y+lift,z:dx*sn+dz*c};
  }
  return out;
}
