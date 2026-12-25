import { vitalityRules } from "../game/vitality.js";
// Single quiet, screen-space arc above the actor. The damaged capacity
// remains a dark segment, recovery fills only the current cap, and a small
// golden reserve sits beyond the normal arc. No numbers or permanent HUD.
export function bindVitality(viewport,character,client){
  const B=BABYLON,svg=document.getElementById("vitality-arc"),ring=svg.querySelector(".vital-cap"),fill=svg.querySelector(".vital-current"),reserve=svg.querySelector(".vital-reserve");
  const point=new B.Vector3(),identity=B.Matrix.Identity();let alpha=0,last=-1,age=9,lastCap=-1,lastReserve=-1,lastValue=-1;
  function update(dt,visible){
    const v=client.player().vitality;if(!v||!visible){svg.setAttribute("hidden","");return;}
    if(Math.abs(v.current-lastValue)>.12||Math.abs(v.cap-lastCap)>.12||Math.abs(v.reserve-lastReserve)>.12){age=0;lastValue=v.current;lastCap=v.cap;lastReserve=v.reserve;}else age+=dt;
    const wanted=(age<1.8&&(v.current<vitalityRules.maximum-.10||v.reserve>.10||last>=0))||v.resting;
    alpha+=(Number(wanted)-alpha)*(1-Math.exp(-dt*(wanted?14:3.4)));
    svg.toggleAttribute("hidden",alpha<.025);if(alpha<.025)return;
    point.copyFrom(character.root.position);point.y+=v.resting?1.64:1.88;
    const {engine,camera,scene}=viewport;
    const screen=B.Vector3.Project(point,identity,scene.getTransformMatrix(),camera.viewport.toGlobal(engine.getRenderWidth(),engine.getRenderHeight()));
    const width=svg.parentElement.clientWidth,height=svg.parentElement.clientHeight;
    svg.style.transform=`translate(${screen.x/engine.getRenderWidth()*width-42}px,${screen.y/engine.getRenderHeight()*height-16}px)`;
    svg.style.opacity=alpha.toFixed(3);
    ring.setAttribute("stroke-dasharray",`${v.cap} 100`);
    fill.style.visibility=v.current>.01?"visible":"hidden";fill.setAttribute("stroke-dasharray",`${v.current} 100`);
    reserve.style.visibility=v.reserve>.01?"visible":"hidden";reserve.setAttribute("stroke-dasharray",`${v.reserve/vitalityRules.prepared*100} 100`);
    fill.setAttribute("stroke",v.exhausted?"#eb9c76":v.current<v.cap*.25?"#f3c283":"#f5f6ce");
    const current=Math.round(v.current);if(current!==last){last=current;svg.setAttribute("aria-label",`Vitality ${current} of ${Math.round(v.cap)}${v.reserve>0?", prepared reserve":""}`);}
  }
  return {update};
}
