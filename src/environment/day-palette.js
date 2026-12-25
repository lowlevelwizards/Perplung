import { clamp,lerp,smooth } from "../math.js";
import { wrapHour } from "../game/day-clock.js";

// Authored lighting anchors. Morning deliberately matches the original
// outdoor lighting, with the former background color at the horizon.
// Colors are sRGB-style authored display values, as in the existing materials.
const anchors=[
  [0,  "#354B79","#182641","#9AADE7","#526D83","#A9BDE8",.24,.26,"#273747",.65,"#53668B","#38475F",34,85,1],
  [4,  "#485786","#263049","#A5B7E4","#65778F","#B1C2E9",.27,.25,"#2C394B",.68,"#65758F","#46546E",30,85,.85],
  [5.5,"#BCA0B7","#6B80AC","#D2CBF1","#9FA0B0","#EBA9B0",.46,.15,"#4D4D65",.78,"#FFD5B9","#C59DAD",24,82,.23],
  [7,  "#F8CFAD","#8ACFE7","#F4E3DA","#B4C3A4","#FFCA92",.65,.46,"#39483F",.94,"#FFF0CE","#E2BDA9",24,90,0],
  [9,  "#7FD4E9","#55B8DD","#E4F0FF","#B2C3A4","#FFF0D0",.76,.60,"#23372F",1,"#FFF8E8","#C2DDE2",30,94,0],
  [12, "#A5E2EE","#64BDE6","#E4F0FF","#B2C3A4","#FFF0D0",.76,.60,"#23372F",1,"#FFFDF1","#C4E0E8",34,96,0],
  [16, "#A3D8D9","#6AB5DB","#E9E8EF","#BFC3A1","#FFDBA8",.73,.62,"#2B3B34",.98,"#FFF4D9","#D1D8D2",28,92,0],
  [18, "#F2AC8E","#8F8EBB","#D8B9D5","#9EA69B","#FFA05D",.57,.36,"#47434F",.83,"#FFDBAA","#C48798",23,82,0],
  [19.5,"#776992","#3B4B85","#A4A7D7","#7786A3","#B8A8EA",.37,.12,"#3C435E",.72,"#B29AC5","#62648F",24,80,.48],
  [21, "#405683","#1D2A50","#9CAFE0","#596F88","#A9BDE8",.26,.25,"#28384B",.66,"#65779C","#3D4D69",30,85,.94],
];
const colorNames=["horizon","zenith","fill","bounce","key","contact","cloudTop","cloudBottom"];
const scalarNames=["fillStrength","keyStrength","contactStrength","fogStart","fogEnd","stars"];
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const keys=anchors.map(([hour,horizon,zenith,fill,bounce,key,fillStrength,keyStrength,contact,contactStrength,cloudTop,cloudBottom,fogStart,fogEnd,stars])=>({hour,horizon:rgb(horizon),zenith:rgb(zenith),fill:rgb(fill),bounce:rgb(bounce),key:rgb(key),contact:rgb(contact),cloudTop:rgb(cloudTop),cloudBottom:rgb(cloudBottom),fillStrength,keyStrength,contactStrength,fogStart,fogEnd,stars}));
export function sampleDay(hour,out={}){
  hour=wrapHour(hour);let a=keys.at(-1),b=keys[0];
  for(let i=0;i<keys.length-1;i++)if(hour>=keys[i].hour&&hour<keys[i+1].hour){a=keys[i];b=keys[i+1];break;}
  const end=b.hour<=a.hour?b.hour+24:b.hour,t=smooth(((hour<a.hour?hour+24:hour)-a.hour)/(end-a.hour));
  for(const name of colorNames){const v=out[name]??(out[name]=[0,0,0]);for(let i=0;i<3;i++)v[i]=lerp(a[name][i],b[name][i],t);}
  for(const name of scalarNames)out[name]=lerp(a[name],b[name],t);
  // An art-directed tilted great-circle orbit. One reusable key light
  // follows the sun by day and the moon at night; it fades through zero
  // at the horizon, so the exchange never creates a directional pop.
  const phase=(hour-6)*Math.PI/12,c=Math.cos(phase),s=Math.sin(phase);
  const sun=out.sun??(out.sun=[0,0,0]),moon=out.moon??(out.moon=[0,0,0]),light=out.direction??(out.direction=[0,0,0]);
  sun[0]=.70710678*c+.255*s;sun[1]=.932*s;sun[2]=.70710678*c-.255*s;
  const n=Math.hypot(...sun);for(let i=0;i<3;i++){sun[i]/=n;moon[i]=-sun[i];light[i]=sun[1]>=0?sun[i]:moon[i];}
  out.keyStrength*=smooth(Math.abs(sun[1])/.18);
  out.daylight=clamp((sun[1]+.12)/.33,0,1);
  out.sunOpacity=smooth((sun[1]+.055)/.11);out.moonOpacity=smooth((moon[1]+.04)/.12)*(1-out.daylight*.75);
  out.twilight=Math.exp(-((sun[1]/.22)**2));
  out.effectBrightness=lerp(.42,1,smooth(out.daylight));out.hour=hour;
  return out;
}
