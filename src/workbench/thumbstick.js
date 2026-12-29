// Touch-only response curve. The shared motor still owns the four gaits,
// speed, stamina and animation; keyboard and automatic approaches are unchanged.
export const thumbstickDeadZone=.08;
const response=[
  [thumbstickDeadZone,0],
  [.38,.32], // relaxed -> steady
  [.70,.60], // steady -> jog
  [.92,.86], // jog -> run
  [1,1]
];
export function thumbstickStrength(radius){
  if(radius<=thumbstickDeadZone)return 0;
  if(radius>=1)return 1;
  let i=1;while(radius>response[i][0])i++;
  const [x0,y0]=response[i-1],[x1,y1]=response[i];
  return y0+(y1-y0)*(radius-x0)/(x1-x0);
}
export const thumbstickTravel=(baseDiameter,knobDiameter)=>Math.max(1,(baseDiameter-knobDiameter)*.5-3);

// The stick has one physical input owner. Native touch identifiers let us
// reconcile against Safari's complete touch list even if a pointer capture
// or release is lost; other devices use pointer events with window fallback.
export function bindThumbstick(stick,knob,{enabled,start,stop,eventWindow=window}){
  const nativeTouch="ontouchstart" in eventWindow;
  let owner=null,x=0,y=0,travel=1;
  const capture={capture:true,passive:false};
  function set(nx,ny){
    const length=Math.hypot(nx,ny),scale=length>1?1/length:1;
    x=nx*scale;y=ny*scale;
    knob.style.transform=`translate(${x*travel}px,${y*travel}px)`;
  }
  function read(contact){
    const r=stick.getBoundingClientRect();
    travel=thumbstickTravel(Math.min(r.width,r.height),knob.offsetWidth);
    set((contact.clientX-r.left-r.width/2)/travel,(contact.clientY-r.top-r.height/2)/travel);
  }
  function reset(){
    const held=owner;owner=null;
    set(0,0);
    if(held?.kind==="pointer"&&stick.hasPointerCapture?.(held.id)){
      try{stick.releasePointerCapture(held.id);}catch{} // browser may have cancelled already
    }
  }
  function end(){if(owner){reset();stop();}}
  function begin(kind,id,contact){
    if(!enabled()||owner)return false;
    start();owner={kind,id};read(contact);return true;
  }
  function matches(id,kind){return owner?.kind===kind&&owner.id===id;}
  function touchIn(list,id){for(let i=0;i<list.length;i++)if(list[i].identifier===id)return list[i];return null;}
  function reconcile(e){
    if(owner?.kind==="touch"&&!touchIn(e.touches,owner.id))end();
  }
  if(nativeTouch){
    eventWindow.addEventListener("touchstart",e=>{
      // A new contact can reuse an identifier after its lost end event.
      if(owner?.kind==="touch"&&touchIn(e.changedTouches,owner.id))end();
      else reconcile(e);
    },capture);
    stick.addEventListener("touchstart",e=>{
      const t=e.changedTouches[0];
      if(t&&begin("touch",t.identifier,t))e.preventDefault();
    },{passive:false});
    eventWindow.addEventListener("touchmove",e=>{
      reconcile(e);
      if(owner?.kind!=="touch")return;
      const t=touchIn(e.changedTouches,owner.id);
      if(t){read(t);e.preventDefault();}
    },capture);
    for(const type of ["touchend","touchcancel"])
      eventWindow.addEventListener(type,e=>{
        if(owner?.kind==="touch"&&touchIn(e.changedTouches,owner.id))end();
        else reconcile(e);
      },capture);
  }
  stick.addEventListener("pointerdown",e=>{
    if((nativeTouch&&e.pointerType==="touch")||e.button!==0)return;
    // A down for the same pointer means its prior contact already ended.
    // Recover even if we never received that up/cancel.
    if(matches(e.pointerId,"pointer"))end();
    if(!begin("pointer",e.pointerId,e))return;
    e.preventDefault();
    try{stick.setPointerCapture(e.pointerId);}catch{} // window still owns up/move/cancel
  });
  eventWindow.addEventListener("pointermove",e=>{
    if(!matches(e.pointerId,"pointer"))return;
    if(e.pointerType==="mouse"&&e.buttons===0){end();return;}
    read(e);
  },true);
  for(const type of ["pointerup","pointercancel"])
    eventWindow.addEventListener(type,e=>{if(matches(e.pointerId,"pointer"))end();},true);
  stick.addEventListener("lostpointercapture",e=>{
    // Ignore a late lost-capture from an older gesture if recaptured.
    if(matches(e.pointerId,"pointer")&&!stick.hasPointerCapture?.(e.pointerId))end();
  });
  return {get active(){return !!owner;},get x(){return x;},get y(){return y;},reset};
}
