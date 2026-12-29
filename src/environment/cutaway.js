import { createSpatialIndex,sweptBounds } from "../game/spatial.js";
// Visual-only foreground clearance. First test the player's actual silhouette
// against nearby opaque triangles, then open a generous view corridor. No
// per-object draws, moving cameras, or world/collision changes.
import { clamp, smooth } from "../math.js";

const view={center:.82,nearRadius:.48,farRadius:2.38,inner:.85,outer:1.08,depthStart:.02,depthEnd:.30};

export function cutawayFrame(eye,feet,amount=1){
  if(!feet||amount<=0)return null;
  const center={x:feet.x,y:feet.y+view.center,z:feet.z};
  const dx=center.x-eye.x,dy=center.y-eye.y,dz=center.z-eye.z;
  const length=Math.hypot(dx,dy,dz);
  if(length<.35)return null;
  return {eye,axis:{x:dx/length,y:dy/length,z:dz/length},length,amount};
}
export function cutawayCoverage(frame,x,y,z){
  if(!frame)return 0;
  const {eye,axis,length,amount}=frame,dx=x-eye.x,dy=y-eye.y,dz=z-eye.z;
  const depth=dx*axis.x+dy*axis.y+dz*axis.z;
  if(depth<0||depth>=length+view.depthEnd)return 0;
  const radial=Math.hypot(dx-depth*axis.x,dy-depth*axis.y,dz-depth*axis.z);
  const radius=view.nearRadius+(view.farRadius-view.nearRadius)*clamp(depth/length,0,1);
  return amount*(1-smooth((radial-radius*view.inner)/(radius*(view.outer-view.inner))))*
    (1-smooth((depth-length-view.depthStart)/(view.depthEnd-view.depthStart)));
}

// Immutable world-space geometry ranges come from the already batched
// scenery. Compute a small AABB per prop/clump once; only those intersected
// by a short camera ray need triangle tests. Do not raycast all vegetation.
export function occlusionRanges(positions,indices,ranges,uvs=null,alpha=null){
  return ranges.map(([first,end])=>{
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(let k=first;k<end;k++){
      const i=indices[k]*3;
      for(let a=0;a<3;a++){const v=positions[i+a];min[a]=Math.min(min[a],v);max[a]=Math.max(max[a],v);}
    }
    return {positions,indices,first,end,min,max,uvs,alpha};
  });
}
function withinBounds(group,o,d){
  let lo=0,hi=.985;
  for(let a=0;a<3;a++){
    if(Math.abs(d[a])<1e-8){if(o[a]<group.min[a]||o[a]>group.max[a])return false;continue;}
    const p=(group.min[a]-o[a])/d[a],q=(group.max[a]-o[a])/d[a];
    lo=Math.max(lo,Math.min(p,q));hi=Math.min(hi,Math.max(p,q));if(lo>hi)return false;
  }
  return true;
}
function opaqueAt(group,a,b,c,u,v){
  if(!group.alpha)return true;
  const {size,pixels,width=size,height=size}=group.alpha,uv=group.uvs,w=1-u-v;
  const ix=Math.min(width-1,Math.max(0,Math.floor((uv[a*2]*w+uv[b*2]*u+uv[c*2]*v)*width)));
  const iy=Math.min(height-1,Math.max(0,Math.floor((uv[a*2+1]*w+uv[b*2+1]*u+uv[c*2+1]*v)*height)));
  // Ignore transparent card corners and very thin antialiased fringes.
  return pixels[(iy*width+ix)*4+3]>=160;
}
function rayHits(group,o,d){
  if(!withinBounds(group,o,d))return false;
  const {positions:p,indices:firstIndices,first,end}=group,[ox,oy,oz]=o,[dx,dy,dz]=d;
  for(let k=first;k<end;k+=3){
    const a=firstIndices[k],b=firstIndices[k+1],c=firstIndices[k+2],i=a*3,j=b*3,l=c*3;
    const ux=p[j]-p[i],uy=p[j+1]-p[i+1],uz=p[j+2]-p[i+2],
      vx=p[l]-p[i],vy=p[l+1]-p[i+1],vz=p[l+2]-p[i+2],
      px=dy*vz-dz*vy,py=dz*vx-dx*vz,pz=dx*vy-dy*vx,det=ux*px+uy*py+uz*pz;
    if(Math.abs(det)<1e-8)continue;
    const tx=ox-p[i],ty=oy-p[i+1],tz=oz-p[i+2],u=(tx*px+ty*py+tz*pz)/det;
    if(u<0||u>1)continue;
    const qx=ty*uz-tz*uy,qy=tz*ux-tx*uz,qz=tx*uy-ty*ux,v=(dx*qx+dy*qy+dz*qz)/det;
    if(v<0||u+v>1)continue;
    const t=(vx*qx+vy*qy+vz*qz)/det;
    if(t>.002&&t<.985&&opaqueAt(group,a,b,c,u,v))return true;
  }
  return false;
}
export function playerObstructed(groups,eye,feet,index=null){
  if(!feet)return false;
  const o=[eye.x,eye.y,eye.z];
  // Central head and torso probes, not a large sphere around the actor.
  // Leaves/rocks beside the silhouette should never trigger a cutaway.
  const candidates=index?index.query(sweptBounds(eye,feet)):groups;
  for(const height of [1.29,.70]){
    const d=[feet.x-eye.x,feet.y+height-eye.y,feet.z-eye.z];
    for(const group of candidates)if((!group.mesh||group.mesh.isEnabled())&&rayHits(group,o,d))return true;
  }
  return false;
}

