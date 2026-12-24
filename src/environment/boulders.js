import { stoneGeometry } from "../objects/stone.js";
import { stonePalette } from "../game/catalog.js";
import { setGloss } from "../materials.js";

// Shape is authored through silhouettes and offset/tilted cross sections, not
// unrestricted vertex noise. The original loose-stone loft uses this same builder.
const shapes={
  round: stoneGeometry(
    [[-.46,-.10],[-.29,-.35],[.04,-.43],[.36,-.29],[.48,.04],[.28,.35],[-.04,.42],[-.37,.27]],
    [[-.25,.59,0,0],[-.12,.98,-.015,.01],[.11,.96,.02,0],[.25,.52,.035,-.025]]),
  slab: stoneGeometry(
    [[-.49,-.23],[-.23,-.35],[.26,-.32],[.49,-.10],[.40,.25],[-.02,.32],[-.43,.22]],
    [[-.085,.87,0,0],[-.030,1,0,0],[.085,.91,.015,-.018,.025,-.018]]),
  upright: stoneGeometry(
    [[-.34,-.20],[-.08,-.32],[.28,-.25],[.39,.03],[.14,.31],[-.28,.26]],
    [[-.32,.76,0,0],[-.14,1,-.04,.01],[.18,.84,.035,.02],[.32,.47,.065,-.05,.07,.02]]),
  fractured: stoneGeometry(
    [[-.48,-.12],[-.21,-.39],[.28,-.27],[.49,.02],[.13,.36],[-.40,.25]],
    [[-.22,.84,0,0],[-.06,1,0,0],[.23,.76,-.055,.025,.20,-.13]]),
  irregular: stoneGeometry(
    [[-.47,-.05],[-.34,-.32],[.12,-.39],[.30,-.22],[.49,.07],[.30,.26],[-.15,.37],[-.42,.24]],
    [[-.23,.74,-.025,.018],[-.09,1,0,0],[.10,.85,-.07,.04,.10,.04],[.23,.50,-.10,.04,-.07,.05]])
};

const clamp=n=>Math.max(0,Math.min(1,n));
const mix=(a,b,t)=>a+(b-a)*t;
const fract=x=>x-Math.floor(x);
// Periodic value noise is baked once into an atlas; no shaders/noise per frame.
function hash(x,y,seed){
  let n=Math.imul(x+231,374761393)+Math.imul(y+317,668265263)+Math.imul(seed+19,1274126177);
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967296;
}
function noise(u,v,frequency,seed,wrap=false){
  const x=u*frequency,y=v*frequency,xi=Math.floor(x),yi=Math.floor(y),a=fract(x),b=fract(y);
  const f=t=>t*t*(3-2*t),h=(ix,iy)=>hash(wrap?(ix%frequency+frequency)%frequency:ix,iy,seed);
  return mix(mix(h(xi,yi),h(xi+1,yi),f(a)),mix(h(xi,yi+1),h(xi+1,yi+1),f(a)),f(b));
}
const minerals=Object.values(stonePalette),atlasW=1024,atlasH=512,tile=128;
const side={x:4,y:4,w:120,h:56},cap={x:4,y:68,w:56,h:56};
function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function slot(color,bands,moss){
  const mineral=Math.max(0,minerals.indexOf(color)),style=(bands?1:0)+(moss?2:0);
  return mineral*4+style;
}
function atlasUV(index,rect,u,v){
  return [((index%8)*tile+rect.x+.5+u*(rect.w-1))/atlasW,
    (Math.floor(index/8)*tile+rect.y+.5+v*(rect.h-1))/atlasH];
}
function speckle(u,v,seed){
  const x=u*10,y=v*6,ix=Math.floor(x),iy=Math.floor(y),dx=fract(x)-(.25+.5*hash(ix,iy,seed+2)),dy=fract(y)-(.25+.5*hash(ix,iy,seed+7));
  const kind=hash(ix,iy,seed+5);
  // Small mineral spots and a few blunt diagonal scuffs; avoid gritty noise.
  if(kind<.29&&dx*dx+dy*dy<.028)return kind<.12?-.15:.20;
  if(kind>.83&&Math.abs(dx)<.31&&Math.abs(dy-dx*.28)<.075)return .16;
  return 0;
}
function mineralAtlas(scene){
  const data=new Uint8Array(atlasW*atlasH*4);
  for(let index=0;index<minerals.length*4;index++){
    const mineral=rgb(minerals[Math.floor(index/4)]),bands=!!(index&1),moss=!!(index&2),seed=Math.floor(index/4)*31+15;
    const fill=(rect,top)=>{
      // Pad the UV islands with edge texels, including across the mip levels.
      for(let y=-3;y<rect.h+3;y++)for(let x=-3;x<rect.w+3;x++){
        const u=clamp(x/(rect.w-1)),v=clamp(y/(rect.h-1));
        let shade=1+(noise(u,v,5,seed,!top)-.5)*.12+speckle(u,v,seed+(top?24:0));
        if(bands&&!top){
          const ripple=.04*Math.sin(u*Math.PI*2)+.025*Math.sin(u*Math.PI*6+seed);
          const h=v+ripple,band=Math.min(Math.abs(h-.29),Math.abs(h-.63));
          if(band<.037)shade*=.86;
          else if(band<.062)shade*=1.11;
        }
        let mossWeight=0;
        if(moss){
          const radial=Math.min(1,Math.hypot(u*2-1,v*2-1));
          const angle=fract(Math.atan2(v*2-1,u*2-1)/(Math.PI*2)+1);
          const along=top?angle:u;
          const edge=.77+(noise(along,0,7,seed+87,true)-.5)*.57;
          const height=top?1.0+(1-radial)*.1:v;
          const freckles=noise(u,v,18,seed+91,!top);
          // Uneven edge, little islands and bare mineral peeking through the moss.
          const threshold=edge+(freckles-.5)*.14;
          mossWeight=clamp((height-threshold)*22);
          if(top&&radial<.92&&noise(u,v,7,seed+112)>.63)mossWeight*=.08;
          if(!top&&mossWeight===0&&v>edge-.12&&freckles>.79)mossWeight=.85;
          const green=[112,139,78],mossShade=.82+freckles*.38;
          const p=(((Math.floor(index/8)*tile+rect.y+y)*atlasW)+(index%8)*tile+rect.x+x)*4;
          for(let c=0;c<3;c++)data[p+c]=Math.round(Math.min(255,mix(mineral[c]*shade,green[c]*mossShade,mossWeight)));
          data[p+3]=255;
        }else{
          const p=(((Math.floor(index/8)*tile+rect.y+y)*atlasW)+(index%8)*tile+rect.x+x)*4;
          for(let c=0;c<3;c++)data[p+c]=Math.round(Math.min(255,mineral[c]*shade));
          data[p+3]=255;
        }
      }
    };
    fill(side,false);fill(cap,true);
  }
  const texture=BABYLON.RawTexture.CreateRGBATexture(data,atlasW,atlasH,scene,true,false,BABYLON.Texture.TRILINEAR_SAMPLINGMODE);
  texture.wrapU=texture.wrapV=BABYLON.Texture.CLAMP_ADDRESSMODE;
  return texture;
}

