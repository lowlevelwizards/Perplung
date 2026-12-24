import { stoneGeometry } from "../objects/stone.js";
import { stonePalette } from "../game/catalog.js";
import { setGloss } from "../materials.js";
import { randomStream } from "./generation.js";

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
const minerals=Object.values(stonePalette),atlasW=1024,atlasH=1024,columns=6,tileW=170,tileH=256;
const side={x:4,y:4,w:162,h:92},cap={x:4,y:104,w:146,h:146};
function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
function slot(color,bands,moss){
  const mineral=Math.max(0,minerals.indexOf(color)),style=(bands?1:0)+(moss?2:0);
  return mineral*4+style;
}
function atlasUV(index,rect,u,v){
  return [((index%columns)*tileW+rect.x+.5+u*(rect.w-1))/atlasW,
    (Math.floor(index/columns)*tileH+rect.y+.5+v*(rect.h-1))/atlasH];
}
// A few intentional, graphic marks: broad round flecks and blunt scrapes.
// Keep their size independent of texture resolution; no fine-grain noise.
function surfaceMarks(seed,top){
  const random=randomStream(seed),aspect=top?1:2.7,marks=[];
  const count=top?7:14;
  for(let i=0;i<count;i++){
    const scrape=i>=(top?5:10),r=(top?.032:.040)+random()*.025;
    const angle=scrape?(random()-.5)*1.4:0,c=Math.cos(angle),s=Math.sin(angle);
    const a=(i+random()*.55)*Math.PI*2/count,d=.16+random()*.21;
    const x=top?.5+Math.cos(a)*d:(.08+random()*.84)*aspect;
    const y=top?.5+Math.sin(a)*d:.12+random()*.76;
    marks.push({x,y,r,stretch:scrape?4.4:1,c,s,
      shade:i%3===0?.86:1.17});
  }
  return (u,v)=>{
    for(const m of marks){
      const dx=u*aspect-m.x,dy=v-m.y;
      const a=(dx*m.c+dy*m.s)/m.stretch,b=-dx*m.s+dy*m.c;
      if(a*a+b*b<m.r*m.r*(m.stretch===1?1:.28))return m.shade;
    }
    return 1;
  };
}

// Broad, low-contrast mineral patches underneath the graphic marks.
// Ellipses overlap into irregular stains; no small noisy texels.
function mineralPatches(seed){
  const random=randomStream(seed+161),patches=[];
  // The same projected field crosses both the cap and shoulder UV islands.
  // This avoids a visibly different painted polygon on the top of each rock.
  for(let i=0;i<23;i++){
    const a=i*2.4+random()*.7,d=Math.sqrt(random())*1.30;
    patches.push({x:.5+Math.cos(a)*d,y:.5+Math.sin(a)*d,
      rx:.19+random()*.29,ry:.20+random()*.32,shade:(i%2?1:-1)*(.04+random()*.028)});
  }
  return (u,v)=>{
    let shade=0;
    for(const p of patches){
      const x=(u-p.x)/p.rx,y=(v-p.y)/p.ry,d=x*x+y*y;
      if(d<1)shade+=p.shade*Math.min(1,(1-d)*2.4);
    }
    return Math.max(.93,Math.min(1.07,1+shade));
  };
}

