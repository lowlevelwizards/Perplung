import { terrainHeight,groundY as terrainBase } from "./terrain.js";
import { plantRenderer } from "./plant-render.js";
import { attachWind,treeWindWeight } from "./wind.js";
import { randomStream } from "./generation.js";
import { foliagePalette as colors } from "../game/catalog.js";

// Broad overlapping painted leaf silhouettes, shared by every card.
// No tiny veins or scattered sprite objects; the silhouette does the work.
function leafTexture(scene){
  const size=128,canvas=document.createElement("canvas");
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext("2d"),random=randomStream(40217);
  function leaf(x,y,angle,length,width,color){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);
    ctx.beginPath();ctx.moveTo(-length*.48,0);
    ctx.bezierCurveTo(-length*.21,-width*.60,length*.38,-width*.56,length*.50,-width*.12);
    ctx.quadraticCurveTo(length*.57,0,length*.50,width*.12);
    ctx.bezierCurveTo(length*.32,width*.56,-length*.26,width*.59,-length*.48,0);
    ctx.fillStyle=color;ctx.fill();ctx.restore();
  }
  // An irregular perimeter of broad leaves, with a second cluster filling the center.
  for(let ring=0;ring<2;ring++){
    const count=ring===0?13:9;
    for(let i=0;i<count;i++){
      const a=(i+.30*random())/count*Math.PI*2+(ring?.5:0);
      const r=ring?18+random()*8:37+random()*5;
      leaf(64+Math.cos(a)*r,64+Math.sin(a)*r,a+(random()-.5)*1.36,
        ring?37+random()*10:38+random()*7,ring?25+random()*6:26+random()*9,
        colors[Math.floor(random()*colors.length)]);
    }
  }
  leaf(64,64,2.1,41,33,colors[2]);
  const pixels=ctx.getImageData(0,0,size,size).data;
  // Keep transparent RGB green so bilinear filtering cannot introduce dark edge halos.
  for(let i=0;i<pixels.length;i+=4)if(!pixels[i+3]){
    pixels[i]=99;pixels[i+1]=159;pixels[i+2]=81;
  }
  const tex=BABYLON.RawTexture.CreateRGBATexture(new Uint8Array(pixels),size,size,scene,true,false,
    BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  tex.hasAlpha=true;tex.wrapU=tex.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  return {texture:tex,alpha:{pixels,size}};
}

