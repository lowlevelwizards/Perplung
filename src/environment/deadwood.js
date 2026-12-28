import {generatedRGBA} from "./procedural-textures.js";
import { placedWood,woodGeometry,woodFamily,woodForms,treeAge,woodAtlasPanels,treePlacementFacts } from "./wood-geometry.js";
import { attachWind,treeWindWeight } from "./wind.js";
import { setGloss } from "../materials.js";
import { mossProjection, plantSurfaceTufts, applySurfaceMoss } from "./surface-moss.js";
import { randomStream } from "./generation.js";
import { cells } from "../game/layout.js";

// One compact atlas of living bark, original deadwood grain and exposed
// end grain. Each is neutral pigment; family color comes from vertex tint.
function woodAtlas(scene){
  const w=1024,h=256,data=new Uint8Array(w*h*4);
  const swatches=Array.from({length:3},(_,age)=>{
    const random=randomStream(51937+age*793),count=[5,10,13][age],range=(a,b)=>a+random()*(b-a);
    const grooves=Array.from({length:count},(_,i)=>({
      u:(i+.3+random()*.4)/count,v:range(.14,.86),
      length:range(.095,.28)*[.58,1,1.35][age],width:range(.018,.037)*(age===2?1.34:1),
      phase:range(0,6.28),tone:age===2?range(.72,.86):range(.78,.91)
    }));
    const patches=Array.from({length:age===2?9:5},()=>({u:random(),v:random(),rx:range(.06,.20),ry:range(.10,.24),tone:range(-.085,.055)}));
    const knots=Array.from({length:age===0?1:age===1?2:3},()=>({u:range(.10,.9),v:range(.15,.85),rx:range(.018,.039),ry:range(.034,.066)}));
    return {grooves,patches,knots};
  });
  const legacyBands=[[.07,.021],[.20,.035],[.37,.020],[.54,.031],[.71,.022],[.88,.033]];
  for(const [panel,rect] of woodAtlasPanels.entries())for(let y=0;y<h;y++)for(let col=0;col<rect.width;col++){
    const x=rect.x+col,u=Math.max(0,Math.min(1,(col-4)/(rect.width-10))),v=Math.max(0,Math.min(1,(y-4)/246));
    let tone=.97,red=1,green=1,blue=1;
    if(panel<3){
      const {grooves,patches,knots}=swatches[panel],age=panel;
      // Broad painted tonal blocks, not noisy grain or long even stripes.
      for(const p of patches){
        const dx=Math.min(Math.abs(u-p.u),1-Math.abs(u-p.u))/p.rx,dz=(v-p.v)/p.ry;
        const d=dx*dx+dz*dz;
        if(d<1)tone+=p.tone*Math.min(1,(1-d)*2.2);
      }
      for(const g of grooves){
        const along=(v-g.v)/g.length;if(Math.abs(along)>1)continue;
        const bend=(.016+.006*age)*Math.sin(v*13+g.phase)+.012*Math.sin(v*5+g.phase);
        const raw=Math.abs(u-g.u-bend),d=Math.min(raw,Math.abs(1-raw));
        const width=g.width*Math.sqrt(Math.max(0,1-along*along));
        // Interrupted, tapered, irregular furrows with a single quieter edge.
        if(d<width)tone*=1-(1-g.tone)*Math.min(1,(1-d/Math.max(.001,width))*2.5);
        else if(d<width+.009&&along>-.82&&along<.78)tone*=1.025;
      }
      for(const k of knots){
        const dx=(u-k.u)/k.rx,dy=(v-k.v)/k.ry,d=Math.hypot(dx,dy);
        if(d<.83)tone*=.78+.17*d;
        else if(d<1.15)tone*=.89;
      }
      if(age===2){red=.99;green=1.015;blue=1.045;}
    }else if(panel===6){
      // Elder bark: light gray-brown and softly broken, broad corky
      // streaks plus a few lenticels, not the oak's deep long furrows.
      tone=.975+.038*Math.sin(u*19+Math.sin(v*11)*.40);
      for(let j=0;j<8;j++){
        const a=(j*.381+.10)%1,b=.09+j*.115,du=Math.min(Math.abs(u-a),1-Math.abs(u-a)),dv=Math.abs(v-b);
        if(du<.032&&dv<.048)tone*=.86+.08*dv/.048;
        if(du<.08&&dv<.007)tone*=.88;
      }
    }else if(panel===5){
      // Smooth tawny hazel bark, with short horizontal lenticels.
      tone=.985+.018*Math.sin(u*19+Math.sin(v*7));
      for(let j=0;j<10;j++){
        const x=(j*.618+.11)%1,y=.08+j*.087,dx=Math.abs(u-x),dy=Math.abs(v-y);
        if(dx<.09+(j%3)*.018&&dy<.012*(1-dx/.15))tone*=.77;
      }
    }else if(panel===4){
      // Restore the exact original deadwood pigment. Long, fine grooves
      // are suited to felled trunks and short stumps, unlike the taller
      // living tree's larger, broken markings.
      tone=.97+.035*Math.sin(u*24+Math.sin(v*4)*.5);
      for(const [center,width] of legacyBands){
        const d=Math.abs(u-center-.019*Math.sin(v*5+center*9)-.009*Math.sin(v*11+center*12));
        if(d<width)tone*=.81;else if(d<width+.014)tone*=.91;
      }
    }else{
      tone=1;
      const px=(u-.5)*2,py=(v-.5)*2,a=Math.atan2(py,px);
      const radius=Math.hypot(px+.045,py-.018)+.022*Math.sin(a*3)+.013*Math.cos(a*5);
      if([.31,.66].some(r=>Math.abs(radius-r)<.034)){red=.87;green=.61;blue=.48;}
      const angle=Math.atan2(py,px);
      if(radius>.42&&Math.abs(Math.sin(angle-.77))<.025*(radius-.35)&&Math.cos(angle-.77)>0){red=.72;green=.48;blue=.38;}
    }
    const i=(y*w+x)*4;
    data[i]=Math.round(255*Math.min(1,red*tone));data[i+1]=Math.round(255*Math.min(1,green*tone));data[i+2]=Math.round(255*Math.min(1,blue*tone));data[i+3]=255;
  }
  const tex=generatedRGBA(data,w,h,scene,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE,true);
  tex.wrapU=tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;return tex;
}