// Moss grows into lush joined cushions, with fresh lime tips and a
// scattering of young colonies around the softer teal-green edges.
const mossColors=["#419E76","#55BB7C","#82CE72","#A6DB57","#BCE56A"].map(rgb);
function mossPattern(seed){
  const random=randomStream(seed+87),blobs=[],accents=[];
  const phase=random()*Math.PI*2;
  const add=(list,x,y,r,color)=>list.push({x,y,r2:r*r,color});
  for(let i=0;i<3;i++){
    const a=phase+i*2.4+random()*.5,d=[.19,.28,.39][i];
    const x=.5+Math.cos(a)*d,y=.5+Math.sin(a)*d,r=[.31,.25,.18][i]*(.92+random()*.20);
    add(blobs,x,y,r,mossColors[1]);
    for(let j=0;j<9;j++){
      const t=a+j*Math.PI*2/9+(random()-.5)*.9;
      const l=r*(.67+random()*.38);
      add(blobs,x+Math.cos(t)*l,y+Math.sin(t)*l,r*(.20+random()*.29),mossColors[1]);
      // A varied fringe of little spots and two-lobed satellites.
      if(j%3!==1){
        const off=r*(1.27+random()*.43),sx=x+Math.cos(t)*off,sy=y+Math.sin(t)*off;
        const sr=.015+random()*.038;
        add(blobs,sx,sy,sr,mossColors[j%4===0?2:0]);
        if(j%2===0)add(blobs,sx-Math.sin(t)*sr*1.25,sy+Math.cos(t)*sr*1.25,sr*.60,mossColors[j%4===0?3:2]);
      }
    }
    // Broad spring-green lobes, then bright small lime tips. Break up
    // the solid base without turning the surface into uniform confetti.
    for(let j=0;j<7;j++){
      const t=a+j*2.1+random()*.8,d2=r*(.12+random()*.65);
      const sx=x+Math.cos(t)*d2,sy=y+Math.sin(t)*d2;
      const rr=r*(.15+random()*.21);
      add(accents,sx,sy,rr,mossColors[j%4===0?0:2]);
      if(j%3!==0&&j%4!==0){
        // Offset bright tips across the lobe edge rather than centering
        // concentric spots inside it.
        const tx=sx+Math.cos(t)*rr*.78,ty=sy+Math.sin(t)*rr*.78;
        add(accents,tx,ty,rr*(.32+random()*.22),mossColors[j%4===1?4:3]);
      }
    }
    for(let j=0;j<6;j++){
      const t=a+j*2.4+random()*.55,d2=r*(.86+random()*.38);
      add(accents,x+Math.cos(t)*d2,y+Math.sin(t)*d2,.012+random()*.020,mossColors[j%3===0?3:2]);
    }
  }
  const hit=(b,u,v)=>(u-b.x)**2+(v-b.y)**2<b.r2;
  return (u,v)=>{
    for(let i=accents.length-1;i>=0;i--)if(hit(accents[i],u,v))return accents[i].color;
    for(let i=blobs.length-1;i>=0;i--)if(hit(blobs[i],u,v))return blobs[i].color;
    return null;
  };
}
function mineralAtlas(scene){
  const data=new Uint8Array(atlasW*atlasH*4);
  for(let index=0;index<minerals.length*4;index++){
    const mineral=rgb(minerals[Math.floor(index/4)]),bands=!!(index&1),moss=!!(index&2),seed=Math.floor(index/4)*31+15;
    const mossAt=moss?mossPattern(seed):null,patchAt=mineralPatches(seed);
    const fill=(rect,top)=>{
      const surfaceSeed=seed+(top?24:0);
      const markAt=surfaceMarks(surfaceSeed,top);
      // Pad the UV islands so texture filtering does not bleed between tiles.
      for(let y=-3;y<rect.h+3;y++)for(let x=-3;x<rect.w+3;x++){
        const u=clamp(x/(rect.w-1)),v=clamp(y/(rect.h-1));
        const angle=u*Math.PI*2,rad=.49+(1-v)*.85;
        const px=top?u:.5+Math.cos(angle)*rad,py=top?v:.5+Math.sin(angle)*rad;
        let shade=markAt(u,v)*patchAt(px,py);
        if(bands&&!top){
          const h=v+.024*Math.sin(angle+seed)+.009*Math.sin(2*angle+seed);
          if(Math.abs(h-.25)<.017||Math.abs(h-.44)<.022||Math.abs(h-.56)<.012||Math.abs(h-.79)<.014)shade=.84;
        }
        const green=(top||v>.47)?mossAt?.(px,py):null;
        const p=(((Math.floor(index/columns)*tileH+rect.y+y)*atlasW)+(index%columns)*tileW+rect.x+x)*4;
        for(let c=0;c<3;c++)data[p+c]=green?green[c]:Math.round(Math.min(255,mineral[c]*shade));
        data[p+3]=255;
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
