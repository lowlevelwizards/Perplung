import { plantContacts } from "./plant-contact.js";

export const plantBatchLimit=64;
export const grassBatchLimit=engine=>engine.getCaps().maxVertexUniformVectors>=256?128:plantBatchLimit;
const uploaded=new WeakMap(),materials=new WeakSet(),batches=new WeakMap();

// One contact solver and one shader per plant family. Draw-local buffers
// use a bounded uniform array; crowns have no contact slot.
export function createPlantMotionSystem(){
  const update=plantContacts([]),dirty=new Set(),bySupport=new Map();
  return {register(moving,mesh){update.add(moving);for(const p of moving)if(p.supportId){
      let residents=bySupport.get(p.supportId);if(!residents)bySupport.set(p.supportId,residents=new Map());residents.set(p,mesh);
    }},
    unregister(moving){update.remove(moving);for(const p of moving){const residents=bySupport.get(p.supportId);if(residents){residents.delete(p);if(!residents.size)bySupport.delete(p.supportId);}}},
    // A staged/crossfading LOD may briefly share the support ID. A
    // cancelled candidate must not erase the still-visible bush contact.
    contactFor(id){let contact;for(const [p,mesh] of bySupport.get(id)??[])if(mesh.isEnabled())contact=p;return contact;},
    react(dt,actors){
      const changed=update(dt,actors);dirty.clear();
      for(const p of changed){
        const batch=p.renderBatch,i=p.renderIndex*2;
        batch.motion[i]=p.pushX;batch.motion[i+1]=p.pushZ;dirty.add(batch);
      }
      for(const batch of dirty)batch.revision++;
    }};
}
export function plantRenderer(mesh,material,plants,attributes,code,billboard,system,limit=plantBatchLimit){
  const B=BABYLON,moving=[];
  for(const plant of plants){plant.renderIndex=plant.contactRadius>0?moving.length:-1;if(plant.renderIndex>=0)moving.push(plant);}
  const pairs=limit/2;
  if(moving.length>limit)throw RangeError("Regional plant batch exceeded contact budget");
  const batch={motion:new Float32Array(pairs*4),revision:0};
  batches.set(mesh,batch);for(const p of moving)p.renderBatch=batch;
  system.register(moving,mesh);mesh.onDisposeObservable.addOnce(()=>system.unregister(moving));
  const fields=Object.entries(attributes),names=Object.keys(attributes);
  for(const [name,values] of fields){
    const data=new Float32Array(values);
    if(name==="plantShape")for(let i=0;i<data.length;i+=4)data[i]=plants[data[i]].renderIndex;
    mesh.setVerticesData(name,data,false,4);
  }
  if(!materials.has(material)){
    materials.add(material);
    class PlantMotion extends B.MaterialPluginBase{
      constructor(){super(material,"plant motion",200,{},true,false);this.registerForExtraEvents=true;this._enable(true);}
      getClassName(){return "PlantMotion";}
      getAttributes(attributes){attributes.push(...names); }
      getUniforms(){return {externalUniforms:billboard?["plantPushes","plantEye"]:["plantPushes"]};}
      getCustomCode(stage){
        if(stage!=="vertex")return null;
        return {CUSTOM_VERTEX_DEFINITIONS:
          `uniform vec4 plantPushes[${pairs}];\n`+
          (billboard?"uniform vec2 plantEye;\n":"")+
          `vec3 plantMotionAt(float id){
            if(id<0.0)return vec3(0.0);
            int slot=int(id*.5);
            vec4 pair=plantPushes[slot];
            vec2 push=mod(id,2.0)<.5?pair.xy:pair.zw;
            return vec3(push,min(1.0,length(push)));
          }\n`+
          names.map(name=>"attribute vec4 "+name+";").join("\n"),
          CUSTOM_VERTEX_UPDATE_POSITION:code};
      }
      hardBindForSubMesh(ubo,scene,engine,subMesh){
        const effect=subMesh.effect,batch=batches.get(subMesh.getRenderingMesh());if(!effect||!batch)return;
        const last=uploaded.get(effect);
        if(last?.owner!==batch||last.revision!==batch.revision){
          effect.setFloatArray4("plantPushes",batch.motion);
          uploaded.set(effect,{owner:batch,revision:batch.revision});
        }
        if(billboard){const p=scene.activeCamera.globalPosition;effect.setFloat2("plantEye",p.x,p.z);}
      }
    }
    new PlantMotion();
  }
}