export function createWoodMaterial(scene){
  const B=BABYLON,material=setGloss(new B.StandardMaterial("shared woodland bark",scene));
  material.diffuseTexture=woodAtlas(scene);material.diffuseColor=B.Color3.White();return material;
}
const woodBaselines=new WeakMap();
export function createWoodBatch(scene,specs,surfaceAt,contacts,tufts,mushrooms,wind,material,detail=0,decorate=true,collectOnly=false,prepared=null){
  if(!specs.length)return null;
  const B=BABYLON,positions=[],indices=[],normals=[],uvs=[],colors=[],mossAttributes=[],windData=[],cutawayRanges=[];
  for(const spec of specs){
    const first=indices.length;
    const surface=surfaceAt(spec.x,spec.z).y,kind=woodForms[spec.form].kind,stump=kind==="stump",tree=kind==="tree",age=tree?treeAge(spec):null;
    let baseline=woodBaselines.get(spec),full=prepared?.get(spec);
    // The initial decoration pass needs only the already-generated tree
    // contact footprint. Actual visible geometry is built at the chosen LOD.
    const facts=tree&&treePlacementFacts(spec);
    if(facts){
      baseline??={groundLift:facts.groundLift,height:facts.height,projection:null};
      woodBaselines.set(spec,baseline);
      if(collectOnly){
        if(!detail&&decorate){
          contacts.push([spec.x,spec.z,spec.diameter*.86,spec.diameter*.86,.48,spec.yaw]);
          contacts.push([spec.x-spec.height*.12,spec.z-spec.height*.12,facts.spread,facts.spread*.87,.36,spec.yaw]);
        }
        continue;
      }
    }
    if(!baseline||!detail)full??=placedWood(spec,surface);
    if(!baseline){
      baseline={groundLift:full.groundLift,height:full.height,projection:tree?null:mossProjection(spec,full,surface,stump?spec.height:spec.diameter)};
      woodBaselines.set(spec,baseline);
    }
    if(collectOnly&&prepared)prepared.set(spec,full);
    const geo=detail?placedWood(spec,surface,woodGeometry(spec,detail),baseline.groundLift):full,family=woodFamily(spec);
    const projection=baseline.projection;
    if(projection&&!detail&&decorate)plantSurfaceTufts(spec,geo,projection,mushrooms,cells,tufts,surface);
    if(!detail&&decorate)contacts.push([spec.x,spec.z,spec.diameter*(tree||stump?.86:.68),tree||stump?spec.diameter*.86:spec.length*.61,.48,spec.yaw]);
    if(tree&&!detail&&decorate){
      const spread=Math.max(...geo.crowns.map(c=>Math.hypot(c.x-spec.x,c.z-spec.z)+c.width*.45));
      contacts.push([spec.x-spec.height*.12,spec.z-spec.height*.12,spread,spread*.87,.36,spec.yaw]);
    }
    if(collectOnly)continue;
    const local=geo.points.flatMap(p=>[p.x,p.y,p.z]),n=[];B.VertexData.ComputeNormals(local,geo.indices,n);
    // Smooth UV seams without softening the hard cuts between bark and end grain.
    for(const [a,b] of geo.seams){
      const i=a*3,j=b*3,x=n[i]+n[j],y=n[i+1]+n[j+1],z=n[i+2]+n[j+2],l=Math.hypot(x,y,z)||1;
      for(const k of [i,j]){n[k]=x/l;n[k+1]=y/l;n[k+2]=z/l;}
    }
    const offset=positions.length/3,tints=Object.fromEntries(Object.entries({
      bark:family.bark,cut:family.cut,rim:family.cut,inner:family.inner
    }).map(([key,hex])=>[key,B.Color3.FromHexString(hex)]));
    for(let i=0;i<geo.points.length;i++){
      const p=geo.points[i],kind=geo.surfaces[i],c=tints[kind],t=Math.max(0,Math.min(1,(p.y-surface)/Math.max(.01,baseline.height)));
      mossAttributes.push(...(projection?projection.attribute(p,kind==="inner"):[0,0,0,0]));
      windData.push(spec.x,spec.z,tree?treeWindWeight(geo.windTree,p.y):0,0);
      const shade=kind==="cut"?1.06:kind==="rim"?.98:kind==="inner"?(tree?.40:.79+.14*t):.83+.29*t;
      const youthful=age?.bark===0,ancient=age?.bark===2;
      const tint=kind==="bark"?(youthful?[1.045,1.055,1.025]:ancient?[.95,.96,.98]:[1,1,1]):[1,1,1];
      colors.push(Math.min(1,c.r*shade*tint[0]*(.79+.36*t)),Math.min(1,c.g*shade*tint[1]*(.77+.33*t)),Math.min(1,c.b*shade*tint[2]*(1.35-.39*t)),1);
    }
    positions.push(...local);normals.push(...n);uvs.push(...geo.uvs);indices.push(...geo.indices.map(i=>i+offset));cutawayRanges.push([first,indices.length]);

  }
  if(collectOnly)return null;
  const mesh=new B.Mesh("woodland trunks and deadwood",scene),data=new B.VertexData();
  Object.assign(data,{positions,indices,normals,uvs,colors});data.applyToMesh(mesh);
  applySurfaceMoss(mesh,material,mossAttributes);
  mesh.material=material;attachWind(mesh,material,wind,windData);mesh.isPickable=false;mesh.metadata={staticEnvironment:true,solidOccluder:true,cutawayRanges};mesh.freezeWorldMatrix();
  return mesh;
}
