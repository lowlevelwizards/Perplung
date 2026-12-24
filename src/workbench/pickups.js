import { createThrowAction } from "../character/throw.js";
import { createPickupAction } from "../character/pickup.js";
import { gripRotation, setGripScale } from "../character/held.js";

const icons={
  stick:'<svg viewBox="0 0 40 40"><path d="M9 33 30 9M17 24 10 13M25 15 34 17" fill="none" stroke="#C17B4A" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 30 28 11" stroke="#E8B17D" stroke-width="2.6" stroke-linecap="round"/></svg>',
  stone:'<svg viewBox="0 0 40 40"><path d="m5 26 5-14 15-5 11 11-4 13-18 4z" fill="currentColor"/><path d="m10 12 15-5 11 11-22 4z" fill="#ffffff" opacity=".24"/><path d="m5 26 9-4 18 9-18 4z" fill="#000000" opacity=".16"/></svg>',
  mushroom:'<svg viewBox="0 0 40 40"><path d="M17 19h7l3 14-7 3-7-3z" fill="#EBD8BE"/><path d="M5 19C5 4 35 3 35 19l-5 5H10z" fill="#D98B7D"/><path d="M9 16c2-6 9-8 14-7" fill="none" stroke="#ECA59A" stroke-width="3" stroke-linecap="round"/></svg>'
};
const title=kind=>kind[0].toUpperCase()+kind.slice(1);
export function bindPickups(viewport,character,walk,release,assets,firepit){
  const B=BABYLON,{scene}=viewport,root=character.root,slots=Array(4).fill(null);
  const hotbar=document.getElementById("hotbar"),button=document.getElementById("pickup-button");
  const buttons=[...hotbar.querySelectorAll("button")],feedback=document.getElementById("pickup-feedback");
  let selected=0,enabled=false,candidate=null,pending=null,action=null,held=null,check=0,feedbackTime=0;
  let equipWanted=false,equipped=null,equippedSlot=-1,popTime=0,toss=null,drag=null,suppressClick=false;
  const ghost=document.getElementById("drop-ghost");
  const range=.64,approachRange=4.5;
  const outlines=Object.fromEntries(Object.entries(assets).map(([kind,asset])=>[kind,viewport.outlines.proxy(asset.mesh,"selected "+kind)]));
  let outlined=null;
  function outline(item){
    if(outlined===item)return;
    if(outlined)outlines[outlined.kind].hide();
    outlined=item;
    if(item)outlines[item.kind].show(item.matrix);
  }
  function renderSlots(){
    buttons.forEach((slot,i)=>{
      const item=slots[i];
      slot.setAttribute("aria-pressed",String(i===selected));
      slot.setAttribute("aria-label",`Slot ${i+1}: ${item?title(item.kind):"Empty"}${i===selected&&equipWanted&&item?", equipped":""}`);
      slot.querySelector(".slot-icon").innerHTML=item?icons[item.kind]:"";
      slot.querySelector(".slot-icon").style.color=item?.color||"#99948b";
      slot.classList.toggle("occupied",!!item);
      slot.classList.toggle("equipped",i===selected&&equipWanted&&!!item);
    });
    firepit.setEmptyHand(!equipWanted);
  }
  function selectSlot(i){
    if(pending||toss)return;
    equipWanted=i===selected&&equipWanted?false:!!slots[i];
    selected=i;renderSlots();syncEquip();
  }
  function clearDrag(){
    if(drag){clearTimeout(drag.timer);buttons[drag.index].classList.remove("dragging");drag=null;}
    ghost.hidden=true;firepit.setHover(false);
  }
  function startDrag(e,i){
    if(!enabled||pending||toss||!slots[i]||drag)return;
    drag={index:i,pointer:e.pointerId,x:e.clientX,y:e.clientY,started:performance.now(),held:false};
    buttons[i].setPointerCapture(e.pointerId);
    drag.timer=setTimeout(()=>{
      if(!drag)return;drag.held=true;buttons[i].classList.add("dragging");
    },220);
  }
  function moveDrag(e){
    if(!drag||drag.pointer!==e.pointerId)return;
    const d=Math.hypot(e.clientX-drag.x,e.clientY-drag.y);
    if(drag.held&&d>12){
      const item=slots[drag.index];
      ghost.innerHTML=icons[item.kind];ghost.style.color=item.color||"#99948b";
      ghost.hidden=false;ghost.style.left=e.clientX+"px";ghost.style.top=e.clientY+"px";
      firepit.setHover(item.kind==="stick"&&firepit.hit(e.clientX,e.clientY));
    }
  }
  function endDrag(e,canceled=false){
    if(!drag||drag.pointer!==e.pointerId)return;
    const current=drag,rect=hotbar.getBoundingClientRect(),dx=e.clientX-current.x,dy=e.clientY-current.y;
    const outside=e.clientX<rect.left-8||e.clientX>rect.right+8||e.clientY<rect.top-8||e.clientY>rect.bottom+8;
    const held=current.held||performance.now()-current.started>=220;
    clearDrag();
    if(held||canceled){
      suppressClick=true;setTimeout(()=>{suppressClick=false;},400);
      if(!canceled&&outside&&Math.hypot(dx,dy)>28)drop(current.index,dx,dy,e.clientX,e.clientY);
    }
  }
  buttons.forEach((slot,i)=>{
    slot.addEventListener("click",()=>{if(suppressClick){suppressClick=false;return;}selectSlot(i);});
    slot.addEventListener("contextmenu",e=>e.preventDefault());
    slot.addEventListener("pointerdown",e=>startDrag(e,i));
    slot.addEventListener("pointermove",moveDrag);
    slot.addEventListener("pointerup",e=>endDrag(e));
    slot.addEventListener("pointercancel",e=>endDrag(e,true));
    slot.addEventListener("lostpointercapture",e=>{if(drag?.pointer===e.pointerId)endDrag(e,true);});
  });
  function emptySlot(){return slots[selected]===null?selected:slots.indexOf(null);}
  function distance(item){return Math.hypot(item.x-root.position.x,item.z-root.position.z);}
  function flash(message){feedback.textContent=message;feedback.hidden=false;feedbackTime=1.6;}
  function setCandidate(item){
    candidate=item;outline(item&&item.active&&enabled?item:null);
    button.hidden=!item||!enabled;
    button.disabled=emptySlot()<0||!!pending||!!toss;
    button.textContent=toss?"Dropping…":pending?"Picking up…":emptySlot()<0?"Hotbar full":item?`Pick up ${title(item.kind).toLowerCase()}`:"Pick up";
  }
  function refresh(){
    let nearest=null,best=range;
    for(const item of viewport.getCollectibles()){
      if(!item.active)continue;
      const d=distance(item);if(d<best){best=d;nearest=item;}
    }
    if(nearest!==candidate)setCandidate(nearest);

  }
  function begin(item=null){
    if(!enabled||pending||toss)return;
    if(!item){refresh();item=candidate;}
    const slot=emptySlot();
    if(slot<0){flash("Hotbar full");return;}
    if(!item?.active)return;
    const d=distance(item);
    if(d>approachRange){flash("Move closer");return;}
    pending={item,slot,phase:d>range?"approach":"stop",grabbed:false};
    release();clearEquipped();setCandidate(item);
  }
  button.addEventListener("click",()=>begin());
  viewport.onTap((x,y)=>{
    if(!enabled||toss||pending)return false;
    const item=viewport.pickCollectible(x,y);
    if(!item)return false;
    begin(item);return true;
  });
  function approachPit(mode,index=selected){
    const camp=firepit.campfire,n=camp.fuelCount;
    if(mode==="feed"&&n>=5){flash("Firepit full · 5/5");return;}
    if(mode==="take"&&emptySlot()<0){flash("Hotbar full");return;}
    if(Math.hypot(root.position.x,root.position.z)>approachRange+camp.radius){flash("Move closer to the firepit");return;}
    pending={pit:mode,index,phase:"approach"};
    release();setCandidate(null);firepit.setSelected(true);
  }
  firepit.onInteract(()=>{
    if(!enabled)return false;
    if(pending||toss)return true;
    const camp=firepit.campfire;
    if(equipWanted&&slots[selected]?.kind==="stick"){approachPit("feed");return true;}
    if(!equipWanted&&!camp.lit&&camp.fuelCount>0&&camp.fuelCount<3){approachPit("take");return true;}
    if(!camp.lit&&camp.fuelCount>=3){approachPit("light");return true;}
    return false;
  });
  window.addEventListener("keydown",e=>{
    if(!enabled||["INPUT","SELECT","BUTTON"].includes(e.target.tagName))return;
    if(e.code==="KeyE"){e.preventDefault();begin();}
    if(/^Digit[1-4]$/.test(e.code))selectSlot(Number(e.code.slice(-1))-1);
  });
  // Both pickup and equipped views share the same real asset and hand socket.
  function makeHandModel(item,side,name){
    const mesh=assets[item.kind].mesh.clone(name,null,true);
    mesh.parent=character.sockets["hand"+side];
    mesh.rotationQuaternion=gripRotation(B,item.kind,side);
    setGripScale(B,mesh,item);
    if(item.kind==="stone"&&item.color){
      mesh.material=mesh.material.clone(name+" tint");
      mesh.material.diffuseColor=B.Color3.FromHexString(item.color);
      mesh.metadata={privateMaterial:mesh.material};
    }
    mesh.isPickable=false;mesh.setEnabled(true);
    return mesh;
  }
  function disposeHand(mesh){
    if(!mesh)return;
    const privateMaterial=mesh.metadata?.privateMaterial;
    mesh.dispose();privateMaterial?.dispose();
  }
  function clearHeld(){disposeHand(held);held=null;}
  function clearEquipped(){firepit.setHeldStick(false);disposeHand(equipped);equipped=null;equippedSlot=-1;walk.setCarrying(false);}
  function syncEquip(){
    const item=enabled&&!pending&&!toss&&equipWanted?slots[selected]:null;
    if(item&&equippedSlot===selected&&equipped)return;
    clearEquipped();
    if(!item)return;
    equipped=makeHandModel(item,"R","equipped item: "+item.kind);
    equippedSlot=selected;popTime=0;
    setGripScale(B,equipped,item,.12);
    walk.setCarrying(item.kind);firepit.setHeldStick(item.kind==="stick");
    const slot=buttons[selected];slot.classList.remove("equipping");
    void slot.offsetWidth;slot.classList.add("equipping");
  }
  function cancel(message,resetRig=true){
    clearHeld();pending=null;action=null;firepit.setSelected(false);if(resetRig)walk.reset();
    if(message)flash(message);setCandidate(null);refresh();syncEquip();
  }
  function setActive(on){
    if(enabled===on)return;
    enabled=on;hotbar.hidden=!on;
    if(!on){clearDrag();finishDrop();clearHeld();clearEquipped();pending=null;action=null;candidate=null;outline(null);firepit.setSelected(false);button.hidden=true;feedback.hidden=true;}
    else {candidate=null;refresh();syncEquip();}
  }
  function grab(side){
    const {item,slot}=pending;
    if(slots[slot]||!viewport.takeCollectible(item))return;
    slots[slot]={kind:item.kind,color:item.color?.toHexString(),scale:[...item.scale],record:item};
    selected=slot;equipWanted=true;pending.grabbed=true;renderSlots();
    held=makeHandModel(slots[slot],side,"pickup in hand");
    flash(title(item.kind)+" collected");outline(null);
  }
  function drop(index,dx,dy,screenX,screenY,feed=false){
    const item=slots[index];
    if(!enabled||pending||toss||!item||item.record.active)return;
    const camp=firepit.campfire,point=feed?camp.root.position:viewport.groundAt(screenX,screenY);
    const intoPit=item.kind==="stick"&&(feed||firepit.hit(screenX,screenY)||point&&Math.hypot(point.x,point.z)<camp.radius);
    if(intoPit&&!feed){approachPit("feed",index);return;}
    if(!point){flash("Aim at the ground");return;}
    const direction=point.subtract(root.position);direction.y=0;
    const reach=direction.length();
    if(!intoPit&&reach>4.5){flash("Too far to toss");return;}
    const d=Math.hypot(point.x,point.z),radius=camp.radius+.10;
    // Don't bury loose objects in the stones.
    if(!intoPit&&d<radius){flash("Choose clear ground");return;}
    const front=new B.Vector3(-Math.sin(root.rotation.y),0,-Math.cos(root.rotation.y));
    const alignment=reach>.03?B.Vector3.Dot(front,direction.scale(1/reach)):1;
    const style=reach<.50&&alignment>-.30?"place":alignment<-.52&&reach<2.0?"behind":reach<1.65?"underhand":"overhand";
    const placement=intoPit?camp.nextFuel():item.record.prepareDrop(point.x,point.z,Math.atan2(direction.x,direction.z));
    if(!placement){flash("Firepit full · 5/5");return;}
    let mesh;
    if(equipped&&equippedSlot===index){
      mesh=equipped;equipped=null;equippedSlot=-1;firepit.setHeldStick(false);setGripScale(B,mesh,item);
    }else{clearEquipped();mesh=makeHandModel(item,"R","dropping item");}
    mesh.name="dropping item: "+item.kind;
    toss={item,index,placement,mesh,style,reach,point,phase:"stop",time:0,released:false,intoPit};
    slots[index]=null;if(selected===index)equipWanted=false;
    renderSlots();walk.setCarrying(item.kind);release();setCandidate(null);
    firepit.setSelected(intoPit);
  }
  function releaseDrop(){
    const s=toss,world=s.mesh.computeWorldMatrix(true).clone();
    const scale=new B.Vector3(),startQ=new B.Quaternion(),start=new B.Vector3();
    world.decompose(scale,startQ,start);
    s.mesh.parent=null;s.mesh.position.copyFrom(start);s.mesh.rotationQuaternion=startQ.clone();
    const startScale=scale.clone();s.mesh.scaling.copyFrom(startScale);
    const endQ=new B.Quaternion(),end=new B.Vector3(),endScale=new B.Vector3();
    s.placement.matrix.decompose(endScale,endQ,end);
    Object.assign(s,{released:true,start,startQ,startScale,end,endQ,endScale});
    walk.setCarrying(false);
  }
  function finishDrop(){
    if(!toss)return;
    const s=toss;toss=null;
    // Even if the player changes view mid-toss, the world receives the same item.
    const dropped=s.intoPit?firepit.campfire.addFuel(s.placement,s.item):viewport.dropCollectible(s.item.record,s.placement);
    if(!dropped){slots[s.index]=s.item;renderSlots();}
    disposeHand(s.mesh);firepit.setSelected(false);setCandidate(null);
    if(enabled){refresh();syncEquip();flash(dropped?s.intoPit?(firepit.campfire.fuelCount===3?"Fire ready · Tap to light":`Stick added · ${firepit.campfire.fuelCount}/5`):title(s.item.kind)+" dropped":"Could not drop item");}
  }
  function updateDrop(dt){
    const s=toss;
    if(s.phase==="stop"){
      walk.update(dt,B.Vector3.Zero());if(!walk.contacts().walking)s.phase="face";return true;
    }
    if(s.phase==="face"){
      const direction=s.point.subtract(root.position);direction.y=0;
      const delta=Math.atan2(Math.sin(Math.atan2(-direction.x,-direction.z)-root.rotation.y),Math.cos(Math.atan2(-direction.x,-direction.z)-root.rotation.y));
      if(s.style!=="behind"&&direction.length()>.08&&(Math.abs(delta)>.12||walk.contacts().walking)){
        walk.update(dt,direction.normalize().scale(.22),true);return true;
      }
      // The same crouch/reach action handles gentle placement, with its grip reversed.
      const end=s.placement.matrix.getTranslation();
      s.motion=s.style==="place"?createPickupAction(character,{x:s.point.x,y:end.y+.04,z:s.point.z},releaseDrop,"R"):
        createThrowAction(character,s.style,releaseDrop);
      s.phase="motion";
    }
    if(!s.motionDone){s.motionDone=s.motion.update(dt);if(s.motionDone&&!s.released)releaseDrop();}
    if(!s.released)return true;
    s.time+=dt;
    const duration=s.style==="place"?.18:Math.min(.95,.28+s.reach*.16);
    const t=Math.min(1,s.time/duration);
    s.mesh.position.copyFrom(B.Vector3.Lerp(s.start,s.end,t));
    const arc=s.style==="place"?.025:s.style==="behind"?.52:s.style==="underhand"?.30:.65;
    s.mesh.position.y+=arc*4*t*(1-t);
    s.mesh.scaling.copyFrom(B.Vector3.Lerp(s.startScale,s.endScale,t));
    const tumble=B.Quaternion.RotationAxis(B.Axis.Z,2*Math.PI*t*(s.style==="place"?0:1));
    s.mesh.rotationQuaternion=B.Quaternion.Slerp(s.startQ,s.endQ,t).multiply(tumble);
    if(t>=1&&s.motionDone){walk.reset();finishDrop();}
    return true;
  }
  function advancePit(dt){
    const p=pending,camp=firepit.campfire,d=Math.hypot(root.position.x,root.position.z);
    const direction=new B.Vector3(-root.position.x,0,-root.position.z);
    if(p.phase==="approach"){
      if(d>1.18){walk.update(dt,direction.normalize().scale(.44));return true;}
      p.phase="stop";
    }
    walk.update(dt,B.Vector3.Zero());
    if(walk.contacts().walking)return true;
    if(d>1.35){p.phase="approach";return true;}
    const delta=Math.atan2(Math.sin(Math.atan2(-direction.x,-direction.z)-root.rotation.y),Math.cos(Math.atan2(-direction.x,-direction.z)-root.rotation.y));
    if(d>.08&&Math.abs(delta)>.12){walk.update(dt,direction.normalize().scale(.22),true);return true;}
    pending=null;firepit.setSelected(false);
    if(p.pit==="feed"){drop(p.index,0,0,0,0,true);return true;}
    if(p.pit==="light"){camp.light();return true;}
    const slot=emptySlot(),item=slot>=0?camp.takeFuel():null;
    if(item){slots[slot]=item;selected=slot;equipWanted=true;renderSlots();syncEquip();flash("Stick recovered");}
    return true;
  }
  function advance(dt){
    if(toss)return updateDrop(dt);
    if(!pending)return false;
    if(pending.pit)return advancePit(dt);
    const item=pending.item;
    if(action){
      if(action.update(dt))cancel(pending.grabbed?null:"Move a little closer");
      return true;
    }
    if(!item.active&&!pending.grabbed){cancel("Item no longer available",false);return true;}
    if(pending.phase==="approach"){
      const d=distance(item);
      if(d<=range-.06){pending.phase="stop";walk.update(dt,B.Vector3.Zero());}
      else walk.update(dt,new B.Vector3(item.x-root.position.x,0,item.z-root.position.z).normalize().scale(.44));
      return true;
    }
    if(pending.phase==="stop"){
      walk.update(dt,B.Vector3.Zero());
      if(!walk.contacts().walking)pending.phase=distance(item)>range?"approach":"face";
      return true;
    }
    if(distance(item)>range+.015||!item.active){cancel("Move closer");return true;}
    const direction=new B.Vector3(item.x-root.position.x,0,item.z-root.position.z);
    const delta=Math.atan2(Math.sin(Math.atan2(-direction.x,-direction.z)-root.rotation.y),Math.cos(Math.atan2(-direction.x,-direction.z)-root.rotation.y));
    if(direction.length()>.045&&(Math.abs(delta)>.085||walk.contacts().walking)){
      walk.update(dt,direction.normalize().scale(.22),true);
      return true;
    }
    action=createPickupAction(character,item,grab);
    return true;
  }
  function update(dt){
    if(!enabled)return;
    if(feedbackTime>0){feedbackTime-=dt;if(feedbackTime<=0)feedback.hidden=true;}
    if(equipped&&popTime<.22){
      popTime=Math.min(.22,popTime+dt);
      const t=popTime/.22,q=t-1;
      // Small, damped overshoot, pivoted around the actual grasp.
      const scale=.12+.88*(1+2.15*q*q*q+1.15*q*q);
      setGripScale(B,equipped,slots[equippedSlot],scale);
    }
    if(!pending&&!toss){check+=dt;if(check>=.10){check=0;refresh();}}
  }
  renderSlots();
  return {setActive,advance,update,cancel:(resetRig=true)=>{clearDrag();finishDrop();if(pending)cancel(null,resetRig);},interruptApproach:()=>{if(pending&&!action)cancel(null,false);},busy:()=>!!pending||!!toss};
}
