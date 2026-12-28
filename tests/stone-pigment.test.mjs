import test from "node:test";
import assert from "node:assert/strict";
import {createStonePigment,stoneProjection,stoneHeightTint,rgb} from "../src/environment/surface-pigment.js";
import {stonePalette} from "../src/game/catalog.js";
const equal=(a,b)=>assert(a.every((v,i)=>Math.abs(v-b[i])<=1),[a,b]);
test("continuous stone pigment wraps around a rock and meets its cap without a color seam",()=>{
  for(const [i,color] of Object.values(stonePalette).entries()){
    const p=createStonePigment(i*31+15,true),base=rgb(color);
    for(let j=0;j<50;j++){
      const h=j/49;
      const side=u=>p(base,...stoneProjection(u,h,false),[]);
      equal(side(0),side(1));
      const a=j/49*Math.PI*2,x=.5+.49*Math.cos(a),z=.5+.49*Math.sin(a);
      equal(p(base,...stoneProjection(j/49,1,false),[]),p(base,...stoneProjection(x,z,true),[]));
    }
    const colors=new Set();
    for(let i=0;i<40;i++)for(let j=0;j<40;j++){
      const c=p(base,i/39,j/39,.5,[]);assert(c.every(v=>Number.isInteger(v)&&v>=0&&v<=255));colors.add(c.join(","));
    }
    assert(colors.size>40,"substantial mineral tone variation");
  }
});
test("cliff strata repeat seamlessly in both axes and keep the same palette logic",()=>{
  const p=createStonePigment(18276,true,true),base=rgb("#8A9792");
  for(let i=0;i<=128;i++){
    const u=i/128;
    equal(p(base,0,.5,u,[]),p(base,1,.5,u,[]));
    equal(p(base,u,.5,0,[]),p(base,u,.5,1,[]));
  }
  const lower=stoneHeightTint(0),upper=stoneHeightTint(1);
  assert(lower[0]<lower[1]&&lower[1]<lower[2]);
  assert(upper[0]>upper[1]&&upper[1]>upper[2]);
  assert(upper.every((v,i)=>v>lower[i]));
});
