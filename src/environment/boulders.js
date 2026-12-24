import { stoneGeometry } from "../objects/stone.js";
import { stonePalette } from "../game/catalog.js";
import { setGloss } from "../materials.js";
import { randomStream } from "./generation.js";
import { cells } from "../game/layout.js";

// Shape is authored through silhouettes and offset/tilted cross sections, not
// unrestricted vertex noise. The original loose-stone loft uses this same builder.
const shapes={
  round: stoneGeometry(
    [[-.46,-.10],[-.29,-.35],[.04,-.43],[.36,-.29],[.48,.04],[.28,.35],[-.04,.42],[-.37,.27]],
    [[-.25,.59,0,0],[-.12,.98,-.015,.01],[.11,.96,.02,0],[.25,.52,.035,-.025]]),
  slab: stoneGeometry(
    [[-.49,-.23],[-.23,-.35],[.26,-.32],[.49,-.10],[.40,.25],[-.02,.32],[-.43,.22]],
    [[-.085,.86,0,0],[-.045,1,0,0],[.014,.97,-.006,.006],[.085,.85,.025,-.018,.025,-.018]]),
  upright: stoneGeometry(
    [[-.34,-.20],[-.08,-.32],[.28,-.25],[.39,.03],[.14,.31],[-.28,.26]],
    [[-.32,.76,0,0],[-.14,1,-.04,.01],[.18,.84,.035,.02],[.32,.47,.065,-.05,.07,.02]]),
  fractured: stoneGeometry(
    [[-.48,-.12],[-.21,-.39],[.28,-.27],[.49,.02],[.13,.36],[-.40,.25]],
    [[-.22,.84,0,0],[-.065,1,0,0],[.025,.94,-.025,.018,.15,-.04],[.23,.69,-.07,.035,.20,-.13]]),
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

// Paint a coherent living carpet. Each cushion is one scalloped silhouette
// with nested pigment levels; light always sits inside and uphill of shadow.
const mossColors=["#61965D","#79B053","#95C560","#B8D975"].map(rgb);
function mossPattern(seed){
  const random=randomStream(seed+87),clumps=[],phase=random()*Math.PI*2;
  const ambientAt=mineralPatches(seed+193),sample=[0,0,0];
  function cushion(a,d,r,stretch=1){
    const x=.5+Math.cos(a)*d,y=.5+Math.sin(a)*d,c=Math.cos(a),s=Math.sin(a);
    const lobes=[],tips=[];
    function lobe(x,y,rx,ry,angle){
      lobes.push({x,y,rx,ry,c:Math.cos(angle),s:Math.sin(angle)});
    }
    lobe(x,y,r*stretch,r*.84,a);
    for(let j=0;j<5;j++){
      const t=a+j*Math.PI*2/5+(random()-.5)*.8;
      const off=r*(.52+random()*.41),size=r*(.38+random()*.30);
      lobe(x+Math.cos(t)*off,y+Math.sin(t)*off,size*(.9+random()*.25),size,t);
    }
    // A few small sunlit flecks, only inside the warm crown.
    for(let j=0;j<7;j++){
      const t=a+j*2.4+random()*.8,off=r*(.12+random()*.55),rr=r*(.055+random()*.060);
      const angle=a+.7+(random()-.5)*1.3;
      tips.push({x:x+Math.cos(t)*off,y:y+Math.sin(t)*off,rx:rr*1.48,ry:rr*.62,c:Math.cos(angle),s:Math.sin(angle)});
    }
    clumps.push({x,y,r,c,s,lobes,tips});
  }
  // Side drapes and smaller colonies first; overlapping crown cushions
  // then sit visibly on top. No independent color spots on bare mineral.
  cushion(phase+.30,.54,.145,1.5);
  cushion(phase+2.73,.49,.125,1.38);
  cushion(phase+4.75,.48,.085,1.15);
  cushion(phase+1.50,.31,.20);
  cushion(phase+3.75,.26,.225);
  cushion(phase-.22,.12,.27);
  return (u,v,includeFlecks=true)=>{
    for(let i=clumps.length-1;i>=0;i--){
      const q=clumps[i];let depth=-1;
      for(const b of q.lobes){
        const dx=u-b.x,dy=v-b.y,x=(dx*b.c+dy*b.s)/b.rx,y=(-dx*b.s+dy*b.c)/b.ry;
        depth=Math.max(depth,(1-x*x-y*y)*Math.min(b.rx,b.ry)*.5);
      }
      if(depth<=0)continue;
      const uphill=-((u-q.x)*q.c+(v-q.y)*q.s);
      // Light belongs to the uphill side of the cushion, not a dark
      // perimeter stroke. Broad local variation makes each layer less flat.
      const lit=clamp(.51+.54*clamp(depth/(q.r*.37))+.47*uphill/q.r);
      const level=lit<.46?0:lit<.75?1:2;
      const lower=level===0?0:level-1;
      const blend=level===0?1:clamp((lit-(level===1?.46:.75))/.085);
      const fleck=includeFlecks&&level===2&&q.tips.some(t=>{
        const dx=u-t.x,dy=v-t.y,x=(dx*t.c+dy*t.s)/t.rx,y=(-dx*t.s+dy*t.c)/t.ry;
        return x*x+y*y<1;
      });
      const ambient=ambientAt(u,v)-1;
      const tint=[1+ambient*1.5,1+ambient*.9,1-ambient*.35];
      for(let c=0;c<3;c++)sample[c]=Math.round(Math.min(255,(fleck?mossColors[3][c]:mix(mossColors[lower][c],mossColors[level][c],blend))*tint[c]));
      return sample;
    }
    return null;
  };
}
const mossPatterns=minerals.map((_,i)=>mossPattern(i*31+15));

// One purposeful kinked fracture, projected over cap and side together.
// The fork stops naturally instead of turning into repeated random scratches.
function fracturePattern(seed){
  const random=randomStream(seed+237),a=random()*Math.PI*2,c=Math.cos(a),s=Math.sin(a);
  const rotate=([x,y])=>[.5+x*c-y*s,.5+x*s+y*c];
  const points=[[-.74,-.08],[-.43,-.035],[-.24,.065],[-.095,.045]].map(rotate);
  const fork=[points[2],rotate([-.10,.20]),rotate([-.04,.28])];
  const segments=[...points.slice(1).map((p,i)=>[points[i],p]),...fork.slice(1).map((p,i)=>[fork[i],p])];
  return (u,v)=>{
    for(let i=0;i<segments.length;i++){
      const [[x,y],[xx,yy]]=segments[i],dx=xx-x,dy=yy-y,t=clamp(((u-x)*dx+(v-y)*dy)/(dx*dx+dy*dy));
      const width=(i<3?.011:.006)*(1-.35*t);
      if((u-x-dx*t)**2+(v-y-dy*t)**2<width*width)return .75;
    }
    return 1;
  };
}
function mineralAtlas(scene){
  const data=new Uint8Array(atlasW*atlasH*4);
  for(let index=0;index<minerals.length*4;index++){
    const mineral=rgb(minerals[Math.floor(index/4)]),bands=!!(index&1),moss=!!(index&2),seed=Math.floor(index/4)*31+15;
    const mossAt=moss?mossPatterns[Math.floor(index/4)]:null,patchAt=mineralPatches(seed);
    const crackAt=!bands&&Math.floor(index/4)%3===2?fracturePattern(seed):null;
    const fill=(rect,top)=>{
      const surfaceSeed=seed+(top?24:0);
      const markAt=surfaceMarks(surfaceSeed,top);
      // Pad the UV islands so texture filtering does not bleed between tiles.
      for(let y=-3;y<rect.h+3;y++)for(let x=-3;x<rect.w+3;x++){
        const u=clamp(x/(rect.w-1)),v=clamp(y/(rect.h-1));
        const angle=u*Math.PI*2,rad=.49+(1-v)*.71;
        const px=top?u:.5+Math.cos(angle)*rad,py=top?v:.5+Math.sin(angle)*rad;
        let shade=markAt(u,v)*patchAt(px,py)*(crackAt?.(px,py)??1);
        if(bands&&!top){
          const h=v+.024*Math.sin(angle+seed)+.009*Math.sin(2*angle+seed);
          if(Math.abs(h-.25)<.017||Math.abs(h-.44)<.022||Math.abs(h-.56)<.012||Math.abs(h-.79)<.014)shade=.84;
        }
        const green=mossAt?.(px,py);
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

// The grass renderer already has a batched tuft atlas. Use exact cap
// triangle contacts so the tiny foliage never floats above the stone.
function plantMossTufts(rock,geo,world,normals,placement,visibleHeight,mossAt,tufts){
  const {sides,rings}=geo,top=(rings.length-1)*sides;
  const random=randomStream((Math.floor(rock.x*14731)^Math.floor(rock.z*9371))>>>0);
  const count=Math.max(rock.scale[0],rock.scale[2])>1.5?2:1,used=[];
  for(let attempt=0;attempt<18&&used.length<count;attempt++){
    const j=1+Math.floor(random()*(sides-2)),a=.20+random()*.50,b=(1-a)*(.20+random()*.60);
    const weights=[a,b,1-a-b],corners=[0,j,j+1];
    let x=0,y=0,z=0,u=.5,v=.5,nx=0,ny=0,nz=0;
    for(let k=0;k<3;k++){
      const n=corners[k],p=(top+n)*3,w=weights[k],angle=n/sides*Math.PI*2;
      x+=world[p]*w;y+=world[p+1]*w;z+=world[p+2]*w;
      nx+=normals[p]*w;ny+=normals[p+1]*w;nz+=normals[p+2]*w;
      u+=.49*Math.cos(angle)*w;v+=.49*Math.sin(angle)*w;
    }
    const paint=mossAt(u,v,false);
    if(!paint||paint[1]<155||used.some(p=>Math.hypot(p.x-x,p.z-z)<.28))continue;
    const pigment=paint.slice();
    // A shoot should grow out of the cushion itself, not an isolated
    // lime dash or at an abrupt border of two differently colored patches.
    const offsets=[[0,0],[.025,0],[-.025,0],[0,.025],[0,-.025]];
    if(offsets.some(([du,dv])=>{
      const c=mossAt(u+du,v+dv);
      return !c||c.some((value,i)=>Math.abs(value-pigment[i])>16);
    }))continue;
    const height=.12+random()*.10,cell=cells[Math.floor(random()*cells.length)];
    const tint=rockTint(clamp((y-placement.surface)/visibleHeight));
    const surfaceColor=pigment.map((c,i)=>c*tint[i]/255),length=Math.hypot(nx,ny,nz)||1;
    tufts.push({x,z,rootY:y-.024,height,width:height*(cell[2]-cell[0])/(cell[3]-cell[1]),bend:.015,lean:(random()-.5)*.04,cell,surfaceColor,surfaceNormal:[nx/length,ny/length,nz/length]});
    used.push({x,z});
  }
}

const rockTint=h=>[mix(.68,1.11,h),mix(.74,1.045,h),mix(.90,.93,h)];

export function createBoulderBatch(scene,rocks,place,contacts,tufts){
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
    if(rock.moss)plantMossTufts(rock,geo,world,smooth,placement,visibleHeight,mossPatterns[Math.floor(index/4)],tufts);
    // Expand only at UV seams. At this tiny scale a static merged batch is
    // cheaper and simpler than five geometry batches x every surface treatment.
    for(let k=0;k<geo.indices.length;k++){
      const j=geo.indices[k],p=j*3,ring=Math.floor(j/sides),sector=j%sides;
      positions.push(world[p],world[p+1],world[p+2]);normals.push(smooth[p],smooth[p+1],smooth[p+2]);
      const h=clamp((world[p+1]-placement.surface)/visibleHeight);
      colors.push(...rockTint(h),1);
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
