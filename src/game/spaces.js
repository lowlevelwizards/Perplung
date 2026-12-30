// Disjoint coordinate charts let the existing spatial indices, IK, item
// ownership and authority work unchanged across spaces. No global "current
// scene": two players can occupy different charts in the same world.
export const forestSpace="forest",caveSpace="limestone-cave";
export const forestExtent=48,caveOrigin=96;
export const caveSections=Object.freeze([
  [0,-.55,.9,-.34],[1.0,-.55,1.65,-.34],[2.6,-.5,2.6,-.34],
  [4.4,.15,3.05,-.30],[6.5,.4,2.65,-.23],[8.3,.85,2.10,-.10],
  [9.8,.68,1.18,-.03],[11.2,.12,1.04,.04],[12.6,0,1.03,.08],[14,0,1.03,.09]
].map(Object.freeze));
const bounds=Object.freeze({minX:caveOrigin-2,maxX:caveOrigin+16,minZ:-6,maxZ:6});
export const caveBounds=bounds;
export const isCaveChart=(x,z)=>x>=bounds.minX&&x<=bounds.maxX&&z>=bounds.minZ&&z<=bounds.maxZ;
export function spaceAt(x,z){
  if(!Number.isFinite(x)||!Number.isFinite(z))return null;
  if(Math.abs(x)<=forestExtent&&Math.abs(z)<=forestExtent)return forestSpace;
  return isCaveChart(x,z)?caveSpace:null;
}
export const pointSpace=p=>p?spaceAt(p.x,p.z):null;
export const sameSpace=(a,b)=>!!pointSpace(a)&&pointSpace(a)===pointSpace(b);
export function caveSection(x){
  const local=Math.max(0,Math.min(14,x-caveOrigin));
  let i=1;while(i<caveSections.length-1&&local>caveSections[i][0])i++;
  const a=caveSections[i-1],b=caveSections[i],t=(local-a[0])/(b[0]-a[0]);
  return {center:a[1]+(b[1]-a[1])*t,width:a[2]+(b[2]-a[2])*t,y:a[3]+(b[3]-a[3])*t};
}
export const caveFloor=x=>caveSection(x).y;
export function caveContains(x,z,margin=0){
  const s=caveSection(x);return x>=caveOrigin+margin&&x<=caveOrigin+14-margin&&Math.abs(z-s.center)<=s.width-margin;
}
export function spaceBounds(p,margin=.25){
  return pointSpace(p)===caveSpace?{minX:bounds.minX+margin,maxX:bounds.maxX-margin,minZ:bounds.minZ+margin,maxZ:bounds.maxZ-margin}:
    {minX:-forestExtent+margin,maxX:forestExtent-margin,minZ:-forestExtent+margin,maxZ:forestExtent-margin};
}
export function clampInSpace(start,end,margin=.25){
  const b=spaceBounds(start,margin);
  const x=Math.max(b.minX,Math.min(b.maxX,end.x)),z=Math.max(b.minZ,Math.min(b.maxZ,end.z));
  return x===end.x&&z===end.z?end:{...end,x,z};
}
export function insidePlayable(p){return !!pointSpace(p)&&clampInSpace(p,p)===p;}
export function validGroundPoint(p){return !!pointSpace(p)&&(pointSpace(p)!==caveSpace||caveContains(p.x,p.z));}
