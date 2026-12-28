import test from "node:test";
import assert from "node:assert/strict";
import {createMotion,advanceMotion,slopeSlidePose,paceName} from "../src/game/motor.js";
import {landforms,reliefWorld} from "../src/environment/terrain-relief.js";
import {terrainHeight,surfaceAt,terrainSlope} from "../src/environment/terrain.js";
import {motionTrack} from "../src/network/remote-players.js";
import {generateLayout} from "../src/game/layout.js";
import {traversalPreview} from "../src/game/traversal-preview.js";
import {createSurfaceEffects} from "../src/effects/surface.js";

const f=landforms[0],dir={x:-f.c,z:f.s},dt=1/60;
function run(strength,seconds,jump=false,start=4,hulls=[]){
  const p=reliefWorld(f,start,0),m=createMotion(p.x,p.z,Math.atan2(-dir.x,-dir.z)),frames=[];
  for(let i=0;i<seconds*60;i++){
    const input={x:dir.x*strength,z:dir.z*strength};
    advanceMotion(m,dt,input,false,null,undefined,null,hulls,jump?1:0,true,true,true);
    frames.push(structuredClone(m));
  }
  return frames;
}
test("strong downhill intent produces one continuous grounded slide and a controlled recovery",()=>{
  const quiet=run(.44,4);assert(quiet.every(m=>!m.traversal?.slopeSlide));
  const frames=run(1,4),slides=frames.filter(m=>m.traversal?.slopeSlide),exits=frames.filter(m=>m.traversal?.slideExit);
  assert(slides.length>25&&slides.length<110);
  assert.equal(new Set(slides.map(m=>m.traversal.id)).size,1);
  assert(exits.length>=12&&exits.length<=20);
  assert(slides[0].position.y-slides.at(-1).position.y>2.0);
  assert.equal(paceName(slides[10]),"Sliding");
  for(let i=1;i<slides.length;i++){
    const a=slides[i-1].position,b=slides[i].position;
    assert(Math.hypot(b.x-a.x,b.z-a.z)<=2.51*dt);
    assert(Math.abs(b.y-terrainHeight(b.x,b.z))<.014);
    assert(b.y<=a.y+.026);
  }
  assert(!frames.at(-1).traversal);
});
test("slide pose follows exact terrain soles with a stagger and continuous entry",()=>{
  const slides=run(1,4).filter(m=>m.traversal?.slopeSlide);
  const first=slopeSlidePose(slides[0],slides[0].traversal);assert(first.weight<.1);
  for(const m of slides){
    const p=slopeSlidePose(m,m.traversal);
    if(p.grade>1.8)assert(p.body.spine<0&&p.body.pelvisZ<0);
    for(const side of ["L","R"]){
      const foot=p.feet[side];
      assert.equal(foot.point.y,surfaceAt(foot.point.x,foot.point.z).y);
      assert(foot.lift>=0&&Number.isFinite(foot.lift));
      assert(Math.abs(Math.hypot(...foot.normal)-1)<1e-8);
    }
    if(p.weight===1){
      const a=p.feet.L,b=p.feet.R;
      assert(a.grounded&&b.grounded);assert.equal(a.lift,0);assert.equal(b.lift,0);
      assert(Math.hypot(a.point.x-b.point.x,a.point.z-b.point.z)>.28);
    }
  }
});
test("a fall that contacts a steep bank enters the same slide phase; an ordinary jump never does",()=>{
  const p=reliefWorld(f,1.75,0),m=createMotion(p.x,p.z,Math.atan2(-dir.x,-dir.z));
  // Start with an already airborne actor just above a real steep face.
  m.position.y+=.26;m.supportId=null;m.velocityY=-1.3;
  m.traversal={kind:"air",id:8,elapsed:.41,baseY:m.position.y+.8,fromSupport:"ground",velocityX:0,velocityZ:0,launchSpeed:0,jump:false};
  let entered=false,settled=false;
  for(let i=0;i<100;i++){
    advanceMotion(m,dt,{x:0,z:0},false,null,undefined,null,[],0,true,true,true);
    if(m.traversal?.slopeSlide)entered=true;
    if(entered&&m.traversal?.slideExit)settled=true;
  }
  assert(entered&&settled&&!m.traversal);
  const flat=createMotion(0,0),events=[];
  for(let i=0;i<100;i++){advanceMotion(flat,dt,{x:0,z:0},false,null,undefined,null,[],1,true,true,true);events.push(flat.traversal?.slopeSlide);}
  assert(events.every(v=>!v));
});
test("workbench records an actual slide using the default world collision layout",()=>{
  const layout=generateLayout(0),frames=traversalPreview("slide",layout.solidHulls,{x:-1.55,z:-.2});
  assert(frames.some(m=>m.traversal?.slopeSlide)&&frames.some(m=>m.traversal?.slideExit));
});
test("remote playout does not sample the slope phase before its entry tick",()=>{
  const track=motionTrack(),base={position:{x:0,y:1,z:0},yaw:0,step:null,idleTime:0},air={...base,traversal:{kind:"air",id:1,elapsed:.333}},
    slide={...base,traversal:{kind:"air",id:1,elapsed:.383,slopeSlide:{startElapsed:.367,startFeet:{},lead:"L",speed:1}}};
  const row=(plan,elapsed)=>({plan:JSON.stringify(plan),elapsed,idleTime:0,lookYaw:null,x:0,y:1,z:0,yaw:0});
  track.push(20,row(air,.333),950);track.push(23,row(slide,.383),1000);
  assert(!track.sample(1080).motion.traversal.slopeSlide);
  assert(track.sample(1100).motion.traversal.slopeSlide);
});
test("slide dust shares one bounded contact pool and rises above the incline",()=>{
  const p=reliefWorld(f,1.75,0),point={...p,y:surfaceAt(p.x,p.z).y};
  assert.equal(surfaceAt(p.x,p.z).kind,"dirt");
  const original=globalThis.BABYLON;
  globalThis.BABYLON={Color3:{FromHexString:()=>({r:1,g:1,b:1})},Color4:class{},RawTexture:{CreateRGBATexture:()=>({})},Texture:{BILINEAR_SAMPLINGMODE:1,CLAMP_ADDRESSMODE:0}};
  const observers=new Set(),systems=[];
  const scene={getEngine:()=>({}),onAfterRenderObservable:{add(fn){observers.add(fn);return fn;},remove(fn){observers.delete(fn);}}};
  const factory={fireParticles(name,capacity){const s={name,capacity,manualEmitCount:0,updateFunction(){},gravity:{set(){}},addSizeGradient(){},addColorGradient(){},getCapacity(){return capacity},getActiveCount(){return 0},start(){},stop(){},reset(){}};systems.push(s);return s;}};
  try{
    const effect=createSurfaceEffects(scene,factory,surfaceAt);
    effect.slopeContact(point,dir,2.5);assert.equal(systems.length,0);
    effect.setActive(true);
    for(let i=0;i<30;i++)effect.slopeContact(point,dir,2.5);
    assert.equal(systems.length,1);const s=systems[0];assert.equal(s.name,"dirt contact poofs");assert.equal(s.manualEmitCount,72);
    const vec=()=>({set(x,y,z){Object.assign(this,{x,y,z});},setAll(){}});
    for(let i=0;i<20;i++){
      const pos=vec(),velocity=vec();s.startPositionFunction(null,pos);s.startDirectionFunction(null,velocity,{position:pos});
      assert(pos.y>=surfaceAt(pos.x,pos.z).y+.044);
      const [sx,sz]=terrainSlope(point.x,point.z);
      assert(velocity.y>=Math.max(0,sx*velocity.x+sz*velocity.z)+.16);
    }
    effect.setActive(false);assert.equal(s.manualEmitCount,0);assert.equal(observers.size,0);
    effect.setActive(true);effect.slopeContact(point,dir,2.6,"pivot");
    assert.equal(systems.length,1,"same dirt system");assert.equal(s.manualEmitCount,12);
    const pos=vec(),velocity=vec(),particle={position:pos,direction:velocity,lifeTime:.4,scale:{x:1,y:1}};
    s.startPositionFunction(null,pos);s.startDirectionFunction(null,velocity,particle);s.updateFunction([particle]);
    assert.equal(particle.scale.x,1.4);assert.equal(particle.scale.y,1.4);assert(particle.lifeTime>.4);
    s.updateFunction([particle]);assert.equal(particle.scale.x,1.4,"scale applied only once");
    effect.setActive(false);assert.equal(observers.size,0);
    const grass=createSurfaceEffects(scene,factory,()=>({kind:"grass",y:point.y}));
    grass.setActive(true);grass.slopeContact(point,dir,2.6,"pivot");
    const g=systems[1];assert.equal(g.name,"kicked grass blades");assert.equal(g.manualEmitCount,12);assert.equal(g.getCapacity(),64);
    const gp=vec(),gv=vec(),blade={position:gp,direction:gv,lifeTime:.4,scale:{x:1,y:1}};
    g.startPositionFunction(null,gp);g.startDirectionFunction(null,gv,blade);g.updateFunction([blade]);assert.equal(blade.scale.x,1.24);
    grass.setActive(false);assert.equal(observers.size,0);
  }finally{globalThis.BABYLON=original;}
});

test("camera protects the actual sliding body even when its target lags uphill",async()=>{
  const {terrainOrbitLimit}=await import("../src/environment/terrain.js");
  const slides=run(1,4).filter(m=>m.traversal?.slopeSlide);
  for(const m of slides.slice(10,-2)){
    const p=m.position,target={x:p.x+.45,y:p.y+.92,z:p.z},alpha=-f.yaw,r=4.7,beta=terrainOrbitLimit(target,alpha,r,p);
    const d=r*Math.sin(beta),eye={x:target.x+d*Math.cos(alpha),y:target.y+r*Math.cos(beta),z:target.z+d*Math.sin(alpha)};
    for(let i=1;i<=30;i++){const t=i/30,x=p.x+(eye.x-p.x)*t,z=p.z+(eye.z-p.z)*t,y=p.y+.15+(eye.y-p.y-.15)*t;
      assert(y>=terrainHeight(x,z)-.025,[i,beta,y,terrainHeight(x,z)]);
    }
  }
});
