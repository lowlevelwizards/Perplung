// One shared target selector for all fixed camp compositions. The selected
// ID stays pinned through approach, hold and transfer; no nearest-pit race.
export function bindFirepit(viewport,camps,character){
  const B=BABYLON,home=camps[0],byId=new Map(camps.map(c=>[c.id,c]));
  let current=home,outdoors=false,study=false,hover=false,onInteract=null,actionSource=()=>null,selected=false;
  let outlined=null,ghosted=null;const discovered=new Set(),ghostTime=new Map(),outlines=new Map(),boundsCache=new Map();
  const distance=camp=>Math.hypot(character.root.position.x-camp.root.position.x,character.root.position.z-camp.root.position.z);
  const nearest=()=>camps.reduce((a,b)=>distance(a)<=distance(b)?a:b);
  const get=id=>byId.get(id)??home;
  function bounds(camp){
    const root=camp.root.position,{project,revision}=viewport.projection(),old=boundsCache.get(camp.id);
    if(old?.revision===revision)return old.bounds;
    const c=project(new B.Vector3(root.x,root.y+.12,root.z));let result=null;
    if(c.z>=0&&c.z<=1){
      let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4,p=project(new B.Vector3(root.x+Math.cos(a)*camp.radius,root.y+.12,root.z+Math.sin(a)*camp.radius));
        left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);
      }
      result={left:left-10,right:right+10,top:top-15,bottom:bottom+10,c};
    }
    boundsCache.set(camp.id,{revision,bounds:result});return result;
  }
  const near=()=>study||outdoors&&distance(current)<=2.15;
  function potHit(x,y,camp=current){
    if(!camp.potVisible||!camp.root.isEnabled())return false;
    const canvas=viewport.engine.getRenderingCanvas(),rect=canvas.getBoundingClientRect();
    return !!viewport.scene.pick(x-rect.left,y-rect.top,m=>m===camp.cooking.mesh||m===camp.cooking.interior)?.hit;
  }
  function hit(x,y){
    if(!outdoors&&!study)return false;
    const hits=[];
    for(const camp of study?[home]:selected?[current]:camps){
      if(!camp.root.isEnabled())continue;
      const r=bounds(camp);
      if(r&&(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom+2||potHit(x,y,camp)))hits.push({camp,d:Math.hypot(x-r.c.x,y-r.c.y)});
    }
    hits.sort((a,b)=>a.d-b.d);
    if(!hits.length)return false;
    current=hits[0].camp;return true;
  }
  function atPoint(point){
    if(!point||!outdoors)return false;
    const c=camps.find(c=>Math.hypot(point.x-c.root.position.x,point.z-c.root.position.z)<c.radius);
    if(c&&!selected){current=c;return true;}return c===current;
  }
  function setActive(reference,camp){
    outdoors=reference;study=camp;hover=false;selected=false;current=study?home:nearest();
    if(!reference&&!camp)clear();
  }
  viewport.onTap((x,y)=>{
    if(!hit(x,y))return false;
    if(!study){
      if(!current.complete)ghostTime.set(current.id,2.5);
      return !!onInteract?.(x,y)||!current.complete;
    }
    if(!near())return false;current.lightPreview();return true;
  });
  function hideOutline(camp){
    for(const row of outlines.get(camp?.id)??[])row.proxy.hide();
  }
  function clear(){hideOutline(outlined);outlined=null;ghosted?.setGhost(false);ghosted=null;}
  function update(dt=0){
    if(!outdoors&&!study){clear();return;}
    if(study)current=home;
    else if(!selected&&!hover&&!(ghostTime.get(current.id)>0&&distance(current)<5))current=nearest();
    if(outdoors&&near()&&!current.complete&&!discovered.has(current.id)){
      discovered.add(current.id);ghostTime.set(current.id,2.5);
    }
    for(const [id,time] of ghostTime)if(time>0)ghostTime.set(id,Math.max(0,time-dt));
    const inRange=near()||selected||hover,action=inRange?(study?{ready:false}:actionSource(hover,current)):null;
    const showGhost=!current.complete&&((distance(current)<5&&ghostTime.get(current.id)>0)||inRange&&(action?.mode==="restore"||hover?.kind==="stone"));
    if(ghosted&&(!showGhost||ghosted!==current)){ghosted.setGhost(false);ghosted=null;}
    if(showGhost&&ghosted!==current){current.setGhost(true);ghosted=current;}
    if(outlined&&(!action||outlined!==current)){hideOutline(outlined);outlined=null;}
    if(!action)return;
    let rows=outlines.get(current.id);
    if(!rows){rows=current.outlineParts.map(mesh=>({mesh,proxy:viewport.outlines.proxy(mesh,"firepit outline")}));outlines.set(current.id,rows);}
    for(const {mesh,proxy} of rows)if(mesh.isEnabled())proxy.show(mesh.computeWorldMatrix(),action.mode==="light");else proxy.hide();
    outlined=current;
  }
  return {get campfire(){return current;},get,hit,atPoint,potHit,near,setActive,update,onInteract:fn=>{onInteract=fn;},
    setActionSource:fn=>{actionSource=fn;},setSelected:(on,id=null)=>{if(on&&id&&byId.has(id))current=byId.get(id);selected=on;},setHover:item=>{hover=item||false;}};
}
