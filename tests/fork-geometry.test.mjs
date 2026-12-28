import test from "node:test";
import assert from "node:assert/strict";
import {forkGeometry,forkGrips} from "../src/objects/dowsing.js";
test("fork is a single watertight, outward left-handed mesh with no overlapping junction tubes",()=>{
  const {positions,indices,capStart}=forkGeometry(),edges=new Map(),neighbors=new Map();
  let volume=0;
  for(let i=0;i<indices.length;i+=3){
    const ids=indices.slice(i,i+3),[a,b,c]=ids.map(id=>positions.slice(id*3,id*3+3));
    const cross=(u,v)=>[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],sub=(u,v)=>u.map((x,j)=>x-v[j]);
    assert(Math.hypot(...cross(sub(b,a),sub(c,a)))>1e-6);
    const v=cross(b,c);volume+=a.reduce((sum,x,j)=>sum+x*v[j],0)/6;
    for(let j=0;j<3;j++){
      const x=ids[j],y=ids[(j+1)%3],key=[Math.min(x,y),Math.max(x,y)].join(":");
      const e=edges.get(key)??[];e.push(x<y?1:-1);edges.set(key,e);
      if(!neighbors.has(x))neighbors.set(x,new Set());neighbors.get(x).add(y);
    }
  }
  assert([...edges.values()].every(e=>e.length===2&&e[0]+e[1]===0));
  assert(volume<0,"Babylon left-handed winding must enclose negative signed volume");
  const seen=new Set([0]),stack=[0];while(stack.length)for(const n of neighbors.get(stack.pop())??[])if(!seen.has(n)){seen.add(n);stack.push(n);}
  assert.equal(seen.size,positions.length/3);
  assert(capStart>0&&capStart<indices.length);
  assert.equal(positions.length/3-edges.size+indices.length/3,2);
});
test("compact twig stays near the authored hand contacts",()=>{
  const {positions}=forkGeometry(),xs=positions.filter((_,i)=>i%3===0),ys=positions.filter((_,i)=>i%3===1);
  assert(Math.max(...xs)-Math.min(...xs)<.92);
  assert(Math.max(...ys)-Math.min(...ys)<.70);
  for(const g of forkGrips){assert(Math.min(...Array.from({length:positions.length/3},(_,i)=>Math.hypot(...g.map((n,k)=>n-positions[3*i+k]))))<.12);}
});
