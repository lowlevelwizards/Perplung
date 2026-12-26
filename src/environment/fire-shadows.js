import {createContactMaterial,createContactShadows} from "./contact-shadows.js";
import {clamp} from "../math.js";

// A small ground projection does not need a six-face point-light shadow
// map. Two feathered footprints approximate the actor's body and head,
// and the low ring stones cast short shadows in the same radial direction.
export function projectedFireFootprint(source,caster,width,height,range,strength,portion,out){
  const dx=caster.x-source.x,dz=caster.z-source.z,d=Math.hypot(dx,dz);
  if(d<.025||d>=range-.05||strength<=0)return false;
  const length=Math.min(range-d,.18+height*d/Math.max(.32,source.y-caster.y+.22));
  if(length<.035)return false;
  const t=portion===1?.78:portion===2?.52:.36,axial=portion===1?.30:portion===2?.52:.43;
  const offset=length*t;
  out[0]=caster.x+dx/d*offset;out[1]=caster.z+dz/d*offset;
  out[2]=width+length*.045;out[3]=Math.max(width*.67,length*axial);
  out[4]=strength*clamp(1-(d+offset)/range,0,1);out[5]=Math.atan2(dx,dz);
  return out[4]>.008;
}
const materials=new WeakMap();
function materialFor(scene){
  if(!materials.has(scene)){
    const material=createContactMaterial(scene);
    material.name="local fire shade";material.emissiveColor.set(.040,.052,.075);
    materials.set(scene,material);
  }
  return materials.get(scene);
}
export function createFireShadows(scene,composition,surfaceAt,lighting){
  // Sixteen slots, one draw per visible lit camp; no mesh per actor.
  const ring=composition.root.getChildMeshes().filter(m=>m.name.startsWith("ring stone "));
  const rows=Array.from({length:16},()=>[composition.root.position.x,composition.root.position.z,.01,.01,0,0]);
  const mesh=createContactShadows(scene,surfaceAt,rows,materialFor(scene),rows.length,1,true);
  mesh.name="fire cast shadows";mesh.alphaIndex=2;mesh.setEnabled(false);
  const next=new Float64Array(6),caster={x:0,y:0,z:0},source={x:0,y:0,z:0};
  let shown=false;
  function warm(){return mesh.material.isReady(mesh);}
  function hide(){if(shown){shown=false;mesh.setEnabled(false);}}
  function commit(i,valid){
    const row=rows[i];
    if(!valid){if(row[4]!==0){next.set(row);next[4]=0;mesh.moveContact(row,next);}return;}
    // Quantize only opacity and drop imperceptible updates, not movement.
    next[4]=Math.round(next[4]*40)/40;
    if(Math.abs(row[0]-next[0])<.018&&Math.abs(row[1]-next[1])<.018&&Math.abs(row[2]-next[2])<.012&&Math.abs(row[3]-next[3])<.012&&row[4]===next[4]&&Math.cos(row[5]-next[5])>.9995)return;
    mesh.moveContact(row,next);
  }
  function update(light,brightness,actors){
    const active=brightness>.012&&(lighting?.isOutdoor()??true);
    if(!active){hide();return;}
    const daylight=lighting?.frame?.daylight??0,alpha=.66*clamp(brightness,0,1)*(1-.78*daylight);
    source.x=light.position.x;source.y=light.position.y;source.z=light.position.z;
    let slot=0;
    for(const p of ring){
      if(p.isEnabled()){
        const q=p.position,s=composition.scale,o=composition.root.position;
        caster.x=o.x+q.x*s;caster.y=o.y;caster.z=o.z+q.z*s;
        commit(slot++,projectedFireFootprint(source,caster,.19*s,.28*s,light.range,alpha*.55,2,next));
      }
    }
    for(const actor of actors){
      if(slot+2>rows.length)break;
      const ground=surfaceAt(actor.x,actor.z),altitude=Math.max(0,actor.y-ground.y);
      if(altitude>1.4)continue;
      caster.x=actor.x;caster.y=ground.y;caster.z=actor.z;
      const opacity=alpha*(1-altitude*.40);
      const valid=projectedFireFootprint(source,caster,.22,.95+altitude,light.range,opacity,0,next);
      if(!valid)continue;
      commit(slot++,valid);
      commit(slot++,projectedFireFootprint(source,caster,.27,1.45+altitude,light.range,opacity*.82,1,next));
    }
    while(slot<rows.length)commit(slot++,false);
    mesh.flushContacts();
    if(!shown){shown=true;mesh.setEnabled(true);}
  }
  return {warm,hide,update};
}
