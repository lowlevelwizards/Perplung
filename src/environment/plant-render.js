import { plantContacts } from "./plant-contact.js";

const uploaded=new WeakMap();

// Keep geometry immutable: one small vector per plant, shared by all its
// vertices. StandardMaterial still owns lighting, alpha cutout and batching.
// The GPU rotates grass toward the camera and bends both plant families.
export function plantRenderer(mesh,material,plants,attributes,code,billboard=false){
  const B=BABYLON,moving=[];
  // Crown shoots never receive character contacts. Give only reactive
  // plants uniform slots; both foliage types still use the same batch.
  for(const plant of plants){plant.renderIndex=plant.contactRadius>0?moving.length:-1;if(plant.renderIndex>=0)moving.push(plant);}
  const count=Math.max(1,Math.ceil(moving.length/2)),motion=new Float32Array(count*4),update=plantContacts(moving);
  const fields=Object.entries(attributes);
  for(const [name,values] of fields){
    const data=new Float32Array(values);
    if(name==="plantShape")for(let i=0;i<data.length;i+=4)data[i]=plants[data[i]].renderIndex;
    mesh.setVerticesData(name,data,false,4);
  }
  let revision=0;
  class PlantMotion extends B.MaterialPluginBase{
    constructor(){super(material,"plant motion",200,{},true,true);}
    getClassName(){return "PlantMotion";}
    getAttributes(names){for(const [name] of fields)names.push(name);}
    getUniforms(){return {externalUniforms:billboard?["plantPushes","plantEye"]:["plantPushes"]};}
    getCustomCode(stage){
      if(stage!=="vertex")return null;
      return {CUSTOM_VERTEX_DEFINITIONS:
        `uniform vec4 plantPushes[${count}];\n`+
        (billboard?"uniform vec2 plantEye;\n":"")+
        `vec3 plantMotionAt(float id){
          if(id<0.0)return vec3(0.0);
          int slot=int(id*.5);
          vec4 pair=plantPushes[slot];
          vec2 push=mod(id,2.0)<.5?pair.xy:pair.zw;
          return vec3(push,min(1.0,length(push)));
        }\n`+
        fields.map(([name])=>"attribute vec4 "+name+";").join("\n"),
        CUSTOM_VERTEX_UPDATE_POSITION:code};
    }
    bindForSubMesh(ubo,scene,engine,subMesh){
      const effect=subMesh.effect;
      if(!effect)return;
      const last=uploaded.get(effect);
      if(last?.owner!==motion||last.revision!==revision){
        effect.setFloatArray4("plantPushes",motion);
        uploaded.set(effect,{owner:motion,revision});
      }
      if(billboard){const p=scene.activeCamera.globalPosition;effect.setFloat2("plantEye",p.x,p.z);}
    }
  }
  new PlantMotion();
  return (dt,actors)=>{
    const changed=update(dt,actors);
    if(!changed.size)return;
    for(const p of changed){
      const i=p.renderIndex*2;
      motion[i]=p.pushX;motion[i+1]=p.pushZ;
    }
    revision++;
  };
}
