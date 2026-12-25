import { joints } from "../character/rig.js";

// This is an editor, not a second animation rig. It edits the same bones
// that drive the body, clothing and sockets; all overlays are diagnostic.
export function bindPoseWorkbench(viewport, character) {
  const B=BABYLON,{scene,engine}=viewport,{rig,root}=character;
  const byId=id=>document.getElementById(id);
  const pose=byId("character-pose"), panel=byId("pose-tools");
  const jointControls=byId("joint-controls"), ikControls=byId("ik-controls");
  const sideSelect=byId("pose-side"), limbSelect=byId("ik-limb"), status=byId("ik-status");
  const skeletonToggle=byId("skeleton-toggle"), reset=byId("pose-reset");
  const jointInputs=[...jointControls.querySelectorAll("input")];
  const targetInputs=[...ikControls.querySelectorAll("input")];
  let angles={},targets={},offsets={},skeletonOn=false,shown=false;
  const traversalControls=byId("traversal-controls");
  let skeletonLines,targetLines;
  const position=name=>rig.bones[name].getAbsolutePosition();
  const cyan=new B.Color4(.55,.96,1,1), amber=new B.Color4(1,.68,.25,1), pale=new B.Color4(.95,.95,.95,1);

  function cross(lines,colors,point,size,color) {
    for(const axis of [B.Axis.X,B.Axis.Y,B.Axis.Z]){
      const extent=axis.scale(size);
      lines.push([point.subtract(extent),point.add(extent)]);
      colors.push([color,color]);
    }
  }
  function updateLines(name,old,lines,colors){
    if(old) B.MeshBuilder.CreateLineSystem(name,{lines,colors,instance:old},scene);
    else {
      old=B.MeshBuilder.CreateLineSystem(name,{lines,colors,updatable:true},scene);
      old.parent=root;old.renderingGroupId=1;old.isPickable=false;old.alwaysSelectAsActiveMesh=true;
    }
    old.setEnabled(true);
    return old;
  }
  function refreshOverlay(){
    if(!shown){skeletonLines?.setEnabled(false);targetLines?.setEnabled(false);return;}
    rig.skeleton.computeAbsoluteMatrices();
    if(skeletonOn){
      const lines=[],colors=[];
      for(const [name,[parent]] of Object.entries(joints)){
        const p=position(name);
        if(parent){lines.push([position(parent),p]);colors.push([cyan,cyan]);}
        cross(lines,colors,p,.014,pale);
      }
      skeletonLines=updateLines("pose skeleton",skeletonLines,lines,colors);
    }else skeletonLines?.setEnabled(false);
    if(pose.value==="ik"){
      const name=limbSelect.value,chain=rig.ik.chains[name],requested=targets[name].add(offsets[name]);
      const actual=position(chain.end),error=B.Vector3.Distance(requested,actual),lines=[],colors=[];
      cross(lines,colors,requested,.035,amber);
      cross(lines,colors,actual,.020,cyan);
      lines.push([actual,requested]);colors.push([cyan,amber]);
      targetLines=updateLines("pose IK target",targetLines,lines,colors);
      status.textContent=error>.002?`Outside range · ${Math.round(error*100)} cm short`:"Target reached";
    }else targetLines?.setEnabled(false);
  }
  function showSliders(){
    const side=sideSelect.value,limb=limbSelect.value;
    if(angles[side]) for(const input of jointInputs){
      input.value=angles[side][input.dataset.joint];
      byId(input.id+"-value").textContent=input.value+"°";
    }
    if(offsets[limb]){
      const v=offsets[limb];
      for(const input of targetInputs){
        const value=input.dataset.axis==="z"?-v.z:v[input.dataset.axis];
        input.value=Math.round(value*100);
        byId(input.id+"-value").textContent=input.value+" cm";
      }
    }
  }
  function resetPose(){
    if(pose.value==="walk"||pose.value==="traversal")return; // Locomotion owns its own reset.
    character.setPose(pose.value==="bind"?"bind":"relaxed");
    angles={L:{...rig.jointDefaults},R:{...rig.jointDefaults}};
    targets={};offsets={};
    for(const [name,chain] of Object.entries(rig.ik.chains)){
      targets[name]=rig.ik.position(chain.end);
      offsets[name]=B.Vector3.Zero();
    }
    showSliders();
    refreshOverlay();
  }
  function selectPose(){
    jointControls.hidden=pose.value!=="joints";
    ikControls.hidden=pose.value!=="ik";
    traversalControls.hidden=pose.value!=="traversal";
    if(pose.value==="walk")refreshOverlay();else resetPose();
    engine.resize();
  }
  pose.addEventListener("change",selectPose);
  reset.addEventListener("click",resetPose);
  skeletonToggle.addEventListener("click",()=>{
    skeletonOn=!skeletonOn;
    skeletonToggle.textContent=skeletonOn?"Skeleton: On":"Skeleton: Off";
    skeletonToggle.setAttribute("aria-pressed",String(skeletonOn));
    refreshOverlay();
  });
  sideSelect.addEventListener("change",showSliders);
  limbSelect.addEventListener("change",()=>{showSliders();refreshOverlay();});
  for(const input of jointInputs) input.addEventListener("input",()=>{
    const side=sideSelect.value;
    angles[side][input.dataset.joint]=Number(input.value);
    rig.setJointAngles(side,angles[side]);
    byId(input.id+"-value").textContent=input.value+"°";
    refreshOverlay();
  });
  for(const input of targetInputs) input.addEventListener("input",()=>{
    const name=limbSelect.value,axis=input.dataset.axis,offset=Number(input.value)/100;
    offsets[name][axis]=axis==="z"?-offset:offset;
    rig.ik.solve(name,targets[name].add(offsets[name]));
    byId(input.id+"-value").textContent=input.value+" cm";
    refreshOverlay();
  });
  function setVisible(visible){
    shown=visible;panel.hidden=!visible;
    if(visible&&Object.keys(targets).length===0) selectPose();
    else refreshOverlay();
  }
  return {setVisible,updateWalkOverlay:()=>{if(skeletonOn)refreshOverlay();}};
}
