import { fireColor } from "./particles.js";

// One tiny lazy emitter for all diners. A queue keeps simultaneous slurps
// at their actual mouths instead of using the latest actor's position.
export function createFoodEffects(scene,{fireParticles}){
  let pool=null;
  const queue=[];let current=null;
  const rand=(a,b)=>a+(b-a)*Math.random();
  function ensure(){
    if(pool)return pool;
    const s=fireParticles("soup droplets",80,0,.02,0,[.24,.45],[[-.3,.15,-.3],[.3,.4,.3]]);
    s.renderingGroupId=1;s.gravity.set(0,-2.6,0);
    s.addSizeGradient(0,.045,.085);s.addSizeGradient(.56,.04,.073);s.addSizeGradient(1,.018,.040);
    s.addColorGradient(0,fireColor("#E8B963",1),fireColor("#B87A39",1));
    s.addColorGradient(.76,fireColor("#DDA158",.94));s.addColorGradient(1,fireColor("#C28B46",0));
    s.startPositionFunction=(_world,result)=>{
      current=queue[0];if(!current){result.setAll(0);return;}
      result.set(current.x+rand(-.045,.045),current.y+rand(-.025,.035),current.z+rand(-.045,.045));
      if(--current.left===0)queue.shift();
    };
    s.startDirectionFunction=(_world,result)=>{
      if(!current){result.setAll(0);return;}
      result.set(current.fx*rand(.14,.48)+rand(-.32,.32),rand(.08,.45),current.fz*rand(.14,.48)+rand(-.32,.32));
    };
    scene.onAfterRenderObservable.add(()=>{if(s.manualEmitCount<=0){queue.length=0;current=null;}});
    s.manualEmitCount=0;s.start();return pool=s;
  }
  return {clear(){if(pool){pool.reset();pool.manualEmitCount=0;queue.length=0;current=null;}},soupSplash(point,forward){
    const s=ensure(),count=Math.min(9,s.getCapacity()-Math.max(0,s.manualEmitCount));if(count<=0)return;
    queue.push({x:point.x,y:point.y,z:point.z,fx:forward.x,fz:forward.z,left:count});
    s.manualEmitCount=Math.max(0,s.manualEmitCount)+count;
  }};
}
