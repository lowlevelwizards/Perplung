import { tickRate } from "../game/day-clock.js";
import { clamp } from "../math.js";

// Cosmetic, world-space breeze. One clock and direction serve every
// vegetation batch, campfire smoke and the small visible gust trails.
// Nothing here mutates authoritative layout, items or colliders.
export const windSettings={spatial:.64,speed:1.06,sideSpatial:.43,sideSpeed:1.32};
export function windFrame(seed,time){
  const phase=((seed^0x7f31b)>>>0)%360*Math.PI/180;
  const heading=phase+.22*Math.sin(time*.105)+.10*Math.sin(time*.23+phase);
  // Calm intervals, then smooth gust envelopes rather than random per-frame jitter.
  const swell=(.5+.5*Math.sin(time*.39+.65*Math.sin(time*.13)));
  return {x:Math.cos(heading),z:Math.sin(heading),time,strength:.20+.80*swell**3};
}
export function sampleWind(frame,x,z,out={}){
  const {time,strength}=frame,along=x*frame.x+z*frame.z,across=-x*frame.z+z*frame.x;
  const phase=along*windSettings.spatial-time*windSettings.speed;
  const wave=.5+.5*Math.sin(phase);
  const pressure=.22+.58*strength*(.35+.65*wave)+.11*Math.sin(phase*1.73+.3);
  const cross=.105*Math.sin(across*windSettings.sideSpatial+time*windSettings.sideSpeed);
  out.x=frame.x*pressure-frame.z*cross;out.z=frame.z*pressure+frame.x*cross;
  out.pressure=pressure;return out;
}
export function createWind(seed=0){
  let time=0,started=false;
  const frame=windFrame(seed,0);
  return {frame,sample:(x,z,out)=>sampleWind(frame,x,z,out),
    update(dt,tick){
      const target=Number.isFinite(tick)?tick/tickRate:null;
      if(!started){time=target??0;started=true;}
      // Follow the shared session clock, but ease out snapshot jitter.
      // A late join starts at the current phase, not a new global gust.
      time+=dt;
      if(target!==null)time+=clamp(target-time,-dt*.12,dt*.12);
      Object.assign(frame,windFrame(seed,time));
    }
  };
}

// Only the crown and flexible upper stem bend, never the roots or the
// portion of a mature trunk that owns collision. Both wood and leaf cards
// sample this same curve so branches and foliage move together.
export function treeWindWeight(tree,y){
  const {height,diameter,base}=tree,small=1-clamp((height-1.25)/4.3,0,1),lock=Math.min(1.50,height*(.31-.075*small));
  const t=clamp((y-base-lock)/Math.max(.15,height-lock),0,1.15);
  const flex=clamp(.055*.13/Math.max(.045,diameter/height)*(1.22+.52*small),.029,.125);
  return height*flex*t*t;
}

// The leaf card and its attached fruit sample the same primary movement.
export function bushWindWeights(width,height,localHeight,edge){
  const bend=clamp(localHeight/height,0,1)**2;
  return {bend,main:width*.14*bend,flutter:width*.023*bend*edge};
}
// A visibly hanging fruit has delayed, smaller pendulum motion about its
// attachment. The anchor itself follows the shared foliage wind field.
export function fruitWind(frame,anchor,bush,weights,contact,out={},flow={}){
  sampleWind(frame,bush.x,bush.z,flow);
  const flutter=Math.sin(frame.time*2.15+anchor.x*2.8+anchor.z*1.7),
    sideX=-frame.z,sideZ=frame.x,
    phase=frame.time*2.9+anchor.x*2.1+anchor.z*1.37;
  const px=contact?.pushX??0,pz=contact?.pushZ??0;
  out.x=flow.x*weights.main+(frame.x*.57+sideX*.43)*flutter*weights.flutter+px*bush.width*.22*weights.bend;
  out.z=flow.z*weights.main+(frame.z*.57+sideZ*.43)*flutter*weights.flutter+pz*bush.depth*.22*weights.bend;
  out.y=-(flow.x*flow.x+flow.z*flow.z)*weights.main*.16+flutter*weights.flutter*.38-
    Math.min(1,Math.hypot(px,pz))*bush.height*.14*weights.bend;
  const along=.11*flow.pressure+.10*Math.sin(phase-.8),cross=.065*Math.sin(phase*1.27+.7);
  out.pitch=-(frame.z*along+sideZ*cross);out.roll=frame.x*along+sideX*cross;
  return out;
}

