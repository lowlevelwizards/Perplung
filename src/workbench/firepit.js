// One screen-space hit target for tapping the pit and dragging fuel into it.
export function bindFirepit(viewport,campfire,character){
  const B=BABYLON,{project}=viewport;
  const label=document.getElementById("firepit-status");
  let outdoors=false,study=false,hover=false,lastText="",onInteract=null,heldStick=false,emptyHand=true,selected=false,shown=false;
  const outlines=campfire.outlineParts.map(mesh=>({mesh,proxy:viewport.outlines.proxy(mesh,"firepit outline")}));
  function bounds(){
    const root=campfire.root.position,c=project(new B.Vector3(root.x,root.y+.12,root.z));
    if(c.z<0||c.z>1)return null;
    const points=[];
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4;
      points.push(project(new B.Vector3(root.x+Math.cos(a)*campfire.radius,root.y+.12,root.z+Math.sin(a)*campfire.radius)));
    }
    return {left:Math.min(...points.map(p=>p.x))-10,right:Math.max(...points.map(p=>p.x))+10,
      top:Math.min(...points.map(p=>p.y))-15,bottom:Math.max(...points.map(p=>p.y))+10,c};
  }
  function near(){return study||outdoors&&Math.hypot(character.root.position.x,character.root.position.z)<=2.15;}
  function hit(x,y){
    if(!outdoors&&!study)return false;
    const r=bounds();return !!r&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
  }
  function setActive(reference,camp){outdoors=reference;study=camp;if(!near()){label.hidden=true;hover=false;}}
  viewport.onTap((x,y)=>{
    if(!hit(x,y))return false;
    if(!study&&onInteract?.(x,y))return true;
    if(!near())return false;
    campfire.light();return true;
  });
  function update(){
    const n=campfire.fuelCount,ready=!campfire.lit&&n>=3&&!heldStick&&!hover;
    const visible=(outdoors||study)&&(near()||selected||hover)&&(!campfire.lit||hover||heldStick);
    if(visible){
      for(const {mesh,proxy} of outlines)if(mesh.isEnabled())proxy.show(mesh.computeWorldMatrix(),ready);else proxy.hide();
      shown=true;
    }else if(shown){for(const {proxy} of outlines)proxy.hide();shown=false;}
    if(!visible){label.hidden=true;return;}
    const r=bounds();if(!r){label.hidden=true;return;}
    const text=hover?(n>=5?"Firepit full":"Release to add stick"):
      heldStick?(n>=5?"Firepit full":`${n}/5 · Tap to add`):campfire.lit?`${n}/5 sticks`:n>=3?`${n}/5 · Tap to light`:n>0&&emptyHand?`${n}/3 · Tap to take stick`:`${n}/3 sticks`;
    if(lastText!==text){lastText=text;label.textContent=text;}
    label.style.left=r.c.x+"px";label.style.top=(r.top-6)+"px";
    label.hidden=false;label.classList.toggle("targeted",hover);
  }
  return {campfire,hit,near,setActive,update,onInteract:fn=>{onInteract=fn;},setHeldStick:on=>{heldStick=on;},setEmptyHand:on=>{emptyHand=on;},setSelected:on=>{selected=on;},setHover:on=>{hover=!!on;}};
}