export function createBushPatches(scene,groundY,contacts,bushes,crowns=[],wind,resources,system,detail=0){
  const positions=[],normals=[],uvs=[],indices=[],colors=[],plants=[],plantShape=[],windData=[],cutawayRanges=[];
  for(const bush of [...bushes,...crowns]){
    const first=indices.length;
    const crown=bush.y!=null;
    const random=randomStream(bush.seed);
    const {x,z,width,depth,height,layers,color,yaw}=bush;
    const plant={...bush,displayY:crown?bush.y:terrainHeight(x,z),contactRadius:crown||detail?0:Math.max(width,depth)*.61+.36,contactFrequency:17,contactDamping:.58};
    for(let layer=0;layer<layers;layer++){
      const t=layer/(layers-1);
      // A tucked low skirt, bulbous middle, and broad rounded crown. Slight tilted,
      // independently rotated tiers overlap rather than reading as flat discs.
      const envelope=crown?[.54,.91,1.08,.98,.70]:[.66,.96,1.13,1.10,.96];
      const k=t*4,i=Math.min(3,Math.floor(k));
      const scale=envelope[i]+(envelope[i+1]-envelope[i])*(k-i);
      const a=yaw+layer*1.27+(random()-.5)*.60,c=Math.cos(a),s=Math.sin(a);
      const cx=x+(random()-.5)*width*.14,cz=z+(random()-.5)*depth*.14;
      const rise=crown?bush.y+height*(t-.38)*.95:groundY+height*(.18+t*.72);
      const tiltX=(random()-.5)*height*(crown?.55:.10),tiltZ=(random()-.5)*height*(crown?.55:.10);
      const rx=width*scale*.5,rz=depth*scale*.5;
      const shade=crown?.75+.31*t:.81+.21*t;
      const selected=detail===0||detail===1&&(layer===0||layer===Math.floor(layers/2)||layer===layers-1)||
        detail===2&&(layer===Math.floor(layers/2)||layer===layers-1)||detail===3&&layer===Math.floor(layers/2);
      if(!selected)continue;
      const start=positions.length/3;
      // Round off the crown and turn the edges down far enough to overlap
      // the next tier, even at ground-level camera angles. Bury the bottom skirt.
      const segments=detail?2:crown?3:4,stride=segments+1;
      for(let row=0;row<=segments;row++)for(let col=0;col<=segments;col++){
        const u=col/segments,v=row/segments,dx=(u*2-1)*rx,dz=(v*2-1)*rz;
        const edge=Math.min(1,Math.hypot(u*2-1,v*2-1));
        const droop=height*(crown?.23+.09*t:layer===0?.36:.35+.15*t)*edge**(2.2+1.65*t);
        const y=rise-droop+(u*2-1)*tiltX+(v*2-1)*tiltZ;
        const wx=cx+dx*c+dz*s,wz=cz-dx*s+dz*c;
        const wy=crown?y:y+terrainHeight(wx,wz)-terrainBase;
        positions.push(wx,wy,wz);
        const h=Math.max(0,Math.min(1,(y-groundY)/height)),bend=h*h;
        plantShape.push(plants.length,width*.22*bend,height*.14*bend,depth*.22*bend);
        const tree=bush.windTree,local=crown?width*.044*(.28+.72*edge):width*.023*bend*edge;
        windData.push(tree?.x??x,tree?.z??z,tree?treeWindWeight(tree,wy):width*.14*bend,detail>=2?0:local);
        normals.push(0,1,0);uvs.push(u,v);
        colors.push(color[0]*shade,color[1]*(shade+.04),color[2]*(shade+.09),1);
        if(row<segments&&col<segments){const n=start+row*stride+col;indices.push(n,n+stride,n+stride+1,n,n+stride+1,n+1);}
      }
    }
    cutawayRanges.push([first,indices.length]);
    plants.push(plant);
    if(!crown&&!detail)contacts.push([x,z,width*.56,depth*.56,.53,yaw]);
  }
  const mesh=new BABYLON.Mesh("layered woodland foliage",scene),data=new BABYLON.VertexData();
  Object.assign(data,{positions,normals,uvs,indices,colors});data.applyToMesh(mesh);
  const leaf=resources.get("leaf atlas",()=>leafTexture(scene));
  const material=resources.get("leaf material",()=>{
    const m=new BABYLON.StandardMaterial("leaf cards",scene);
    m.diffuseTexture=leaf.texture;m.useAlphaFromDiffuseTexture=true;
    m.transparencyMode=BABYLON.Material.MATERIAL_ALPHATEST;m.alphaCutOff=.5;
    m.specularColor=BABYLON.Color3.Black();m.backFaceCulling=false;return m;
  });
  mesh.metadata={cutawayRanges,cutawayAlpha:leaf.alpha};
  mesh.material=material;mesh.isPickable=false;mesh.freezeWorldMatrix();
  // Expand fixed bounds once for the largest permitted bend.
  const bounds=mesh.getBoundingInfo().boundingBox,padding=new BABYLON.Vector3(.50,.08,.50);
  mesh.setBoundingInfo(new BABYLON.BoundingInfo(bounds.minimum.subtract(padding),bounds.maximum.add(padding)));
  const react=plantRenderer(mesh,material,plants,{plantShape},`
    vec3 push=plantMotionAt(plantShape.x);
    positionUpdated+=vec3(push.x*plantShape.y,-push.z*plantShape.z,push.y*plantShape.w);
  `,false,system);
  attachWind(mesh,material,wind,windData);
  return {mesh,react};
}
