import { fireColor } from "./particles.js";

// One lazy, bounded emitter per visual recipe, shared by all actors and
// roasting mushrooms. Queue positions so simultaneous events don't jump.
export function createFoodEffects(scene,{fireParticles,registerAmbient}){
  const rand=(a,b)=>a+(b-a)*Math.random();
  function queuedEmitter(make,position,direction){
    let pool=null,current=null;
    const queue=[];
    function ensure(){
      if(pool)return pool;
      const s=make();registerAmbient?.(s);
      s.startPositionFunction=(_world,result)=>{
        current=queue[0];if(!current){result.setAll(0);return;}
        position(current,result);
        if(--current.left===0)queue.shift();
      };
      s.startDirectionFunction=(_world,result)=>{
        if(!current){result.setAll(0);return;}
        direction(current,result);
      };
      scene.onAfterRenderObservable.add(()=>{if(s.manualEmitCount<=0){queue.length=0;current=null;}});
      s.manualEmitCount=0;s.start();return pool=s;
    }
    return {
      clear(){if(pool){pool.reset();pool.manualEmitCount=0;queue.length=0;current=null;}},
      emit(point,fx,fz,wanted){
        const s=ensure(),count=Math.min(wanted,s.getCapacity()-Math.max(0,s.manualEmitCount));
        if(count<=0)return;
        queue.push({x:point.x,y:point.y,z:point.z,fx,fz,left:count});
        s.manualEmitCount=Math.max(0,s.manualEmitCount)+count;
      }
    };
  }
  const soup=queuedEmitter(()=>{
    const s=fireParticles("soup droplets",80,0,.02,0,[.24,.45],[[-.3,.15,-.3],[.3,.4,.3]]);
    s.renderingGroupId=1;s.gravity.set(0,-2.6,0);
    s.addSizeGradient(0,.045,.085);s.addSizeGradient(.56,.04,.073);s.addSizeGradient(1,.018,.040);
    s.addColorGradient(0,fireColor("#E8B963",1),fireColor("#B87A39",1));
    s.addColorGradient(.76,fireColor("#DDA158",.94));s.addColorGradient(1,fireColor("#C28B46",0));
    return s;
  },(p,v)=>v.set(p.x+rand(-.045,.045),p.y+rand(-.025,.035),p.z+rand(-.045,.045)),
  (p,v)=>v.set(p.fx*rand(.14,.48)+rand(-.32,.32),rand(.08,.45),p.fz*rand(.14,.48)+rand(-.32,.32)));
  const roast=queuedEmitter(()=>{
    const s=fireParticles("roasted food wisps",48,0,.01,0,[.40,.68],[[-.1,.1,-.1],[.1,.3,.1]]);
    s.renderingGroupId=1;
    s.addSizeGradient(0,.045,.070);s.addSizeGradient(.35,.085,.12);s.addSizeGradient(1,.15,.20);
    s.addColorGradient(0,fireColor("#E3D8C8",.36),fireColor("#EEE7DA",.49));
    s.addColorGradient(.35,fireColor("#E8E0D3",.26));s.addColorGradient(1,fireColor("#F6F0E8",0));
    return s;
  },(p,v)=>v.set(p.x-p.fx*.045+rand(-.015,.015),p.y+.025+rand(-.015,.015),p.z-p.fz*.045+rand(-.015,.015)),
  (p,v)=>v.set(-p.fx*rand(.06,.16)+rand(-.04,.04),rand(.12,.27),-p.fz*rand(.06,.16)+rand(-.04,.04)));
  return {
    clear(){soup.clear();roast.clear();},
    soupSplash(point,forward){soup.emit(point,forward.x,forward.z,9);},
    roastTrail(point,x,z){const length=Math.hypot(x,z)||1;roast.emit(point,x/length,z/length,1);}
  };
}
