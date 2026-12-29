import {isDiscovery} from "../game/dowsing.js";
import {fishKinds,isFish,featherStyles} from "../game/catalog.js";
import { holdGestureMs } from "../game/actions.js";
import {leftSlot,rightSlot} from "../game/items.js";
import {sameSlotItem} from "./interaction/lifecycle.js";
import { foodKind } from "../game/vitality.js";
const icons={
  basket:'<svg viewBox="0 0 40 40"><ellipse cx="20" cy="21" rx="15" ry="9" fill="#CB985E"/><path d="M6 20l3 12h22l3-12" fill="#B88349"/><ellipse cx="20" cy="19" rx="15" ry="6" fill="#DEB67C"/><path d="M16 16q4-9 8 0" fill="none" stroke="#A86C3D" stroke-width="3"/></svg>',
  cloth:'<svg viewBox="0 0 40 40"><path d="M7 12l23-4 5 8-5 5 5 9-24 4-6-8 4-6z" fill="#CCB29D"/><path d="M6 8l24-4 5 8-5 5 5 9-24 4-6-8 4-6z" fill="#F1DFC5"/><path d="m9 23 21-4" stroke="#C8A89D" stroke-width="2"/></svg>',
  thread:'<svg viewBox="0 0 40 40"><path d="M9 8h22v24H9z" fill="#C28046"/><ellipse cx="20" cy="32" rx="13" ry="5" fill="#BB7743"/><rect x="10" y="11" width="20" height="19" rx="6" fill="#EBD1A5"/><path d="M11 17h18m-18 6h18" stroke="#CDB18A" stroke-width="1.7"/><path d="M26 27q8 0 10 6" fill="none" stroke="#EBD1A5" stroke-width="3.4" stroke-linecap="round"/><ellipse cx="20" cy="8" rx="13" ry="5" fill="#D99857"/><ellipse cx="20" cy="8" rx="3.4" ry="1.9" fill="#855135"/></svg>',
  rope:'<svg viewBox="0 0 40 40"><path d="M20 20C8 5 2 16 5 24c3 8 10 1 15-4 12-15 18-4 15 4-3 8-10 1-15-4Z" fill="none" stroke="#B38761" stroke-width="8" stroke-linejoin="round"/><path d="M20 18C8 5 3 15 6 22c3 7 10 1 14-4 12-13 17-3 14 4-3 7-10 1-14-4Z" stroke="#D8AD7D" stroke-width="5.6" stroke-linejoin="round" fill="none"/><path d="m8 13 3 5m3-6 2 5m-9 6 4 3m18-13 3 5m-8-4 3 4m4 5 3 3" stroke="#B88E67" stroke-width="1.4"/><path d="M18 13v14m4-14v14" stroke="#AC7C55" stroke-width="4.5" stroke-linecap="round"/><path d="M18 13v13m4-13v13" stroke="#DCB184" stroke-width="2.8" stroke-linecap="round"/><path d="M29 26q3 2 6 2" stroke="#CD9F72" stroke-width="4" stroke-linecap="round"/></svg>',
  torch:'<svg viewBox="0 0 40 40"><path d="M9 34 26 12" stroke="#BE7847" stroke-width="7" stroke-linecap="round"/><path d="M20 18 29 7" stroke="#E4CEB2" stroke-width="11" stroke-linecap="round"/><path d="m19 14 9 7m-4-14 9 7" stroke="#A58462" stroke-width="2.5"/></svg>',
  berry:'<svg viewBox="0 0 40 40"><path d="M20 14V4" fill="none" stroke="#87a84e" stroke-width="4" stroke-linecap="round"/><g fill="#69466F" stroke="#865883" stroke-width="1"><circle cx="15" cy="17" r="6"/><circle cx="25" cy="17" r="6"/><circle cx="12" cy="24" r="6"/><circle cx="20" cy="24" r="6"/><circle cx="28" cy="24" r="6"/><circle cx="16" cy="31" r="6"/><circle cx="24" cy="31" r="6"/></g><g fill="#a4c65e"><ellipse cx="14" cy="12" rx="7" ry="2.8" transform="rotate(20 14 12)"/><ellipse cx="25" cy="12" rx="7" ry="2.8" transform="rotate(-20 25 12)"/><ellipse cx="20" cy="13" rx="3" ry="4"/></g></svg>',
  pot:'<svg viewBox="0 0 40 40"><path d="M7 15Q1 7 12 12M33 15Q39 7 28 12" stroke="#B1B2B5" stroke-width="3.5" fill="none"/><path d="M8 12h24l2 10-4 9H10L6 22z" fill="#71767C"/><ellipse cx="20" cy="12" rx="13" ry="5" fill="#45494D" stroke="#A4A7AA" stroke-width="2.5"/><path d="M11 26l3 3h12" stroke="#909399" stroke-width="2" fill="none"/></svg>',
  branch:'<svg viewBox="0 0 40 40"><path d="M9 34L15 25 20 18 27 10" fill="none" stroke="#C9824D" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 17l-6-3" stroke="#C9824D" stroke-width="3.8" stroke-linecap="round"/><path d="M22 12l2-6 5-2 5 3 1 5-5 5-6-1Z" fill="#C9824D"/><path d="M12 31l8-12m6-10 4-2" fill="none" stroke="#fff" stroke-opacity=".24" stroke-width="1.6" stroke-linecap="round"/></svg>',
  stick:'<svg viewBox="0 0 40 40"><path d="M9 33 30 9M17 24 10 13M25 15 34 17" fill="none" stroke="#C17B4A" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 30 28 11" stroke="#E8B17D" stroke-width="2.6" stroke-linecap="round"/></svg>',
  stone:'<svg viewBox="0 0 40 40"><path d="m5 26 5-14 15-5 11 11-4 13-18 4z" fill="currentColor"/><path d="m10 12 15-5 11 11-22 4z" fill="#ffffff" opacity=".24"/><path d="m5 26 9-4 18 9-18 4z" fill="#000000" opacity=".16"/></svg>',
  mushroom:'<svg viewBox="0 0 40 40"><path d="M17 19h7l3 14-7 3-7-3z" fill="#EBD8BE"/><path d="M5 19C5 4 35 3 35 19l-5 5H10z" fill="#D98B7D"/><path d="M9 16c2-6 9-8 14-7" fill="none" stroke="#ECA59A" stroke-width="3" stroke-linecap="round"/></svg>'
};
icons.forkedStick='<svg viewBox="0 0 40 40"><path d="M20 34L21 18 8 6M21 18 32 7" fill="none" stroke="#C9824D" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 30l1-10L10 9" fill="none" stroke="#E8B17D" stroke-width="1.8" stroke-linecap="round"/></svg>';
icons.relic='<svg viewBox="0 0 40 40"><path d="M20 4l15 8v17l-15 7-15-7V12z" fill="#486C71"/><path d="M20 7l12 7v12l-12 7-12-7V14z" fill="#72A8A0"/><path d="m20 12 8 8-8 8-8-8z" fill="#D9BA79"/></svg>';
icons.leafCache='<svg viewBox="0 0 40 40"><path d="m5 26 6-12 11 8 7-12 7 15-17 5z" fill="#B58C58"/><path d="m12 14 7 14m10-17-6 17" stroke="#8D8352" stroke-width="2"/></svg>';
icons.relicCache=icons.stone;
const fishColors={minnow:["#8199AA","#B7CBD0"],perch:["#8DA24C","#E5A04E"],trout:["#B79182","#D98E85"],carp:["#D5A052","#F1C974"]};
for(const kind of fishKinds){
  const [body,fin]=fishColors[kind],fat=kind==="carp"||kind==="perch",band=kind==="perch"?'<path d="M14 10l2 15m4-17 2 19m4-17 2 14" stroke="#50603B" stroke-width="2.7"/>':kind==="trout"?'<path d="M13 15h14" stroke="#E9A091" stroke-width="3"/><g fill="#685E56"><circle cx="15" cy="11" r="1.5"/><circle cx="21" cy="13" r="1.5"/><circle cx="25" cy="10" r="1.2"/></g>':"";
  icons[kind]='<svg viewBox="0 0 40 40"><path d="M28 18l9-8-1 10 1 10-9-8" fill="'+fin+'"/><ellipse cx="18" cy="20" rx="14" ry="'+(fat?10:7)+'" fill="'+body+'"/><path d="M16 11l5-5 5 6M14 25l7 7 3-7" fill="'+fin+'"/>'+band+'<circle cx="9" cy="18" r="2" fill="#333E3D"/></svg>';
}
icons.rod='<svg viewBox="0 0 40 40"><path d="M6 34Q17 16 34 5" stroke="#C9824D" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M10 27l4 3m-1-7 4 3" stroke="#F0D9B1" stroke-width="2.5"/><path d="M34 5Q35 15 29 25" stroke="#EAD6B3" stroke-width="1.2" fill="none"/><circle cx="29" cy="28" r="4" fill="#E56D50"/><path d="M25 28h8v3h-8" fill="#F2D7AD"/></svg>';
for(const [kind,p] of Object.entries(featherStyles))icons[kind]=`<svg viewBox="0 0 40 40"><path d="M9 30Q2 17 18 8Q26 3 36 4Q35 26 16 32Z" fill="${p.base}"/><path d="M14 30Q23 12 36 4Q35 26 16 32Z" fill="${p.tip}"/><path d="M6 36Q17 21 32 7" fill="none" stroke="${p.shaft}" stroke-width="2.4" stroke-linecap="round"/><path d="m15 26-5-7m10 1-3-8m2 8 8 1" stroke="${p.side}" fill="none" stroke-width="1.6" stroke-linecap="round"/></svg>`;
export const itemTitle=(kind,cooked=false)=>cooked?"Cooked "+(kind==="mushroom"?"mushroom":kind):featherStyles[kind]?featherStyles[kind].name:kind==="forkedStick"?"Forked stick":kind==="relic"?"Carved relic":isDiscovery(kind)?"Concealed find":kind==="rod"?"Fishing rod":kind==="burntTorch"?"Burnt torch":kind==="torch"?"Unlit torch":kind==="cloth"?"Cloth scrap":kind==="thread"?"Thread spool":kind==="rope"?"Rope coil":(kind==="basket"||kind==="openBasket")?"Wicker basket":kind[0].toUpperCase()+kind.slice(1);
const appearance=item=>item?JSON.stringify([item.kind,!!item.cooked,item.color??null,item.burnUntil??0,item.fuelTicks??null,item.sizeClass??null]):"";
const itemIcon=item=>isFish(item.kind)?(item.cooked?icons[item.kind].replaceAll(fishColors[item.kind][0],"#AD8153").replaceAll(fishColors[item.kind][1],"#D6A66D"):icons[item.kind]):item.kind==="openBasket"?icons.basket:item.kind==="torch"?(item.fuelTicks===0?icons.torch.replace("#E4CEB2","#54463C").replace("#BE7847","#745749"):item.burnUntil?icons.torch.replace("</svg>",'<path d="M26 15Q18 8 29 1q-1 7 5 7 5 8-8 7" fill="#FFB94F"/><path d="M27 13q-3-4 1-7 6 6-1 7" fill="#FFF1AC"/></svg>'):icons.torch):item.cooked?icons.mushroom.replace("#D98B7D","#B67548").replace("#ECA59A","#E9A76B").replace("#EBD8BE","#DBBA88"):item.kind==="mushroom"?icons.mushroom.replace("#D98B7D",item.color||"#D98B7D"):item.kind==="stick"&&item.color?icons.stick.replace("#C17B4A",item.color):(item.kind==="branch"||item.kind==="forkedStick")&&item.color?icons[item.kind].replaceAll("#C9824D",item.color):icons[item.kind];
// DOM and gestures only. The controller owns the inventory and all world actions.
export function bindHotbar({state,onSelect,onDrop,onHover,onPickup,onEat}){
  const bar=document.getElementById("hotbar"),button=document.getElementById("pickup-button"),feedback=document.getElementById("pickup-feedback"),ghost=document.getElementById("drop-ghost");
  const buttons=[...bar.querySelectorAll("button")],iconsBySlot=buttons.map(b=>b.querySelector(".slot-icon")),pipsBySlot=buttons.map(b=>b.querySelector(".stack-pips"));
  let currentCandidate=null,candidateOptions={},drag=null,suppressClick=false,suppressTimer=null,feedbackTime=0,buttonVisual=null;
  const displayed=buttons.map(()=>({appearance:null,selected:null,equipped:null,count:null,label:null}));
  function render(){
    const model=state(),{slots,counts,selected,equipWanted}=model;
    if(drag&&!sameSlotItem(slots,drag.index,drag.item.id))invalidateDrag(drag);
    buttons.forEach((slot,i)=>{
      const item=slots[i],equipped=(i===selected&&equipWanted||i>=leftSlot)&&!!item,current=displayed[i],look=appearance(item),count=counts[i]??0,pressed=i===selected||i>=leftSlot&&!!item;
      if(current.appearance!==look){
        current.appearance=look;
        iconsBySlot[i].innerHTML=item?itemIcon(item):"";iconsBySlot[i].style.color=item?.color||"#99948b";
        slot.classList.toggle("occupied",!!item);
        if(i>=leftSlot){slot.hidden=!item;slot.classList.toggle("two-handed",item?.kind==="pot");}
      }
      if(current.selected!==pressed){current.selected=pressed;slot.setAttribute("aria-pressed",String(pressed));}
      if(current.equipped!==equipped){current.equipped=equipped;slot.classList.toggle("equipped",equipped);}
      if(current.count!==count){
        current.count=count;slot.dataset.count=count;
        const pips=pipsBySlot[i];if(pips){for(let j=0;j<4;j++)pips.children[j].classList.toggle("filled",j<count);pips.hidden=count<2;}
      }
      const label=`${i>=leftSlot?(item?.kind==="pot"?"Both hands":i===leftSlot?"Left hand":"Right hand"):"Slot "+(i+1)}: ${item?(item.burnUntil?"Lit torch":(item.sizeClass?item.sizeClass+" ":"")+itemTitle(item.type??item.kind,item.cooked)):"Empty"}${count>1?", "+count+" items":""}${equipped?", equipped":""}`;
      if(current.label!==label){current.label=label;slot.setAttribute("aria-label",label);}
    });
    updateButton(model);
  }
  function clearDrag(){
    if(drag){clearTimeout(drag.timer);buttons[drag.index].classList.remove("dragging","bunch-ready");drag=null;}
    ghost.hidden=true;onHover(null);
  }
  function invalidateDrag(d){
    if(d.invalid)return;
    d.invalid=true;clearTimeout(d.timer);buttons[d.index].classList.remove("dragging","bunch-ready");
    ghost.hidden=true;onHover(null);
  }
  function startDrag(e,i){
    const {enabled,busy,slots,counts}=state();
    if(!enabled||busy||!slots[i]||drag)return;
    drag={index:i,pointer:e.pointerId,x:e.clientX,y:e.clientY,held:false,moving:false,all:false,count:counts[i],item:slots[i]};
    buttons[i].setPointerCapture(e.pointerId);
    drag.timer=setTimeout(()=>{if(!drag||drag.moving)return;drag.held=true;buttons[i].classList.add("bunch-ready");},holdGestureMs);
  }
  function moveDrag(e){
    if(!drag||drag.pointer!==e.pointerId)return;
    if(!sameSlotItem(state().slots,drag.index,drag.item.id))invalidateDrag(drag);
    if(drag.invalid)return;
    if(!drag.moving&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>12){
      drag.moving=true;drag.all=drag.held&&drag.count>1;clearTimeout(drag.timer);
      buttons[drag.index].classList.add("dragging");
    }
    if(drag.moving){
      const item=drag.item;
      if(ghost.hidden){ghost.innerHTML=itemIcon(item)+(drag.all?'<span class="ghost-bunch">'+Array.from({length:drag.count},()=>'<i></i>').join("")+'</span>':"");ghost.style.color=item.color||"#99948b";ghost.hidden=false;}
      ghost.style.left=e.clientX+"px";ghost.style.top=e.clientY+"px";
      onHover(item,e.clientX,e.clientY,drag.all);
    }
  }
  function endDrag(e,canceled=false){
    if(!drag||drag.pointer!==e.pointerId)return;
    const d=drag,r=bar.getBoundingClientRect(),dx=e.clientX-d.x,dy=e.clientY-d.y;
    const outside=e.clientX<r.left-8||e.clientX>r.right+8||e.clientY<r.top-8||e.clientY>r.bottom+8;
    const moving=d.moving||Math.hypot(dx,dy)>28,all=d.moving?d.all:d.held&&d.count>1;
    const valid=!d.invalid&&sameSlotItem(state().slots,d.index,d.item.id);
    clearDrag();
    if(moving||d.held||canceled||!valid){
      suppressClick=true;clearTimeout(suppressTimer);suppressTimer=setTimeout(()=>{suppressClick=false;},400);
      if(valid&&!canceled&&outside&&Math.hypot(dx,dy)>28)onDrop(d.index,e.clientX,e.clientY,all);
    }
  }
  buttons.forEach((slot,i)=>{
    slot.addEventListener("click",()=>{if(suppressClick){suppressClick=false;return;}onSelect(i);});
    slot.addEventListener("pointerdown",e=>startDrag(e,i));
    slot.addEventListener("pointermove",moveDrag);
    slot.addEventListener("pointerup",e=>endDrag(e));
    for(const type of ["pointercancel","lostpointercapture"])slot.addEventListener(type,e=>endDrag(e,true));
  });
  function edible(model){return model.equipWanted&&!!foodKind(model.slots[model.selected]);}
  function updateButton(model=state()){
    const {enabled,busy,canEat}=model,item=currentCandidate,{full,toss}=candidateOptions;
    const eat=!!(edible(model)&&canEat);
    const hidden=!enabled||!item&&!eat,disabled=!!busy||!!full&&!eat;
    if(button.hidden!==hidden)button.hidden=hidden;
    if(button.disabled!==disabled)button.disabled=disabled;
    const label=eat?"Eat food":toss?"Dropping…":busy?"Picking up…":full?"Hotbar full":item?.kind==="openBasket"?"Store item":isDiscovery(item?.kind)?"Uncover find":item?.kind==="basket"?"Open basket":item?`Pick up ${(item.burnUntil?"Lit torch":itemTitle(item.type??item.kind,item.cooked)).toLowerCase()}`:"Pick up";
    if(button.getAttribute("aria-label")!==label)button.setAttribute("aria-label",label);
    const visual=eat?"eat":appearance(item);
    if(buttonVisual!==visual){
      buttonVisual=visual;
      button.innerHTML=eat?'<svg viewBox="0 0 40 40"><path d="M10 8v12m5-12v12m5-12v14M28 8c-5 5-5 13 0 15v11" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" fill="none"/></svg>':item?itemIcon(item)+((item.kind==="basket"||item.kind==="openBasket")?"":'<span class="pickup-plus" aria-hidden="true">+</span>'):"";
      button.classList.toggle("eat-action",eat);
      button.style.color=!eat&&item?.kind==="stone"?item.color||"#99948b":"#fff";
    }
  }
  let pickupPress=null;
  const actionId=model=>edible(model)&&model.canEat?"eat:"+model.slots[model.selected]?.id:"pickup:"+currentCandidate?.id;
  button.addEventListener("pointerdown",()=>{pickupPress={started:performance.now(),id:actionId(state())};});
  button.addEventListener("pointercancel",()=>{pickupPress=null;});
  button.addEventListener("click",()=>{
    const press=pickupPress;pickupPress=null;const model=state();
    if(press&&press.id!==actionId(model))return;
    const all=press!==null&&performance.now()-press.started>=holdGestureMs;
    if(edible(model)&&model.canEat)onEat();else onPickup(all);
  });
  return {
    render,clearDrag,
    blockHands(){for(const i of [leftSlot,rightSlot])if(!buttons[i].hidden){buttons[i].classList.remove("hand-blocked");void buttons[i].offsetWidth;buttons[i].classList.add("hand-blocked");}},
    setActive(on){bar.hidden=!on;if(!on){clearDrag();button.hidden=true;feedback.hidden=true;}},
    candidate(item,options){currentCandidate=item;candidateOptions=options;updateButton();},
    flash(message){feedback.textContent=message;feedback.hidden=false;feedbackTime=1.6;},
    updateButton,
    update(dt){if(feedbackTime>0){feedbackTime-=dt;if(feedbackTime<=0)feedback.hidden=true;}},
    pop(i){
      const icon=iconsBySlot[i];for(const animation of icon.getAnimations())animation.cancel();
      icon.animate([{transform:"scale(.65)",easing:"ease-out"},{transform:"scale(1.12)",offset:.65,easing:"ease-out"},{transform:"scale(1)"}],{duration:220});
    }
  };
}
