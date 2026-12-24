// One screen-space hit target for tapping the pit and dragging fuel into it.
export function bindFirepit(viewport,campfire,character){
  const B=BABYLON,{engine,camera}=viewport,canvas=engine.getRenderingCanvas();
  const label=document.getElementById("firepit-status");
  let outdoors=false,study=false,hover=false,touch=null,lastText="";
  function project(p){
    const w=engine.getRenderWidth(),h=engine.getRenderHeight(),rect=canvas.getBoundingClientRect();
    const projected=B.Vector3.Project(p,B.Matrix.Identity(),camera.getViewMatrix().multiply(camera.getProjectionMatrix()),
      camera.viewport.toGlobal(w,h));
    return {x:rect.left+projected.x/w*rect.width,y:rect.top+projected.y/h*rect.height,z:projected.z};
  }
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
  canvas.addEventListener("pointerdown",e=>{
    if(touch){touch=null;return;}
    if(hit(e.clientX,e.clientY))touch={id:e.pointerId,x:e.clientX,y:e.clientY};
  });
  canvas.addEventListener("pointerup",e=>{
    if(touch?.id===e.pointerId&&Math.hypot(e.clientX-touch.x,e.clientY-touch.y)<9&&near()&&hit(e.clientX,e.clientY))campfire.light();
    touch=null;
  });
  canvas.addEventListener("pointercancel",()=>{touch=null;});
  function update(){
    const visible=near()&&(!campfire.lit||hover);
    if(!visible){label.hidden=true;return;}
    const r=bounds();if(!r){label.hidden=true;return;}
    const n=campfire.fuelCount;
    const text=hover?(n>=5?"Firepit full":"Release to add stick"):
      campfire.lit?`${n}/5 sticks`:n>=3?`${n}/5 · Tap to light`:`${n}/3 sticks`;
    if(lastText!==text){lastText=text;label.textContent=text;}
    label.style.left=r.c.x+"px";label.style.top=(r.top-6)+"px";
    label.hidden=false;label.classList.toggle("targeted",hover);
  }
  return {campfire,hit,near,setActive,update,setHover:on=>{hover=!!on;}};
}
