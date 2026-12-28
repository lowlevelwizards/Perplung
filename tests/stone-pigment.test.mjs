import test from "node:test";
import assert from "node:assert/strict";
import {createStonePigment,stoneProjection,surfaceHeightTint,rgb} from "../src/environment/surface-pigment.js";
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
    let unchanged=0;const colors=new Set();
    for(let i=0;i<40;i++)for(let j=0;j<40;j++){
      const c=p(base,...stoneProjection(i/39,j/39,false),[]);assert(c.every(v=>Number.isInteger(v)&&v>=0&&v<=255));colors.add(c.join(","));if(c.every((v,i)=>v===base[i]))unchanged++;
    }
    assert(colors.size>12,"visible mineral vein tones");assert(unchanged>1200,"the previous pigment remains intact outside the lines");
  }
});
test("cliff strata repeat seamlessly in both axes and keep the same palette logic",()=>{
  const p=createStonePigment(18276,true,true),base=rgb("#95978D");
  for(let i=0;i<=128;i++){
    const u=i/128;
    equal(p(base,0,.5,u,[]),p(base,1,.5,u,[]));
    equal(p(base,u,.5,0,[]),p(base,u,.5,1,[]));
  }
  const lower=surfaceHeightTint(0),upper=surfaceHeightTint(1);
  assert(lower[0]<lower[1]&&lower[1]<lower[2]);
  assert(upper[0]>upper[1]&&upper[1]>upper[2]);
  assert(upper.every((v,i)=>v>lower[i]));
});
test("pale rock veins brighten the parent mineral without shifting it toward mint",()=>{
  for(const [i,color] of Object.values(stonePalette).entries()){
    const p=createStonePigment(i*31+15,true),base=rgb(color);
    let highlights=0;
    for(let x=0;x<=80;x++)for(let y=0;y<=80;y++){
      const c=p(base,...stoneProjection(x/80,y/80,false),[]);
      if(c[0]<=base[0]+3||c[1]<=base[1]+3||c[2]<=base[2]+3)continue;
      const ratio=c.map((v,j)=>v/base[j]);
      assert(ratio[0]>=ratio[1]-.015&&ratio[1]>=ratio[2]-.015);
      highlights++;
    }
    assert(highlights>20,"retains visible pale veins");
  }
});