export function createBoulderBatch(scene,rocks,place,contacts){
  if(!rocks.length)return null;
  const positions=[],normals=[],uvs=[],colors=[],indices=[],point=new BABYLON.Vector3();
  for(const rock of rocks){
    const geo=shapes[rock.shape]||shapes.round,{sides,rings}=geo;
    const placement=place(rock,geo.positions);
    contacts.push(placement.contact);
    const world=[],smooth=[];
    for(let i=0;i<geo.positions.length;i+=3){
      BABYLON.Vector3.TransformCoordinatesFromFloatsToRef(geo.positions[i],geo.positions[i+1],geo.positions[i+2],placement.matrix,point);
      world.push(point.x,point.y,point.z);
    }
    BABYLON.VertexData.ComputeNormals(world,geo.indices,smooth);
    let topY=-Infinity;
    for(let i=1;i<world.length;i+=3)topY=Math.max(topY,world[i]);
    const visibleHeight=Math.max(.01,topY-placement.surface),index=slot(rock.color,rock.bands,rock.moss);
    const sideCount=(rings.length-1)*sides*6,topStart=(rings.length-1)*sides;
    // Expand only at UV seams. At this tiny scale a static merged batch is
    // cheaper and simpler than five geometry batches x every surface treatment.
    for(let k=0;k<geo.indices.length;k++){
      const j=geo.indices[k],p=j*3,ring=Math.floor(j/sides),sector=j%sides;
      positions.push(world[p],world[p+1],world[p+2]);normals.push(smooth[p],smooth[p+1],smooth[p+2]);
      const h=clamp((world[p+1]-placement.surface)/visibleHeight);
      colors.push(mix(.75,1.08,h),mix(.83,1.04,h),mix(.92,.93,h),1);
      if(k<sideCount){
        const seam=Math.floor(k/6)%sides===sides-1&&sector===0;
        const v=clamp((rings[ring][0]-rings[0][0])/(rings.at(-1)[0]-rings[0][0]));
        uvs.push(...atlasUV(index,side,seam?1:sector/sides,v));
      }else if(j>=topStart){
        const angle=sector/sides*Math.PI*2;
        uvs.push(...atlasUV(index,cap,.5+.49*Math.cos(angle),.5+.49*Math.sin(angle)));
      }else uvs.push(...atlasUV(index,side,sector/sides,0));
      indices.push(indices.length);
    }
  }
  const mesh=new BABYLON.Mesh("scattered boulders",scene),data=new BABYLON.VertexData();
  Object.assign(data,{positions,normals,uvs,colors,indices});data.applyToMesh(mesh);
  const material=setGloss(new BABYLON.StandardMaterial("shared rock surfaces",scene));
  material.diffuseTexture=mineralAtlas(scene);mesh.material=material;
  mesh.metadata={staticEnvironment:true,rockOccluder:true};mesh.isPickable=false;mesh.freezeWorldMatrix();
  return mesh;
}
