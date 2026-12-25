import { placedWood,woodFamilies,woodForms } from "./wood-geometry.js";
import { setGloss } from "../materials.js";
import { mossProjection, plantSurfaceTufts, applySurfaceMoss } from "./surface-moss.js";
import { cells } from "../game/layout.js";

// One neutral atlas: long, gently wandering bark grooves and readable
// growth rings. Family colors and grounded hue gradients are vertex tints.
function woodAtlas(scene){
  const w=512,h=256,data=new Uint8Array(w*h*4);
  const bands=[[.07,.021],[.20,.035],[.37,.020],[.54,.031],[.71,.022],[.88,.033]];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=Math.max(0,Math.min(1,((x%256)*.5-2)/123)),v=Math.max(0,Math.min(1,(y*.5-2)/123));
    let tone=1;
    let red=1,green=1,blue=1;
    if(x<256){
      tone=.97+.035*Math.sin(u*24+Math.sin(v*4)*.5);
      for(const [center,width] of bands){
        const d=Math.abs(u-center-.019*Math.sin(v*5+center*9)-.009*Math.sin(v*11+center*12));
        if(d<width)tone*=.81;else if(d<width+.014)tone*=.91;
      }
    }else{
      const px=(u-.5)*2,py=(v-.5)*2,a=Math.atan2(py,px);
      const radius=Math.hypot(px+.045,py-.018)+.022*Math.sin(a*3)+.013*Math.cos(a*5);
      if([.31,.66].some(r=>Math.abs(radius-r)<.034)){red=.87;green=.61;blue=.48;}
      // A single short, tapered radial check, not excessive distressed noise.
      const angle=Math.atan2(py,px);
      if(radius>.42&&Math.abs(Math.sin(angle-.77))<.025*(radius-.35)&&Math.cos(angle-.77)>0){red=.72;green=.48;blue=.38;}
    }
    const i=(y*w+x)*4;
    data[i]=Math.round(255*Math.min(1,red*tone));data[i+1]=Math.round(255*Math.min(1,green*tone));
    data[i+2]=Math.round(255*Math.min(1,blue*tone));data[i+3]=255;
  }
  const tex=BABYLON.RawTexture.CreateRGBATexture(data,w,h,scene,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU=tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;return tex;
}

export function createWoodBatch(scene,specs,surfaceAt,contacts,tufts,mushrooms){
  if(!specs.length)return null;
  const B=BABYLON,positions=[],indices=[],normals=[],uvs=[],colors=[],mossAttributes=[];
  for(const spec of specs){
    const surface=surfaceAt(spec.x,spec.z).y,geo=placedWood(spec,surface),family=woodFamilies[spec.family];
    const local=geo.points.flatMap(p=>[p.x,p.y,p.z]),n=[];B.VertexData.ComputeNormals(local,geo.indices,n);
    // Smooth UV seams without softening the hard cuts between bark and end grain.
    for(const [a,b] of geo.seams){
      const i=a*3,j=b*3,x=n[i]+n[j],y=n[i+1]+n[j+1],z=n[i+2]+n[j+2],l=Math.hypot(x,y,z)||1;
      for(const k of [i,j]){n[k]=x/l;n[k+1]=y/l;n[k+2]=z/l;}
    }
    const kind=woodForms[spec.form].kind,stump=kind==="stump",tree=kind==="tree";
    const projection=tree?null:mossProjection(spec,geo,surface,stump?spec.height:spec.diameter);
    if(projection)plantSurfaceTufts(spec,geo,projection,mushrooms,cells,tufts,surface);
    const offset=positions.length/3,tints=Object.fromEntries(Object.entries({
      bark:family.bark,cut:family.cut,rim:family.cut,inner:family.inner
    }).map(([key,hex])=>[key,B.Color3.FromHexString(hex)]));
    for(let i=0;i<geo.points.length;i++){
      const p=geo.points[i],kind=geo.surfaces[i],c=tints[kind],t=Math.max(0,Math.min(1,(p.y-surface)/Math.max(.01,geo.height)));
      mossAttributes.push(...(projection?projection.attribute(p,kind==="inner"):[0,0,0,0]));
      const shade=kind==="cut"?1.06:kind==="rim"?.98:kind==="inner"?.79+.14*t:.83+.29*t;
      colors.push(Math.min(1,c.r*shade*(.92+.11*t)),Math.min(1,c.g*shade*(.96+.05*t)),Math.min(1,c.b*shade*(1.12-.12*t)),1);
    }
    positions.push(...local);normals.push(...n);uvs.push(...geo.uvs);indices.push(...geo.indices.map(i=>i+offset));
    contacts.push([spec.x,spec.z,spec.diameter*(tree||stump?.86:.68),tree||stump?spec.diameter*.86:spec.length*.61,.48,spec.yaw]);
    if(tree){
      // Soft canopy shade and root contact share the existing terrain batch.
      contacts.push([spec.x-spec.height*.14,spec.z-spec.height*.14,spec.height*.43,spec.height*.37,.33,spec.yaw]);
    }
  }
  const mesh=new B.Mesh("woodland trunks and deadwood",scene),data=new B.VertexData();
  Object.assign(data,{positions,indices,normals,uvs,colors});data.applyToMesh(mesh);
  const material=setGloss(new B.StandardMaterial("shared woodland bark",scene));
  material.diffuseTexture=woodAtlas(scene);material.diffuseColor=B.Color3.White();
  applySurfaceMoss(mesh,material,mossAttributes);
  mesh.material=material;mesh.isPickable=false;mesh.metadata={staticEnvironment:true,solidOccluder:true};mesh.freezeWorldMatrix();
  return mesh;
}
