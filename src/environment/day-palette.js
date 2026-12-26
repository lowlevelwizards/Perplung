import { clamp,lerp,smooth } from "../math.js";
import { wrapHour } from "../game/day-clock.js";

// Color-script the whole day together: sky (horizon/middle/zenith),
// hemisphere fill and ground bounce, direct light, contact shadows,
// clouds, and the color of the light around the sun. All ten looks
// share one clock and interpolate continuously, not ten lighting rigs.
// Morning preserves the established cheerful woodland look.
const anchors=[
  // hour, name, horizon, middle, zenith, fill, bounce, key, fill/key power,
  // contact + opacity, cloud top/bottom, fog start/end, stars, effect light, sun glow
  [0,    "Midnight",  "#18253F","#101A35","#080E23","#7792CF","#26304D","#91B4F6",.16,.17,"#182039",.82,"#28334B","#151D32",10,37,1,.24,"#BAC6FF"],
  [4.75, "Dawn",      "#D695AA","#8272AC","#3D5389","#D3B9F5","#776D9A","#FFC0BA",.40,.20,"#4A405E",.73,"#E6A1B7","#8D77A5",23,81,.48,.56,"#FF9FBA"],
  [6.40, "Sunrise",   "#FFD1A1","#F0ACB5","#77ABD8","#F5D8EF","#B8A5BE","#FFB966",.61,.52,"#64536C",.86,"#FFF3C9","#E5A1A5",24,88,0,.80,"#FFAD69"],
  [9,    "Morning",   "#7FD4E9","#6AC6E2","#55B8DD","#E4F0FF","#B2C3A4","#FFF0D0",.76,.60,"#23372F",1,"#FFF8E8","#C2DDE2",30,94,0,1,"#FFE8B3"],
  [12,   "Noon",      "#B1EAF2","#77D4EC","#3DAEE6","#E2F5FF","#AAD3BD","#FFF9E6",.79,.67,"#24544D",.94,"#FFFFF2","#AEDCEC",38,99,0,1,"#FFF5CF"],
  [15,   "Afternoon", "#D0E6CD","#9ED9DA","#5DA8D7","#F9E8CB","#B9B6AB","#FFD49B",.73,.65,"#544D65",.98,"#FFF2C2","#C8C8CA",31,94,0,.98,"#FFD08B"],
  [17.55,"Sunset",    "#FFB36D","#E888A7","#7469AA","#F4BDE6","#8F83B2","#FF994C",.58,.55,"#625071",.91,"#FFD19A","#B96791",23,84,0,.85,"#FF884F"],
  [18.65,"Twilight",  "#DF83B6","#8469B1","#3D4B91","#CEAFFA","#6C6C9B","#F0B8EA",.43,.10,"#493C69",.79,"#E2A1CF","#735F99",23,80,.22,.66,"#F991B6"],
  [19.85,"Dusk",      "#45547E","#2F416C","#1B284C","#9DAFEF","#3E486F","#A6B8F4",.26,.18,"#28334F",.78,"#56658C","#35435F",17,58,.78,.39,"#B8A3EA"],
  [21.5, "Night",     "#253752","#192847","#0E1831","#779DD9","#344261","#A2C1F8",.20,.20,"#202E46",.78,"#384963","#232E47",12,44,.98,.29,"#AECEFF"],
];
const colorNames=["horizon","middle","zenith","fill","bounce","key","contact","cloudTop","cloudBottom","sunGlow"];
const scalarNames=["fillStrength","keyStrength","contactStrength","fogStart","fogEnd","stars","effectBrightness"];
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const keys=anchors.map(([hour,name,horizon,middle,zenith,fill,bounce,key,fillStrength,keyStrength,contact,contactStrength,cloudTop,cloudBottom,fogStart,fogEnd,stars,effectBrightness,sunGlow])=>({hour,name,horizon:rgb(horizon),middle:rgb(middle),zenith:rgb(zenith),fill:rgb(fill),bounce:rgb(bounce),key:rgb(key),contact:rgb(contact),cloudTop:rgb(cloudTop),cloudBottom:rgb(cloudBottom),sunGlow:rgb(sunGlow),fillStrength,keyStrength,contactStrength,fogStart,fogEnd,stars,effectBrightness}));
export const dayLooks=Object.freeze(keys.map(({hour,name})=>Object.freeze({hour,name})));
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
  out.keyStrength*=smooth(Math.abs(sun[1])/.12);
  out.daylight=clamp((sun[1]+.12)/.33,0,1);
  out.sunOpacity=smooth((sun[1]+.055)/.11);out.moonOpacity=smooth((moon[1]+.04)/.12)*(1-out.daylight*.75);
  out.twilight=Math.exp(-((sun[1]/.22)**2));
  out.look=t<.5?a.name:b.name;out.hour=hour;
  return out;
}
