import { seatTerrain,terrainNormal,tiltVector } from "./terrain.js";
import { randomStream } from "./generation.js";

// Profile data is the tree-family seam: silhouettes, root flare, bark color
// and exposed wood can evolve together without different prop renderers.
export const woodFamilies={
  amber:{bark:"#D08850",cut:"#F0C58B",inner:"#A8643D",taper:.91,roots:1.0},
  honey:{bark:"#C39860",cut:"#F0CDA0",inner:"#A37C50",taper:.86,roots:.82},
  russet:{bark:"#C47A51",cut:"#F0B982",inner:"#A85D40",taper:.94,roots:1.14}
};
export const woodForms={
  flared:{kind:"stump",sides:10,roots:3,irregular:.08},
  weathered:{kind:"stump",sides:10,roots:4,irregular:.17},
  hollow:{kind:"log",sides:10,hollow:true,curve:.14,irregular:.13},
  fallen:{kind:"log",sides:10,hollow:false,curve:.07,irregular:.08},
  spreading:{kind:"tree",sides:10,roots:4,irregular:.10,branches:5,spread:.34},
  upright:{kind:"tree",sides:10,roots:3,irregular:.075,branches:4,spread:.25},
  crooked:{kind:"tree",sides:10,roots:4,irregular:.16,branches:4,spread:.32}
};
const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>scale(a,1/(Math.hypot(...a)||1));
const average=points=>scale(points.reduce(add,[0,0,0]),1/points.length);
const barkUV=(u,v)=>[(2+u*123)/256,(2+v*123)/128];
const cutUV=(u,v)=>[(130+u*123)/256,(2+v*123)/128];

// One low-sided loft and cap builder, used for trunk, hollow lining, rims
// and branch stubs. Only surface seams duplicate vertices.
function meshBuilder(){
  const positions=[],indices=[],uvs=[],surfaces=[],seams=[];
  function vertex(point,uv,surface){
    const i=positions.length/3;positions.push(...point);uvs.push(...uv);surfaces.push(surface);return i;
  }
  function tri(a,b,c,reverse){indices.push(a,reverse?c:b,reverse?b:c);}
  function strip(rows,surface="bark",reverse=false,uv=null){
    const n=rows[0].length,base=positions.length/3;
    for(let k=0;k<rows.length;k++){
      for(let j=0;j<=n;j++)vertex(rows[k][j%n],uv?uv(k,j%n):barkUV(j/n,k/(rows.length-1)),surface);
      seams.push([base+k*(n+1),base+k*(n+1)+n]);
    }
    for(let k=0;k<rows.length-1;k++)for(let j=0;j<n;j++){
      const a=base+k*(n+1)+j,b=a+1,c=b+n+1,d=a+n+1;
      tri(a,b,c,reverse);tri(a,c,d,reverse);
    }
  }
  function cap(ring,surface="cut",reverse=false){
    const center=average(ring),uv=surface==="bark"?()=>barkUV(.41,.5):cutUV,i=vertex(center,uv(.5,.5),surface),n=ring.length;
    for(let j=0;j<n;j++){const a=j/n*Math.PI*2;vertex(ring[j],uv(.5+.48*Math.cos(a),.5+.48*Math.sin(a)),surface);}
    for(let j=0;j<n;j++)tri(i,i+1+j,i+1+(j+1)%n,reverse);
  }
  function rim(outer,inner,reverse=false){
    const n=outer.length;
    strip([outer,inner],"rim",reverse,(k,j)=>{
      const a=j/n*Math.PI*2,r=k?.38:.49;
      return cutUV(.5+r*Math.cos(a),.5+r*Math.sin(a));
    });
  }
  return {positions,indices,uvs,surfaces,seams,strip,cap,rim};
}
function ring(center,u,v,radii,phase,axis=null,edge=null){
  const n=radii.length;
  return radii.map((r,j)=>{
    const a=j/n*Math.PI*2+phase;
    let p=add(center,add(scale(u,Math.cos(a)*r),scale(v,Math.sin(a)*r)));
    if(axis&&edge)p=add(p,scale(axis,edge[j]));
    return p;
  });
}
const smaller=(row,amount,offset=[0,0,0])=>{
  const center=average(row);
  return row.map(p=>add(add(center,scale(p.map((x,i)=>x-center[i]),amount)),offset));
};

