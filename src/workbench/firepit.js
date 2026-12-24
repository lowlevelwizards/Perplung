// One screen-space hit target for tapping the pit and dragging fuel into it.
export function bindFirepit(viewport,campfire,character){
  const B=BABYLON;
  const label=document.getElementById("firepit-status");
  let outdoors=false,study=false,hover=false,lastText="",onInteract=null,handSource=()=>null,selected=false,shown=false;
  const outlines=campfire.outlineParts.map(mesh=>({mesh,proxy:viewport.outlines.proxy(mesh,"firepit outline")}));
  let lastBounds=null,lastProjection=-1,lastRoot=null;
  function bounds(){
    const root=campfire.root.position,{project,revision}=viewport.projection();
    if(lastProjection===revision&&lastRoot?.equals(root))return lastBounds;
    lastProjection=revision;lastRoot=root.clone();
    const c=project(new B.Vector3(root.x,root.y+.12,root.z));
    if(c.z<0||c.z>1)return lastBounds=null;
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4,p=project(new B.Vector3(root.x+Math.cos(a)*campfire.radius,root.y+.12,root.z+Math.sin(a)*campfire.radius));
      left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
    }
    return lastBounds={left:left-10,right:right+10,top:top-15,bottom:bottom+10,c};
  }
  function near(){return study||outdoors&&Math.hypot(character.root.position.x,character.root.position.z)<=2.15;}
  function potHit(x,y){
    if(!campfire.potVisible)return false;
    const canvas=viewport.engine.getRenderingCanvas(),rect=canvas.getBoundingClientRect();
    const hit=viewport.scene.pick(x-rect.left,y-rect.top,m=>m===campfire.cooking.mesh||m===campfire.cooking.interior);
    return !!hit?.hit;
  }
  function hit(x,y){
    if(!outdoors&&!study)return false;
    const r=bounds();return !!r&&x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom||potHit(x,y);
  }
  function setActive(reference,camp){outdoors=reference;study=camp;if(!near()){label.hidden=true;hover=false;}}
  viewport.onTap((x,y)=>{
    if(!hit(x,y))return false;
    if(!study)return !!onInteract?.(x,y);
    if(!near())return false;
    campfire.lightPreview();return true;
  });
  function update(){
    const hand=hover||handSource(),heldStick=hand==="stick",heldPot=hand==="pot",emptyHand=!hand;
    const food=hand==="mushroom",n=campfire.fuelCount,ready=emptyHand&&!hover&&(!campfire.lit&&n>=3||!!campfire.servings||campfire.ingredients===3&&campfire.lit&&!campfire.stirring);
    const visible=hand!=="eating"&&(outdoors||study)&&(near()||selected||hover)&&(!campfire.lit||hover||heldStick||heldPot||food||campfire.roastCount||!!campfire.potItem);
    if(visible){
      for(const {mesh,proxy} of outlines)if(mesh.isEnabled())proxy.show(mesh.computeWorldMatrix(),ready);else proxy.hide();
      shown=true;
    }else if(shown){for(const {proxy} of outlines)proxy.hide();shown=false;}
    if(!visible){if(!label.hidden)label.hidden=true;return;}
    const r=bounds();if(!r){label.hidden=true;return;}
    const pot=!!campfire.potItem,ingredients=campfire.ingredients,servings=campfire.servings;
    const text=food?(pot?(ingredients>=3||servings||campfire.stirring?"Soup pot full":`${ingredients}/3 · ${hover?"Release":"Tap"} to add mushroom`):campfire.lit?(hover?"Release to roast":"Tap to roast mushroom"):"Light the fire first"):
      hover?(heldPot?"Release to place pot":n>=5?"Firepit full":"Release to add stick"):
      heldPot?"Tap to place pot":
      heldStick?(n>=5?"Firepit full":`${n}/5 · Tap to add`):
      campfire.stirring?"Stirring soup…":servings?`Soup ready · ${servings}/4 servings · Tap to serve`:
      ingredients===3?(campfire.lit?"3/3 · Tap to stir":"3/3 · Light fire to stir"):
      ingredients?`Mushroom broth · ${ingredients}/3`:
      campfire.roastCount?`Roasting · ${campfire.roastCount}`:
      campfire.lit?(pot?`${n}/5 · Tap pot to lift`:`${n}/5 sticks`):n>=3?`${n}/5 · Tap to light`:n>0&&emptyHand?`${n}/3 · Tap to take stick`:`${n}/3 sticks`;
    if(lastText!==text){lastText=text;label.textContent=text;}
    const left=r.c.x+"px",top=(r.top-6)+"px";
    if(label.style.left!==left)label.style.left=left;
    if(label.style.top!==top)label.style.top=top;
    if(label.hidden)label.hidden=false;
    if(label.classList.contains("targeted")!==hover)label.classList.toggle("targeted",hover);
  }
  return {campfire,hit,potHit,near,setActive,update,onInteract:fn=>{onInteract=fn;},setHandSource:fn=>{handSource=fn;},setSelected:on=>{selected=on;},setHover:kind=>{hover=kind||false;}};
}
