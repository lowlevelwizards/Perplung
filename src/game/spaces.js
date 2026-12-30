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
export const hollowSpace="root-hollow",hollowOrigin=160,hollowLength=18;
export const hollowSections=Object.freeze([
  [0,0,1.02,2.3],[1.4,0,1.0,2.25],[3,.30,1.32,1.78],[5,.8,2.1,1.20],
  [7,.55,2.65,.62],[9,0,2.65,.08],[10.5,-.35,2.15,-.32],[12,-.6,1.70,-.65],
  [14,-.4,1.42,-.92],[16,0,1.05,-1.04],[18,0,1.02,-1.06]
].map(Object.freeze));
const chart=(id,origin,sections)=>Object.freeze({id,origin,sections,length:sections.at(-1)[0],
  bounds:Object.freeze({minX:origin-2,maxX:origin+sections.at(-1)[0]+2,minZ:-6,maxZ:6})});
export const undergroundCharts=Object.freeze([chart(caveSpace,caveOrigin,caveSections),chart(hollowSpace,hollowOrigin,hollowSections)]);
const forestBounds=Object.freeze({minX:-forestExtent,maxX:forestExtent,minZ:-forestExtent,maxZ:forestExtent});
export const caveBounds=undergroundCharts[0].bounds;
const containsBounds=(b,x,z)=>x>=b.minX&&x<=b.maxX&&z>=b.minZ&&z<=b.maxZ;
export function chartAt(x,z){if(x<caveBounds.minX||x>undergroundCharts.at(-1).bounds.maxX||Math.abs(z)>6)return null;return undergroundCharts.find(c=>containsBounds(c.bounds,x,z))??null;}
export const isCaveChart=(x,z)=>containsBounds(caveBounds,x,z);
export function spaceAt(x,z){
  if(!Number.isFinite(x)||!Number.isFinite(z))return null;
  if(containsBounds(forestBounds,x,z))return forestSpace;
  return chartAt(x,z)?.id??null;
}
export const pointSpace=p=>p?spaceAt(p.x,p.z):null;
export const sameSpace=(a,b)=>!!pointSpace(a)&&pointSpace(a)===pointSpace(b);
export const isUnderground=id=>id!=null&&id!==forestSpace&&undergroundCharts.some(c=>c.id===id);
export function chartSection(c,x){
  const local=Math.max(0,Math.min(c.length,x-c.origin)),rows=c.sections;
  let i=1;while(i<rows.length-1&&local>rows[i][0])i++;
  const a=rows[i-1],b=rows[i],t=(local-a[0])/(b[0]-a[0]);
  return {center:a[1]+(b[1]-a[1])*t,width:a[2]+(b[2]-a[2])*t,y:a[3]+(b[3]-a[3])*t};
}
export const caveSection=x=>chartSection(undergroundCharts[0],x);
export const caveFloor=x=>caveSection(x).y;
export const hollowSection=x=>chartSection(undergroundCharts[1],x);
export function chartContains(c,x,z,margin=0){
  const s=chartSection(c,x);return x>=c.origin+margin&&x<=c.origin+c.length-margin&&Math.abs(z-s.center)<=s.width-margin;
}
export const caveContains=(x,z,margin=0)=>chartContains(undergroundCharts[0],x,z,margin);
export function spaceBounds(p,margin=.25){
  const b=chartAt(p.x,p.z)?.bounds??forestBounds;
  return {minX:b.minX+margin,maxX:b.maxX-margin,minZ:b.minZ+margin,maxZ:b.maxZ-margin};
}
export function clampInSpace(start,end,margin=.25){
  const b=spaceBounds(start,margin);
  const x=Math.max(b.minX,Math.min(b.maxX,end.x)),z=Math.max(b.minZ,Math.min(b.maxZ,end.z));
  return x===end.x&&z===end.z?end:{...end,x,z};
}
export function insidePlayable(p){return !!pointSpace(p)&&clampInSpace(p,p)===p;}
export function validGroundPoint(p){const c=chartAt(p.x,p.z);return !!pointSpace(p)&&(!c||chartContains(c,p.x,p.z));}