// One material plugin for every outdoor plant type. The static vertex
// attribute is [world anchor x,z, shared bend amplitude, local flutter].
// All animated displacement happens on GPU; no per-plant CPU transforms.
export const ambientWindDefinitions=`
        uniform vec4 ambientWindFrame;
        attribute vec4 ambientWindData;
        vec2 ambientVectorAt(vec2 root){
          vec2 direction=ambientWindFrame.xy;
          vec2 side=vec2(-direction.y,direction.x);
          float time=ambientWindFrame.z;
          float phase=dot(root,direction)*${windSettings.spatial.toFixed(2)}-time*${windSettings.speed.toFixed(2)};
          float wave=.5+.5*sin(phase);
          float pressure=.22+.58*ambientWindFrame.w*(.35+.65*wave)+.11*sin(phase*1.73+.3);
          float cross=.105*sin(dot(root,side)*${windSettings.sideSpatial.toFixed(2)}+time*${windSettings.sideSpeed.toFixed(2)});
          return direction*pressure+side*cross;
        }`;
export const ambientWindPosition=`
          if(ambientWindData.z>0.0 || ambientWindData.w>0.0){
            vec2 flow=ambientVectorAt(ambientWindData.xy);
            float flutter=sin(ambientWindFrame.z*2.15+dot(positionUpdated.xz,vec2(2.8,1.7)));
            vec2 side=vec2(-ambientWindFrame.y,ambientWindFrame.x);
            positionUpdated.xz+=flow*ambientWindData.z+
              (ambientWindFrame.xy*.57+side*.43)*flutter*ambientWindData.w;
            positionUpdated.y-=dot(flow,flow)*ambientWindData.z*.16;
            positionUpdated.y+=flutter*ambientWindData.w*.38;
          }
        `;

const windMaterials=new WeakSet();
export function attachWind(mesh,material,wind,values){
  if(!wind||!values.length)return;
  const B=BABYLON,data=new Float32Array(values);
  mesh.setVerticesData("ambientWindData",data,false,4);
  let margin=0;
  for(let i=0;i<data.length;i+=4)margin=Math.max(margin,data[i+2]+data[i+3]);
  // Conservative bounds include the extra wind displacement at full gust.
  const box=mesh.getBoundingInfo().boundingBox,pad=new B.Vector3(margin,margin*.45,margin);
  mesh.setBoundingInfo(new B.BoundingInfo(box.minimum.subtract(pad),box.maximum.add(pad)));
  if(windMaterials.has(material))return;windMaterials.add(material);
  class AmbientWind extends B.MaterialPluginBase{
    constructor(){super(material,"ambient wind",225,{},true,true);}
    getClassName(){return "AmbientWind";}
    getAttributes(names){names.push("ambientWindData");}
    getUniforms(){return {externalUniforms:["ambientWindFrame"]};}
    getCustomCode(stage){
      if(stage!=="vertex")return null;
      return {CUSTOM_VERTEX_DEFINITIONS:ambientWindDefinitions,CUSTOM_VERTEX_UPDATE_POSITION:ambientWindPosition};
    }
    bindForSubMesh(ubo,scene,engine,subMesh){
      const f=wind.frame;subMesh.effect?.setFloat4("ambientWindFrame",f.x,f.z,f.time,f.strength);
    }
  }
  new AmbientWind();
}