export function woodGeometry(spec){
  const shape=woodForms[spec.form],family=woodFamilies[spec.family],random=randomStream(spec.seed);
  const out=meshBuilder(),n=shape.sides,r=spec.diameter/2,h=spec.height,L=spec.length,
    phase=random()*Math.PI*2,radial=Array.from({length:n},()=>1+(random()-.5)*shape.irregular*2),
    rough=Array.from({length:n},()=>((random()-.5)*.17+(random()<.20?.08:0))*r*(shape.hollow?2:1));
  const radii=(factor=1)=>radial.map(a=>a*r*factor);
  function roots(h){
    for(let k=0;k<shape.roots;k++){
      const angle=phase+k/shape.roots*Math.PI*2+(random()-.5)*.38;
      const axis=[Math.cos(angle),0,Math.sin(angle)],u=[-axis[2],0,axis[0]],v=[0,1,0];
      const reach=(1.48+random()*.35)*family.roots,wide=r*(.42+random()*.12);
      const sections=[[.58,h*.46,1],[1.07,h*.23,.76],[reach,wide*.26,.34]].map(([distance,y,factor])=>{
        const center=add(scale(axis,r*distance),[0,y,0]);
        return ring(center,u,scale(v,.70),Array(6).fill(wide*factor),Math.PI/6);
      });
      out.strip(sections);out.cap(sections.at(-1),"bark");
    }
  }
  if(shape.kind==="stump"){
    const tilt=(random()-.5)*r*.12;
    const rows=[[0,1.15],[.12,1.11],[.40,.98],[.84,family.taper],[1,family.taper]].map(([t,taper])=>
      ring([tilt*t,h*t,-tilt*t*.5],[1,0,0],[0,0,1],radii(taper),phase,
        [0,1,0],t>.9?rough:null));
    out.strip(rows);out.cap(rows[0],"bark",true);
    const top=rows.at(-1),lip=smaller(top,.90,[0,-r*.075,0]);
    out.rim(top,lip);out.cap(lip);
    // Buttress roots are blunt tapered lobes rather than a spiky polygon
    // skirt. The high root shoulder overlaps the flared trunk naturally.
    roots(h);
  }else if(shape.kind==="tree"){
    // The same loft, bark and buttress roots as the stump, growing upward.
    // Keep roots and the trunk's lower silhouette separate from branches:
    // overhead foliage must never become an invisible ground collision.
    const bend=(shape===woodForms.crooked?.34:.17)*r*(random()<.5?-1:1);
    const center=t=>[bend*Math.sin(t*Math.PI*.75),h*t,bend*.58*Math.sin(t*Math.PI*1.4)];
    const rows=[[0,1.15],[.07,1.04],[.22,.91],[.46,.76],[.68,.59],[.85,.38],[1,.12]].map(([t,f])=>
      ring(center(t),[1,0,0],[0,0,1],radii(f),phase));
    out.strip(rows);out.cap(rows[0],"bark",true);out.cap(rows.at(-1),"bark");
    roots(Math.min(r*1.3,.55));
    out.trunkVertices=out.positions.length/3;out.trunkIndices=out.indices.length;
    out.crowns=[];
    // Distinct tiers and angled, tapered limbs rather than a pole with a ball.
    // Foliage starts above head height and covers the natural branch tips.
    const branchPhase=random()*Math.PI*2;
    for(let i=0;i<shape.branches;i++){
      const t=.48+i*.31/(shape.branches-1),a=branchPhase+i*2.40+(random()-.5)*.30;
      const reach=h*shape.spread*(.68+random()*.25)*(1-.30*i/(shape.branches-1));
      const rise=h*(.16+random()*.06),axis=unit([Math.cos(a)*reach,rise,Math.sin(a)*reach]);
      const base=center(t),mid=add(base,[Math.cos(a)*reach*.58,rise*.33,Math.sin(a)*reach*.58]);
      const end=add(base,[Math.cos(a)*reach,rise,Math.sin(a)*reach]);
      const u=unit(cross([0,1,0],axis)),v=cross(u,axis),radius=r*(.33-.12*i/(shape.branches-1));
      const sections=[[base,1],[mid,.66],[end,.18]].map(([p,f])=>ring(p,u,v,Array(6).fill(radius*f),phase));
      out.strip(sections);out.cap(sections.at(-1),"bark");
      const width=h*(.40+random()*.09)*(1-.14*i/(shape.branches-1));
      out.crowns.push({center:end,width,depth:width*(.83+random()*.23),height:width*(.52+random()*.11),yaw:a});
    }
    const width=h*(shape===woodForms.upright?.46:.48);
    out.crowns.push({center:center(.93),width,depth:width*.92,height:width*.68,yaw:branchPhase});
  }else{
    const curve=(random()<.5?-1:1)*L*shape.curve,taper=.74+random()*.15;
    const rows=Array.from({length:5},(_,k)=>{
      const t=k/4,center=[curve*Math.sin(t*Math.PI*.86),r*.12*Math.sin(t*Math.PI),L*(t-.5)];
      return ring(center,[1,0,0],[0,-1,0],radii(1+(taper-1)*t),phase,[0,0,1],
        k===0||k===4?rough.map(x=>x*(k===0?-1:1)):null);
    });
    out.strip(rows);
    if(shape.hollow){
      // True open tube with broad wood rim and a darker inner wall.
      const inner=rows.map((row,k)=>smaller(row,k===0||k===4?.64:.61));
      out.strip(inner,"inner",true);
      out.rim(rows[0],inner[0],true);out.rim(rows.at(-1),inner.at(-1));
    }else{
      for(const [i,reverse] of [[0,true],[rows.length-1,false]]){
        const end=rows[i],lip=smaller(end,.87,[0,0,r*.035*(reverse?1:-1)]);
        out.rim(end,lip,reverse);out.cap(lip,"cut",reverse);
      }
    }
    // One chunky branch, and a smaller snapped nub on the hollow variant.
    function branch(t,sign,length,width){
      const c=average(rows[Math.round(t*4)]),axis=unit([sign*.68,.74,.24]),u=unit(cross([0,1,0],axis)),v=cross(u,axis);
      const base=add(c,scale(axis,r*.72)),radius=r*width;
      const sections=[[0,1],[length*.55,.81],[length,.53]].map(([along,factor])=>
        ring(add(base,scale(axis,along)),u,v,Array(6).fill(radius*factor),phase));
      out.strip(sections);out.cap(sections.at(-1));
    }
    branch(.43,curve<0?1:-1,r*(1.0+random()*.45),.45);
    if(shape.hollow)branch(.75,curve<0?-1:1,r*.31,.35);
  }
  return out;
}

