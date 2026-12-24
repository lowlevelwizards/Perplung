import { rockWorldVertices } from "../environment/rock-geometry.js";

// The motor uses the same authored solid envelopes as the renderer. Project
// the rotated loft once, then expand its convex edges by the actor radius.
// No scene meshes, raycasts or physics bodies enter authoritative state.
export const bodyRadius=.25;
function hull(points){
  points.sort((a,b)=>a.x-b.x||a.z-b.z);
  const cross=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
  const chain=rows=>{const out=[];for(const p of rows){
    while(out.length>1&&cross(out.at(-2),out.at(-1),p)<=1e-8)out.pop();out.push(p);
  }out.pop();return out;};
  return [...chain(points),...chain(points.slice().reverse())];
}
export function solidHull(points,x,z){
  const radius=Math.max(...points.map(p=>Math.hypot(p.x-x,p.z-z)));
  const polygon=hull(points.slice()),edges=polygon.map((p,i)=>{
    const q=polygon[(i+1)%polygon.length],dx=q.x-p.x,dz=q.z-p.z,l=Math.hypot(dx,dz);
    const nx=dz/l,nz=-dx/l;return {nx,nz,offset:p.x*nx+p.z*nz};
  });
  return {edges,x,z,radius,minX:Math.min(...points.map(p=>p.x)),maxX:Math.max(...points.map(p=>p.x)),minZ:Math.min(...points.map(p=>p.z)),maxZ:Math.max(...points.map(p=>p.z))};
}
export function rockColliders(rocks){
  return rocks.map(rock=>solidHull(rockWorldVertices(rock),rock.x,rock.z));
}
function hit(colliders,start,end,radius){
  const dx=end.x-start.x,dz=end.z-start.z;
  let best=null;
  for(const c of colliders){
    if(Math.max(start.x,end.x)<c.minX-radius*1.5||Math.min(start.x,end.x)>c.maxX+radius*1.5||
       Math.max(start.z,end.z)<c.minZ-radius*1.5||Math.min(start.z,end.z)>c.maxZ+radius*1.5)continue;
    let entry=0,exit=1,normal=null,inside=true,nearest=null,deepest=-Infinity;
    for(const e of c.edges){
      const a=start.x*e.nx+start.z*e.nz-e.offset-radius,b=dx*e.nx+dz*e.nz;
      if(a>0)inside=false;
      if(a>deepest){deepest=a;nearest=e;}
      if(Math.abs(b)<1e-10){if(a>0){entry=2;break;}continue;}
      const t=-a/b;
      if(b<0){if(t>=entry){entry=t;normal=e;}}
      else exit=Math.min(exit,t);
      if(entry>exit)break;
    }
    // A legacy checkpoint or externally placed actor inside a rock may
    // move out along its nearest face, never further in.
    if(inside){if(dx*nearest.nx+dz*nearest.nz>=0)continue;entry=0;normal=nearest;exit=1;}
    if(normal&&entry<=exit&&entry<=1&&exit>=0&&(!best||entry<best.t))best={t:entry,nx:normal.nx,nz:normal.nz};
  }
  return best;
}
export function nearRock(colliders,start,end,margin=bodyRadius+.12){
  return colliders.some(c=>Math.max(start.x,end.x)>=c.minX-margin&&Math.min(start.x,end.x)<=c.maxX+margin&&
    Math.max(start.z,end.z)>=c.minZ-margin&&Math.min(start.z,end.z)<=c.maxZ+margin);
}
export function resolveMove(colliders,start,end,radius=bodyRadius,slide=true){
  if(!colliders?.length)return end;
  const contact=hit(colliders,start,end,radius);
  if(!contact)return end;
  const dx=end.x-start.x,dz=end.z-start.z,t=Math.max(0,contact.t-.001/(Math.hypot(dx,dz)||1));
  const point={x:start.x+dx*t,y:0,z:start.z+dz*t};
  if(!slide)return point;
  const inward=(dx*contact.nx+dz*contact.nz)*(1-t);
  const target={x:point.x+dx*(1-t)-contact.nx*inward,y:0,z:point.z+dz*(1-t)-contact.nz*inward};
  // The straight chord to the sliding endpoint must also clear other rocks.
  return resolveMove(colliders,start,target,radius,false);
}
