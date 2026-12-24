import { createPickupAction } from "../character/pickup.js";

const icons={
  stick:'<svg viewBox="0 0 40 40"><path d="M9 33 30 9M17 24 10 13M25 15 34 17" fill="none" stroke="#C17B4A" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 30 28 11" stroke="#E8B17D" stroke-width="2.6" stroke-linecap="round"/></svg>',
  stone:'<svg viewBox="0 0 40 40"><path d="m5 26 5-14 15-5 11 11-4 13-18 4z" fill="currentColor"/><path d="m10 12 15-5 11 11-22 4z" fill="#ffffff" opacity=".24"/><path d="m5 26 9-4 18 9-18 4z" fill="#000000" opacity=".16"/></svg>',
  mushroom:'<svg viewBox="0 0 40 40"><path d="M17 19h7l3 14-7 3-7-3z" fill="#EBD8BE"/><path d="M5 19C5 4 35 3 35 19l-5 5H10z" fill="#D98B7D"/><path d="M9 16c2-6 9-8 14-7" fill="none" stroke="#ECA59A" stroke-width="3" stroke-linecap="round"/></svg>'
};
const title=kind=>kind[0].toUpperCase()+kind.slice(1);
export function bindPickups(viewport,character,walk,release,assets){
  const B=BABYLON,{scene}=viewport,root=character.root,slots=Array(4).fill(null);
  const hotbar=document.getElementById("hotbar"),button=document.getElementById("pickup-button");
  const buttons=[...hotbar.querySelectorAll("button")],feedback=document.getElementById("pickup-feedback");
  let selected=0,enabled=false,candidate=null,pending=null,action=null,held=null,check=0,feedbackTime=0;
  const range=.64;
  const marker=B.MeshBuilder.CreateTorus("pickup contact",{diameter:.66,thickness:.018,tessellation:28},scene);
  const material=new B.StandardMaterial("pickup contact tint",scene);material.emissiveColor=new B.Color3(.98,.91,.62);
  material.disableLighting=true;marker.material=material;marker.isPickable=false;marker.setEnabled(false);
  function renderSlots(){
    buttons.forEach((slot,i)=>{
      const item=slots[i];
      slot.setAttribute("aria-pressed",String(i===selected));
      slot.setAttribute("aria-label",`Slot ${i+1}: ${item?title(item.kind):"Empty"}`);
      slot.querySelector(".slot-icon").innerHTML=item?icons[item.kind]:"";
      slot.querySelector(".slot-icon").style.color=item?.color||"#99948b";
      slot.classList.toggle("occupied",!!item);
    });
  }
  buttons.forEach((slot,i)=>slot.addEventListener("click",()=>{selected=i;renderSlots();}));
  function emptySlot(){return slots[selected]===null?selected:slots.indexOf(null);}
  function distance(item){return Math.hypot(item.x-root.position.x,item.z-root.position.z);}
  function flash(message){feedback.textContent=message;feedback.hidden=false;feedbackTime=1.6;}
  function setCandidate(item){
    candidate=item;marker.setEnabled(!!item&&enabled&&!pending);
    button.hidden=!item||!enabled;
    button.disabled=emptySlot()<0||!!pending;
    button.textContent=pending?"Picking up…":emptySlot()<0?"Hotbar full":item?`Pick up ${title(item.kind).toLowerCase()}`:"Pick up";
    if(item){marker.position.set(item.x,item.surface+.014,item.z);}
  }
  function refresh(){
    let nearest=null,best=range;
    for(const item of viewport.getCollectibles()){
      if(!item.active)continue;
      const d=distance(item);if(d<best){best=d;nearest=item;}
    }
    if(nearest!==candidate)setCandidate(nearest);

  }
  function begin(){
    if(!enabled||pending)return;
    refresh();
    const slot=emptySlot();
    if(slot<0){flash("Hotbar full");return;}
    if(!candidate||distance(candidate)>range)return;
    pending={item:candidate,slot,phase:"stop",grabbed:false};
    release();setCandidate(candidate);
  }
  button.addEventListener("click",begin);
  window.addEventListener("keydown",e=>{
    if(!enabled||["INPUT","SELECT","BUTTON"].includes(e.target.tagName))return;
    if(e.code==="KeyE"){e.preventDefault();begin();}
    if(/^Digit[1-4]$/.test(e.code)){selected=Number(e.code.slice(-1))-1;renderSlots();}
  });
  function clearHeld(){if(held){held.dispose();held=null;}}
  function cancel(message,resetRig=true){
    clearHeld();pending=null;action=null;if(resetRig)walk.reset();
    if(message)flash(message);setCandidate(null);refresh();
  }
  function setActive(on){
    if(enabled===on)return;
    enabled=on;hotbar.hidden=!on;
    if(!on){clearHeld();pending=null;action=null;candidate=null;marker.setEnabled(false);button.hidden=true;feedback.hidden=true;}
    else {candidate=null;refresh();}
  }
  function grab(side){
    const {item,slot}=pending;
    if(slots[slot]||!viewport.takeCollectible(item))return;
    slots[slot]={kind:item.kind,color:item.color?.toHexString()};
    selected=slot;pending.grabbed=true;renderSlots();
    // One transient object follows the real hand socket until the item is stowed.
    held=assets[item.kind].mesh.clone("pickup in hand",null,true);
    held.parent=character.sockets["hand"+side];held.position.setAll(0);
    held.rotationQuaternion=B.Quaternion.Identity();held.scaling.set(...item.scale);
    held.isPickable=false;held.setEnabled(true);
    flash(title(item.kind)+" collected");marker.setEnabled(false);
  }
  function advance(dt){
    if(!pending)return false;
    const item=pending.item;
    if(action){
      if(action.update(dt))cancel(pending.grabbed?null:"Move a little closer");
      return true;
    }
    if(pending.phase==="stop"){
      walk.update(dt,B.Vector3.Zero());
      if(!walk.contacts().walking)pending.phase="face";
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
    if(!pending){check+=dt;if(check>=.10){check=0;refresh();}}
  }
  renderSlots();
  return {setActive,advance,update,cancel:(resetRig=true)=>{if(pending)cancel(null,resetRig);},busy:()=>!!pending};
}