export function createCutaway(scene,camera){
  let focus=null,frame=null,dt=1/60,probeIn=0,hold=0,amount=0,blocked=false,lastProbe=null;
  const B=BABYLON,attached=new WeakSet(),registered=new WeakSet(),index=createSpatialIndex();
  scene.onBeforeCameraRenderObservable.add(active=>{
    if(active!==camera)return;
    if(!focus){frame=null;amount=hold=0;probeIn=0;blocked=false;lastProbe=null;return;}
    const eye=camera.globalPosition;
    probeIn-=dt;
    // Static geometry does not need another probe while eye and actor
    // are stationary. Motion queries are capped at about 18 Hz.
    if(probeIn<=0&&(!lastProbe||Math.hypot(eye.x-lastProbe[0],eye.y-lastProbe[1],eye.z-lastProbe[2],
      focus.x-lastProbe[3],focus.y-lastProbe[4],focus.z-lastProbe[5])>.018)){
      probeIn=.055;
      blocked=playerObstructed(null,eye,focus,index);
      lastProbe=[eye.x,eye.y,eye.z,focus.x,focus.y,focus.z];
    }
    hold=blocked?.14:Math.max(0,hold-dt);
    // Prompt entry, a little hysteresis, and a quiet restoration.
    amount=clamp(amount+dt*(hold>0?8:-4.8),0,1);
    frame=cutawayFrame(eye,focus,amount);
  });
  return {
    focus(point,elapsed=1/60){focus=point;dt=elapsed;if(!point){frame=null;amount=hold=0;probeIn=0;blocked=false;lastProbe=null;}},
    invalidate(){lastProbe=null;},
    visible(x,y,z){return cutawayCoverage(frame,x,y,z)<.5;},
    attach(mesh,detect=true){
      const material=mesh?.material;if(!material)return;
      if(detect&&!registered.has(mesh)&&mesh.metadata?.cutawayRanges){
        registered.add(mesh);lastProbe=null;
        const groups=occlusionRanges(mesh.getVerticesData(B.VertexBuffer.PositionKind),mesh.getIndices(),
          mesh.metadata.cutawayRanges,mesh.getVerticesData(B.VertexBuffer.UVKind),mesh.metadata.cutawayAlpha);
        for(const group of groups){group.mesh=mesh;index.set(group,group,{minX:group.min[0],maxX:group.max[0],minZ:group.min[2],maxZ:group.max[2]});}
        mesh.onDisposeObservable.addOnce(()=>{for(const group of groups)index.remove(group);lastProbe=null;});
      }
      if(attached.has(material))return;attached.add(material);
      class ForegroundCutaway extends B.MaterialPluginBase{
        constructor(){super(material,"foreground cutaway",230,{},true,true);}
        getClassName(){return "ForegroundCutaway";}
        getUniforms(){return {externalUniforms:["cutawayEye","cutawayAxis"]};}
        getCustomCode(stage){
          if(stage!=="fragment")return null;
          return {
            CUSTOM_FRAGMENT_DEFINITIONS:`
              uniform vec4 cutawayEye; // camera xyz, fade amount
              uniform vec4 cutawayAxis; // corridor direction xyz, target distance
            `,
            CUSTOM_FRAGMENT_MAIN_BEGIN:`
              if(cutawayEye.w>0.001){
                vec3 cutawayOffset=vPositionW-cutawayEye.xyz;
                float cutawayDepth=dot(cutawayOffset,cutawayAxis.xyz);
                if(cutawayDepth>=0.0 && cutawayDepth<cutawayAxis.w+${view.depthEnd.toFixed(2)}){
                  float cutawayRadius=${view.nearRadius.toFixed(2)}+${(view.farRadius-view.nearRadius).toFixed(2)}*clamp(cutawayDepth/cutawayAxis.w,0.,1.);
                  float cutawayDistance=length(cutawayOffset-cutawayAxis.xyz*cutawayDepth);
                  float cutawayAmount=cutawayEye.w*(1.-smoothstep(cutawayRadius*${view.inner},cutawayRadius*${view.outer},cutawayDistance))*
                    (1.-smoothstep(cutawayAxis.w+${view.depthStart},cutawayAxis.w+${view.depthEnd},cutawayDepth));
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
          if(frame){const {eye,axis,length,amount}=frame;effect.setFloat4("cutawayEye",eye.x,eye.y,eye.z,amount);effect.setFloat4("cutawayAxis",axis.x,axis.y,axis.z,length);}
          else effect.setFloat4("cutawayEye",0,0,0,0);
        }
      }
      new ForegroundCutaway();
    }
  };
}
