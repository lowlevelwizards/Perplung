// A camera-local view corridor. Only foreground scenery inside the corridor
// dissolves; terrain, player/items, collision and the world remain unchanged.
import { clamp, smooth } from "../math.js";

export function cutawayFrame(eye,feet){
  if(!feet)return null;
  const center={x:feet.x,y:feet.y+.62,z:feet.z};
  const dx=center.x-eye.x,dy=center.y-eye.y,dz=center.z-eye.z;
  const length=Math.hypot(dx,dy,dz);
  if(length<.35)return null;
  return {eye,axis:{x:dx/length,y:dy/length,z:dz/length},length};
}

// Match the GPU corridor for picking: fully visible solid surfaces still
// occlude, but a visually opened foreground window permits interaction.
export function cutawayCoverage(frame,x,y,z){
  if(!frame)return 0;
  const {eye,axis,length}=frame,dx=x-eye.x,dy=y-eye.y,dz=z-eye.z;
  const depth=dx*axis.x+dy*axis.y+dz*axis.z;
  if(depth<0||depth>=length+.12)return 0;
  const radial=Math.hypot(dx-depth*axis.x,dy-depth*axis.y,dz-depth*axis.z);
  const radius=.18+1.04*clamp(depth/length,0,1);
  return (1-smooth(clamp((radial-radius*.78)/(radius*.34),0,1)))*
    (1-smooth(clamp((depth-length+.32)/.44,0,1)));
}

export function createCutaway(scene,camera){
  let focus=null,frame=null;
  const B=BABYLON,attached=new WeakSet();
  // The camera has applied its orbit/zoom input when this observer runs.
  scene.onBeforeCameraRenderObservable.add(active=>{
    if(active!==camera)return;
    frame=cutawayFrame(camera.globalPosition,focus);
  });
  return {
    focus(point){focus=point; if(!point)frame=null;},
    visible(x,y,z){return cutawayCoverage(frame,x,y,z)<.5;},
    attach(material){
      if(!material||attached.has(material))return;
      attached.add(material);
      class ForegroundCutaway extends B.MaterialPluginBase{
        constructor(){super(material,"foreground cutaway",230,{},true,true);}
        getClassName(){return "ForegroundCutaway";}
        getUniforms(){return {externalUniforms:["cutawayEye","cutawayAxis"]};}
        getCustomCode(stage){
          if(stage!=="fragment")return null;
          return {
            CUSTOM_FRAGMENT_DEFINITIONS:`
              uniform vec4 cutawayEye; // camera xyz, enabled
              uniform vec4 cutawayAxis; // corridor direction xyz, target distance
            `,
            CUSTOM_FRAGMENT_MAIN_BEGIN:`
              if(cutawayEye.w>0.5){
                vec3 cutawayOffset=vPositionW-cutawayEye.xyz;
                float cutawayDepth=dot(cutawayOffset,cutawayAxis.xyz);
                if(cutawayDepth>=0.0 && cutawayDepth<cutawayAxis.w+.12){
                  float cutawayRadius=.18+1.04*clamp(cutawayDepth/cutawayAxis.w,0.,1.);
                  float cutawayDistance=length(cutawayOffset-cutawayAxis.xyz*cutawayDepth);
                  float cutawayAmount=(1.-smoothstep(cutawayRadius*.78,cutawayRadius*1.12,cutawayDistance))*
                    (1.-smoothstep(cutawayAxis.w-.32,cutawayAxis.w+.12,cutawayDepth));
                  // Opaque center, fine stable ordered coverage only at the edge.
                  // No blended sorting or additional draw calls for whole batches.
                  vec2 cutawayPixel=mod(floor(gl_FragCoord.xy),4.);
                  vec2 cutawayLow=mod(cutawayPixel,2.);
                  vec2 cutawayHigh=floor(cutawayPixel*.5);
                  float cutawayBayer=(4.*(mod(cutawayLow.x+cutawayLow.y,2.)*2.+cutawayLow.y)+
                    mod(cutawayHigh.x+cutawayHigh.y,2.)*2.+cutawayHigh.y+.5)/16.;
                  if(cutawayAmount>cutawayBayer)discard;
                }
              }
            `};
        }
        bindForSubMesh(_ubo,_scene,_engine,subMesh){
          const effect=subMesh.effect;if(!effect)return;
          if(frame){const {eye,axis,length}=frame;effect.setFloat4("cutawayEye",eye.x,eye.y,eye.z,1);effect.setFloat4("cutawayAxis",axis.x,axis.y,axis.z,length);}
          else effect.setFloat4("cutawayEye",0,0,0,0);
        }
      }
      new ForegroundCutaway();
    }
  };
}
