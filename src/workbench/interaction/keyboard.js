import {holdGestureMs} from "../../game/actions.js";
import {sameSlotItem} from "./lifecycle.js";

// Keyboard gestures call the same interaction verbs as taps and hotbar
// drags. Retain only the original slot identity and pointer aim, not an
// independent transfer or inventory plan.
export function bindInteractionKeys({viewport,client,slots,enabled,canStart,activeIndex,preview,hoveringBasket,clearDrag,select,drop,dropAtFeet,pickup,reel}){
  let press=null,mouse=null;
  function cancel(){
    if(!press)return;
    press=null;preview(null,0,0);
  }
  function valid(){return !!press&&canStart()&&activeIndex()===press.index&&sameSlotItem(slots,press.index,press.id);}
  function aimPoint(){
    if(mouse)return mouse;
    const rect=viewport.engine.getRenderingCanvas().getBoundingClientRect();
    return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
  }
  function update(dt){
    if(!press)return;
    if(!valid()){cancel();return;}
    if(performance.now()-press.started<holdGestureMs)return;
    press.age+=dt;if(press.age<.05)return;press.age=0;
    const p=aimPoint(),m=client.motion(),revision=viewport.projection().revision;
    const key=[p.x,p.y,revision,m.position.x,m.position.y,m.position.z,m.yaw,client.world().itemRevision].join("|");
    if(key===press.key&&!hoveringBasket())return;
    press.key=key;preview(slots[press.index],p.x,p.y);
  }
  window.addEventListener("pointermove",e=>{if(e.pointerType==="mouse")mouse={x:e.clientX,y:e.clientY};});
  window.addEventListener("pointerdown",e=>{if(e.pointerType==="mouse")mouse={x:e.clientX,y:e.clientY};cancel();});
  window.addEventListener("blur",cancel);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)cancel();});
  window.addEventListener("keydown",e=>{
    if(e.code==="Escape"){cancel();return;}
    if(!enabled()||e.target.isContentEditable||["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.code==="KeyQ"){
      e.preventDefault();
      if(e.repeat||press||!canStart())return;
      const index=activeIndex(),item=slots[index];if(!item)return;
      clearDrag();press={index,id:item.id,started:performance.now(),age:.05};return;
    }
    if(e.target.tagName==="BUTTON")return;
    if(e.code==="KeyE"){cancel();e.preventDefault();if(!reel())pickup();}
    if(/^Digit[1-6]$/.test(e.code))select(Number(e.code.slice(-1))-1);
  });
  window.addEventListener("keyup",e=>{
    if(e.code!=="KeyQ"||!press)return;
    e.preventDefault();
    const ok=valid(),{index,started}=press,p=aimPoint();
    cancel();if(!ok)return;
    if(performance.now()-started>=holdGestureMs)drop(index,p.x,p.y);
    else dropAtFeet(index);
  });
  return {cancel,update};
}
