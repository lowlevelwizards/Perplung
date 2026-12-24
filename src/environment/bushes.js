import { plantContacts } from "./plant-contact.js";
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
  return tex;
}

export function createBushPatches(scene,groundY,contacts,bushes){
  const positions=[],normals=[],uvs=[],indices=[],colors=[],plants=[];
  for(const bush of bushes){
    const random=randomStream(bush.seed);
    const {x,z,width,depth,height,layers,color,yaw}=bush;
    const plant={...bush,start:positions.length,contactRadius:Math.max(width,depth)*.58+.32,contactFrequency:17,contactDamping:.58};
    for(let layer=0;layer<layers;layer++){
      const t=layer/(layers-1);
      // A tucked low skirt, bulbous middle, and broad rounded crown. Slight tilted,
      // independently rotated tiers overlap rather than reading as flat discs.
      const envelope=[.66,.96,1.13,1.10,.96];
      const k=t*4,i=Math.min(3,Math.floor(k));
      const scale=envelope[i]+(envelope[i+1]-envelope[i])*(k-i);
      const a=yaw+layer*1.27+(random()-.5)*.60,c=Math.cos(a),s=Math.sin(a);
      const cx=x+(random()-.5)*width*.14,cz=z+(random()-.5)*depth*.14;
      const rise=groundY+height*(.18+t*.72);
      const tiltX=(random()-.5)*height*.10,tiltZ=(random()-.5)*height*.10;
      const rx=width*scale*.5,rz=depth*scale*.5;
      const shade=.81+.21*t;
      const start=positions.length/3;
      // Round off the crown and turn the edges down far enough to overlap
      // the next tier, even at ground-level camera angles. Bury the bottom skirt.
      const segments=4,stride=segments+1;
      for(let row=0;row<=segments;row++)for(let col=0;col<=segments;col++){
        const u=col/segments,v=row/segments,dx=(u*2-1)*rx,dz=(v*2-1)*rz;
        const edge=Math.min(1,Math.hypot(u*2-1,v*2-1));
        const droop=height*(layer===0?.36:.35+.15*t)*edge**(2.2+1.65*t);
        positions.push(cx+dx*c+dz*s,rise-droop+(u*2-1)*tiltX+(v*2-1)*tiltZ,cz-dx*s+dz*c);
        normals.push(0,1,0);uvs.push(u,v);
        colors.push(color[0]*shade,color[1]*(shade+.04),color[2]*(shade+.09),1);
        if(row<segments&&col<segments){const n=start+row*stride+col;indices.push(n,n+stride,n+stride+1,n,n+stride+1,n+1);}
      }
    }
    plant.end=positions.length;plants.push(plant);
    contacts.push([x,z,width*.56,depth*.56,.53,yaw]);
  }
  const mesh=new BABYLON.Mesh("layered bushes",scene),data=new BABYLON.VertexData();
  Object.assign(data,{positions,normals,uvs,indices,colors});data.applyToMesh(mesh);
  const material=new BABYLON.StandardMaterial("leaf cards",scene);
  material.diffuseTexture=leafTexture(scene);
  material.useAlphaFromDiffuseTexture=true;
  material.transparencyMode=BABYLON.Material.MATERIAL_ALPHATEST;
  material.alphaCutOff=.5;
  material.specularColor=BABYLON.Color3.Black();
  material.backFaceCulling=false;
  mesh.material=material;mesh.isPickable=false;mesh.freezeWorldMatrix();
  const rest=new Float32Array(positions),vertices=rest.slice(),update=plantContacts(plants);
  mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind,vertices,true);
  // Expand fixed bounds once for the largest permitted bend.
  const bounds=mesh.getBoundingInfo().boundingBox,padding=new BABYLON.Vector3(.50,.08,.50);
  mesh.setBoundingInfo(new BABYLON.BoundingInfo(bounds.minimum.subtract(padding),bounds.maximum.add(padding)));
  function react(dt,actors){
    const changed=update(dt,actors);if(!changed.size)return;
    for(const p of changed){
      const power=Math.min(1,Math.hypot(p.pushX,p.pushZ));
      for(let i=p.start;i<p.end;i+=3){
        const h=Math.max(0,Math.min(1,(rest[i+1]-groundY)/p.height)),bend=h*h;
        vertices[i]=rest[i]+p.pushX*p.width*.19*bend;
        vertices[i+1]=rest[i+1]-power*p.height*.12*bend;
        vertices[i+2]=rest[i+2]+p.pushZ*p.depth*.19*bend;
      }
    }
    mesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind,vertices,false);
  }
  return {mesh,react};
}