// Grounding is derived from the actual lowest vertex. The renderer and the
// motor's projected footprint both consume these same posed vertices.
export function placedWood(spec,surface=0){
  const geo=woodGeometry(spec),c=Math.cos(spec.yaw),s=Math.sin(spec.yaw),cr=Math.cos(spec.roll??0),sr=Math.sin(spec.roll??0);
  const points=[];let min=Infinity,max=-Infinity;
  const log=woodForms[spec.form].kind==="log",normal=log?terrainNormal(spec.x,spec.z):[0,1,0];
  const transform=([x,y,z])=>{
    const a=x*cr-y*sr,b=x*sr+y*cr,[tx,ty,tz]=tiltVector(a*c+z*s,b,-a*s+z*c,normal);
    return {x:spec.x+tx,y:ty,z:spec.z+tz};
  };
  for(let i=0;i<geo.positions.length;i+=3){
    const p=transform(geo.positions.slice(i,i+3));points.push(p);min=Math.min(min,p.y);max=Math.max(max,p.y);
  }
  const sink=spec.diameter*(woodForms[spec.form].kind==="log"?.07:.045);
  const {lift}=seatTerrain(points,spec.x,spec.z,surface,sink);
  for(const p of points)p.y+=lift;
  const crowns=geo.crowns?.map(({center,...crown})=>{
    const p=transform(center);return {...crown,x:p.x,y:p.y+lift,z:p.z,yaw:crown.yaw+spec.yaw};
  });
  return {...geo,points,height:max-min,...(crowns?{crowns}:{})};
}
