// Present progress beside the actor, not on the authoritative action clock.
export function createActionProgress(viewport,root){
  const ring=document.createElement("div");
  ring.className="craft-progress";ring.hidden=true;ring.setAttribute("role","progressbar");ring.setAttribute("aria-label","Action progress");document.body.appendChild(ring);
  const point=new BABYLON.Vector3();let hintAge=9;
  function show(progress,food=false,opacity=1){
    point.copyFrom(root.position);point.y+=1.15;
    const p=viewport.projection().project(point),canvas=viewport.engine.getRenderingCanvas().getBoundingClientRect();
    ring.hidden=false;ring.style.width=ring.style.height=food?"31px":"40px";ring.style.opacity=String(opacity);
    ring.style.left=Math.min(canvas.right-24,p.x+54)+"px";ring.style.top=Math.max(canvas.top+24,p.y-10)+"px";
    ring.style.setProperty("--craft",Math.max(0,Math.min(1,progress))*360+"deg");
    ring.style.setProperty("--action-color",food?"#8fe579":"#ffdb6b");
    ring.setAttribute("aria-valuenow",String(Math.round(progress*100)));
  }
  function hide(){ring.hidden=true;}
  return {show,hide,hint(){hintAge=0;show(.22);},clearHint(){hintAge=9;},
    advanceHint(dt){
      if(hintAge>=.65)return;
      hintAge+=dt;show(.18+.18*Math.min(1,hintAge/.18),false,Math.max(0,1-Math.max(0,hintAge-.16)/.46));
      if(hintAge>=.65)hide();
    }};
}
