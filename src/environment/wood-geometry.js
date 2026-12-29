import { sampleIndices,ringIndices } from "./streaming/lod.js";
import { seatTerrain,terrainNormal,terrainHeight,tiltVector } from "./terrain.js";
import { randomStream } from "./generation.js";

// Profile data is the tree-family seam: silhouettes, root flare, bark color
// and exposed wood can evolve together without different prop renderers.
export const woodFamilies={
  oak:{bark:"#C9824D",cut:"#F0C28B",inner:"#A9633E",taper:.91,roots:1.0},
  hazel:{bark:"#C29B67",cut:"#F0CDA0",inner:"#A37C50",taper:.86,roots:.82},
  elder:{bark:"#918B80",cut:"#E2D2B1",inner:"#7D7466",taper:.94,roots:.80}
};
export const woodFamily=spec=>woodFamilies[spec.species??spec.family]??woodFamilies[{amber:"oak",honey:"hazel",russet:"elder"}[spec.family]]??woodFamilies.oak;
export const woodForms={
  flared:{kind:"stump",sides:10,roots:3,irregular:.08},
  weathered:{kind:"stump",sides:10,roots:4,irregular:.17},
  hollow:{kind:"log",sides:10,hollow:true,curve:.14,irregular:.13},
  fallen:{kind:"log",sides:10,hollow:false,curve:.07,irregular:.08},
  spreading:{kind:"tree",sides:10,roots:4,irregular:.10,branches:5,spread:.34},
  upright:{kind:"tree",sides:10,roots:3,irregular:.075,branches:4,spread:.25},
  crooked:{kind:"tree",sides:10,roots:4,irregular:.16,branches:4,spread:.32},
  forked:{kind:"tree",sides:10,roots:4,irregular:.10,branches:4,spread:.32},
  leaning:{kind:"tree",sides:10,roots:3,irregular:.12,branches:4,spread:.29}
};
// Growth profiles are design data, not separately authored meshes. Trunk
// proportions and branch counts change with age, rather than scaling clones.
// One species profile with age-specific proportions, not resized copies.
// Crown width and branch reach grow faster than height in mature oak.
export const oakGrowth={
  sapling:{height:[1.05,1.65],width:[.09,.13],roots:[0,1],flare:.16,branches:[1,1],bark:0,crown:.51,reach:.20,taper:.76,bend:.035,sides:8,layers:3},
  young:{height:[2.0,2.9],width:[.13,.18],roots:[1,2],flare:.34,branches:[2,3],bark:0,crown:.57,reach:.27,taper:.68,bend:.052,sides:10,layers:4},
  adolescent:{height:[3.55,5.06],width:[.148,.20],roots:[2,4],flare:.52,branches:[3,4],bark:1,crown:.54,reach:.296,taper:.61,bend:.08,sides:12,layers:4},
  adult:{height:[5.45,7.13],width:[.183,.235],roots:[3,5],flare:.74,branches:[4,5],bark:1,crown:.583,reach:.374,taper:.51,bend:.09,sides:16,layers:5},
  elder:{height:[6.35,8.05],width:[.235,.287],roots:[4,5],flare:.91,branches:[5,6],bark:2,crown:.644,reach:.443,taper:.47,bend:.12,sides:18,layers:5}
};
// Hazel is a coppicing understory tree: a shared low stool and slender
// stems with individual crowns. More stems and width, not simply taller.
export const hazelGrowth={
  sapling:{height:[1.05,1.60],width:[.13,.20],stems:[1,2],spread:.17,crown:.62,bark:0,sides:6,layers:3},
  young:{height:[1.45,2.40],width:[.21,.30],stems:[3,5],spread:.24,crown:.57,bark:0,sides:6,layers:3},
  adolescent:{height:[2.15,3.40],width:[.24,.34],stems:[4,6],spread:.28,crown:.51,bark:0,sides:7,layers:3},
  adult:{height:[2.80,4.25],width:[.27,.35],stems:[5,7],spread:.32,crown:.48,bark:1,sides:7,layers:4},
  elder:{height:[2.65,4.05],width:[.31,.39],stems:[6,8],spread:.38,crown:.49,bark:2,sides:7,layers:4}
};
// Elder is a crooked, open-crowned small tree. Old specimens broaden
// and acquire broken limbs and cavities instead of becoming oak-sized.
export const elderGrowth={
  sapling:{height:[1.10,1.65],width:[.12,.17],roots:[0,1],flare:.13,branches:[1,1],bark:0,crown:.51,reach:.26,taper:.80,bend:.16,sides:8,layers:3},
  young:{height:[1.75,2.60],width:[.15,.21],roots:[1,2],flare:.23,branches:[1,2],bark:0,crown:.49,reach:.33,taper:.70,bend:.18,sides:8,layers:3},
  adolescent:{height:[2.60,3.65],width:[.19,.26],roots:[2,3],flare:.32,branches:[2,3],bark:1,crown:.46,reach:.37,taper:.64,bend:.19,sides:10,layers:3},
  adult:{height:[3.50,4.75],width:[.22,.30],roots:[3,4],flare:.46,branches:[3,4],bark:1,crown:.43,reach:.43,taper:.56,bend:.21,sides:12,layers:4},
  elder:{height:[2.90,4.25],width:[.29,.38],roots:[3,4],flare:.59,branches:[3,4],bark:2,crown:.46,reach:.51,taper:.49,bend:.22,sides:12,layers:4}
};
// One seeded form adjustment for both world-generation paths. Hazel's
// silhouettes deliberately include narrow shoots, a broad spreading fan,
// low ancient stools and irregular clumps with a dominant leader.
export function treeDimensions(species,age,form,random){
  const g=treeSpecies[species].growth[age],hazel=species==="hazel",elder=species==="elder",a=g.height,b=g.width;
  const height=(a[0]+random()*(a[1]-a[0]))*(hazel?({upright:1.12,spreading:.82,leaning:.94,crooked:.86,forked:.94}[form]??1):elder?({upright:1.06,spreading:.86,leaning:.95,crooked:.93,forked:.98}[form]??1):(form==="upright"?1.06:form==="crooked"?.94:1));
  const diameter=height*(b[0]+random()*(b[1]-b[0]))*(hazel?({upright:.83,spreading:1.18,crooked:1.12}[form]??1):elder?({spreading:1.14,upright:.90,crooked:1.05}[form]??1):1);
  return {height,diameter};
}
export const treeSpecies={
  oak:{growth:oakGrowth,foliage:"oak",leaf:"#54A45F",leafColors:["#529571","#589B6C","#64A675","#70AE7B","#589B73"]},
  hazel:{growth:hazelGrowth,foliage:"hazel",leaf:"#9BB64B",leafColors:["#829E55","#8DA65A","#96B060","#A5BA71","#8DA55D"]},
  elder:{growth:elderGrowth,foliage:"elder",leaf:"#529F89",leafColors:["#509181","#579D8A","#64A795","#76B9A2","#579B8C"]}
};
export const treeAges=oakGrowth;
export const treeAge=spec=>{const ages=treeSpecies[spec.species]?.growth??oakGrowth;return ages[spec.age]??ages.adult;};
const add=(a,b)=>a.map((x,i)=>x+b[i]),scale=(a,s)=>a.map(x=>x*s);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>scale(a,1/(Math.hypot(...a)||1));
const average=points=>scale(points.reduce(add,[0,0,0]),1/points.length);
// Three tree-age swatches, original 256px end grain and original
// 256px deadwood bark. Pack all five into a single power-of-two atlas.
export const woodAtlasPanels=[{x:0,width:85},{x:170,width:118},{x:341,width:171},{x:512,width:256},{x:768,width:256},{x:85,width:85},{x:288,width:53}];
const atlasUV=(panel,u,v)=>{
  const {x,width}=woodAtlasPanels[panel];
  return [(x+4+u*(width-10))/1024,(4+v*246)/256];
};
const cutUV=(u,v)=>atlasUV(3,u,v);

// One low-sided loft and cap builder, used for trunk, hollow lining, rims
// and branch stubs. Only surface seams duplicate vertices.
function meshBuilder(barkPanel=4,detail=0,placementOnly=false){
  const sides=n=>ringIndices(n,Math.max(4,Math.ceil(n*[1,.67,.46,.34][detail])));
  const barkUV=(u,v)=>atlasUV(barkPanel,u,v);
  const positions=[],indices=[],uvs=[],surfaces=[],seams=[];
  function vertex(point,uv,surface){
    const i=positions.length/3;positions.push(...point);if(!placementOnly)uvs.push(...uv);surfaces.push(surface);return i;
  }
  function tri(a,b,c,reverse){indices.push(a,reverse?c:b,reverse?b:c);}
  function strip(rows,surface="bark",reverse=false,uv=null,recess=null){
    if(detail){
      const original=rows,n=original[0].length,side=sides(n),levels=sampleIndices(rows.length,Math.max(2,Math.ceil(rows.length*[1,.68,.48,.34][detail])));
      const originalUV=uv;uv=(k,j)=>originalUV?originalUV(levels[k],side[j]):barkUV(side[j]/n,levels[k]/(original.length-1));
      rows=levels.map(k=>side.map(j=>original[k][j]));recess=null;
    }
    const n=rows[0].length,base=positions.length/3;
    for(let k=0;k<rows.length;k++){
      for(let j=0;j<=n;j++)vertex(rows[k][j%n],placementOnly?null:uv?uv(k,j%n):barkUV(j/n,k/(rows.length-1)),surface);
      if(!placementOnly)seams.push([base+k*(n+1),base+k*(n+1)+n]);
    }
    for(let k=0;k<rows.length-1;k++)for(let j=0;j<n;j++){
      const a=base+k*(n+1)+j,b=a+1,c=b+n+1,d=a+n+1;
      if(recess?.row===k&&recess.col===j){
        // An actual inset hollow in the trunk panel: a thick irregular rim
        // around a dark recessed interior. No overlay or transparent decal.
        const corners=[a,b,c,d].map(i=>positions.slice(i*3,i*3+3));
        const at=(u,v)=>add(scale(add(scale(corners[0],1-u),scale(corners[1],u)),1-v),scale(add(scale(corners[3],1-u),scale(corners[2],u)),v));
        const center=at(.5,.5),inward=unit([recess.center[0]-center[0],0,recess.center[2]-center[2]]);
        const perimeter=[[0,0],[.5,0],[1,0],[1,.5],[1,1],[.5,1],[0,1],[0,.5]],outside=[],lip=[],inside=[];
        const UV=(u,v)=>barkUV((j+u)/n,(recess.t0+(recess.t1-recess.t0)*v));
        for(let m=0;m<8;m++){
          const [u,v]=perimeter[m],angle=Math.atan2(v-.5,u-.5),x=.5+.38*Math.cos(angle),y=.5+.40*Math.sin(angle);
          outside.push(vertex(at(u,v),placementOnly?null:UV(u,v),surface));
          const p=at(x,y);
          lip.push(vertex(add(p,scale(inward,recess.depth*.13)),placementOnly?null:UV(x,y),surface));
          inside.push(vertex(add(p,scale(inward,recess.depth)),placementOnly?null:UV(x,y),"inner"));
        }
        const back=vertex(add(center,scale(inward,recess.depth*1.10)),placementOnly?null:UV(.5,.5),"inner");
        for(let m=0;m<8;m++){
          const q=(m+1)%8;
          tri(outside[m],outside[q],lip[q],reverse);tri(outside[m],lip[q],lip[m],reverse);
          tri(lip[m],lip[q],inside[q],reverse);tri(lip[m],inside[q],inside[m],reverse);
          tri(inside[m],inside[q],back,reverse);
        }
      }else{tri(a,b,c,reverse);tri(a,c,d,reverse);}
    }
  }
  function cap(ring,surface="cut",reverse=false){
    if(detail)ring=sides(ring.length).map(i=>ring[i]);
    const center=average(ring),uv=surface==="bark"?()=>barkUV(.41,.5):cutUV,i=vertex(center,placementOnly?null:uv(.5,.5),surface),n=ring.length;
    for(let j=0;j<n;j++){const a=j/n*Math.PI*2;vertex(ring[j],placementOnly?null:uv(.5+.48*Math.cos(a),.5+.48*Math.sin(a)),surface);}
    for(let j=0;j<n;j++)tri(i,i+1+j,i+1+(j+1)%n,reverse);
  }
  function rim(outer,inner,reverse=false){
    const n=outer.length;
    strip([outer,inner],"rim",reverse,(k,j)=>{
      const a=j/n*Math.PI*2,r=k?.38:.49;
      return cutUV(.5+r*Math.cos(a),.5+r*Math.sin(a));
    });
  }
  return {positions,indices,uvs,surfaces,seams,strip,cap,rim,barkUV};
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

export function woodGeometry(spec,detail=0,placementOnly=false){
  const shape=woodForms[spec.form],family=woodFamily(spec),random=randomStream(spec.seed);
  const age=shape.kind==="tree"?treeAge(spec):null;
  const out=meshBuilder(age?(spec.species==="hazel"?5:spec.species==="elder"?6:age.bark):4,detail,placementOnly),n=age?.sides??shape.sides,r=spec.diameter/2,h=spec.height,L=spec.length,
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
  }else if(shape.kind==="tree"&&spec.species==="hazel"){
    const range=(a,b)=>a+random()*(b-a),integer=([a,b])=>Math.floor(range(a,b+1));
    const count=integer(age.stems),ancient=spec.age==="elder",
      wide=spec.form==="spreading"?1.22:spec.form==="upright"?.79:spec.form==="crooked"?1.10:1,
      stoolH=Math.min(.45,h*.16),stoolR=count===1?r*.82:r*.91;
    const stoolRows=[[0,1.02],[stoolH*.32,1.12],[stoolH,.76]].map(([y,w])=>ring([0,y,0],[1,0,0],[0,0,1],radial.map(v=>v*stoolR*w),phase));
    out.strip(stoolRows);out.cap(stoolRows[0],"bark",true);out.cap(stoolRows.at(-1),"bark");
    out.collisionPositions=stoolRows.flat();out.crowns=[];out.stemCount=count;out.forked=count>1;out.hollow=false;
    function stem(a,reach,top,radius,broken=false,offset=0){
      const dx=Math.cos(a),dz=Math.sin(a),curve=range(-.09,.09)*h;
      const levels=[0,.19,.43,.71,1,Math.min(1,(1.65-stoolH*.38)/top)].sort((a,b)=>a-b).filter((v,i,all)=>!i||v-all[i-1]>.008);
      const rows=levels.map(t=>{
        const spread=offset+reach*t**1.22,bend=curve*Math.sin(t*Math.PI);
        const center=[dx*spread-dz*bend,stoolH*.38+top*t,dz*spread+dx*bend];
        return ring(center,[1,0,0],[0,0,1],Array(n).fill(radius*(broken?1-.40*t:Math.max(.09,(1-t)**.69))),phase);
      });
      out.strip(rows);out.cap(rows.at(-1),broken?"cut":"bark");
      out.collisionPositions.push(...rows.filter((_,i)=>stoolH*.38+levels[i]*top<=1.66).flat());
      return average(rows.at(-1));
    }
    const mainRadius=r*(count===1?.85:count<=3?.59:.52);
    for(let i=0;i<count;i++){
      const a=phase+i/count*6.283+range(-.22,.22),reach=h*age.spread*wide*range(.55,1.20),top=h*range(spec.age==="sapling"?.80:spec.form==="upright"?.76:.61,1.04);
      const end=stem(a,reach,top,mainRadius*range(.76,1.25),false,count===1?0:r*.23);
      const width=h*age.crown*wide*range(.86,1.14),height=width*range(.63,.82);
      out.crowns.push({center:add(end,[0,height*.06,0]),width,depth:width*range(.83,1.10),height,yaw:a,layers:age.layers,foliage:"hazel"});
    }
    if(count===1){
      const a=phase+2.2,end=stem(a,h*.20,h*.62,mainRadius*.50);
      const width=h*age.crown*.79;out.crowns.push({center:end,width,depth:width*.85,height:width*.67,yaw:a,layers:age.layers,foliage:"hazel"});
    }
    if(ancient)stem(phase+1.8,r*.85,h*.21,mainRadius*1.32,true,r*.35);
    out.trunkVertices=out.positions.length/3;out.trunkIndices=out.indices.length;
  }else if(shape.kind==="tree"){
    const range=(a,b)=>a+random()*(b-a),integer=([a,b])=>Math.floor(range(a,b+1));
    const older=age.bark>0,elder=age.bark===2,form=spec.form,elderSpecies=spec.species==="elder";
    const bendFactor=elderSpecies?({crooked:1.45,leaning:1.37,forked:1.2,spreading:1.15,upright:1.03}[form]??1.15):form==="crooked"?2.35:form==="leaning"?2.15:form==="forked"?1.18:.62;
    const amount=h*age.bend*bendFactor,heading=range(0,Math.PI*2),dx=Math.cos(heading),dz=Math.sin(heading);
    // The lower stem is nearly upright. S-curves, leans and forks develop
    // above it, keeping the ground footprint honest.
    const center=t=>{
      const bend=elderSpecies?Math.sin(t*Math.PI*1.55)*t**.78:form==="crooked"?Math.sin(t*Math.PI*1.24)*t:form==="leaning"?t*t:Math.sin(t*Math.PI*.63)*t;
      const across=elderSpecies?.30*Math.sin(t*Math.PI*2.10)*t:form==="crooked"?.36*Math.sin(t*Math.PI*2.15)*t:.12*Math.sin(t*Math.PI)*t;
      return [amount*(dx*bend-dz*across),h*t,amount*(dz*bend+dx*across)];
    };
    const count=integer(age.roots),rootPhase=range(0,Math.PI*2);
    const buttresses=Array.from({length:count},(_,i)=>({angle:rootPhase+i/count*Math.PI*2+range(-.26,.26),length:age.flare*family.roots*range(.63,1.28),width:range(.66,.93)}));
    const swellAngle=range(0,Math.PI*2),swellAt=range(.24,.49);
    const rootBlend=(angle)=>buttresses.reduce((sum,b)=>{
      const d=Math.abs(Math.atan2(Math.sin(angle-b.angle),Math.cos(angle-b.angle)))/b.width;
      // A broader rounded toe, not a sharp spike: blend from the flat
      // middle of the buttress into the neighboring trunk wall.
      const weight=Math.max(0,Math.min(1,1-(d-.17)/.83));
      return sum+b.length*weight*weight*(3-2*weight);
    },0);
    const rootHeight=Math.min(older?.92:.32,h*.18,r*.98),baseY=[0,rootHeight*.12,rootHeight*.42,rootHeight,rootHeight*1.6];
    const topFork=elderSpecies?older&&form==="forked":(older&&form==="forked")||(elder&&random()<.52);
    const forkAt=topFork?(elderSpecies?range(.30,.45):range(.47,.62)):1;
    const levels=[...baseY.map(y=>y/h),.20,.33,.47,.62,.76,.88,1,Math.min(.92,1.65/h),forkAt].filter(t=>t<=1).sort((a,b)=>a-b)
      .filter((t,i,all)=>i===0||t-all[i-1]>.009);
    const taper=t=>Math.max(.035,(1-t)**age.taper*(.91+.09*family.taper))*(topFork&&t>forkAt?.86:1);
    const rows=levels.map(t=>{
      const rootWeight=Math.max(0,1-t*h/(rootHeight*1.60||1))**1.25;
      const lower=1+.095*rootWeight;
      const rr=radial.map((v,j)=>{
        const angle=j/n*Math.PI*2+phase;
        const lobe=rootBlend(angle)*rootWeight;
        const knot=older&&Math.abs(t-swellAt)<.11?.14*Math.exp(-((Math.atan2(Math.sin(angle-swellAngle),Math.cos(angle-swellAngle))/.55)**2))*(1-Math.abs(t-swellAt)/.11):0;
        return r*v*(taper(t)*lower+lobe+knot);
      });
      return ring(center(t),[1,0,0],[0,0,1],rr,phase);
    });
    const hollow=elder&&(elderSpecies||random()<.62),cutRow=levels.findIndex((t,i)=>t*h>.43&&levels[i+1]!==undefined&&levels[i+1]*h>t*h+.25);
    const hole=hollow&&cutRow>=0?{row:cutRow,col:Math.floor(random()*n),center:center(levels[cutRow]),depth:r*.40,t0:levels[cutRow],t1:levels[cutRow+1]}:null;
    out.strip(rows,"bark",false,(k,j)=>out.barkUV(j/n,levels[k]),hole);
    out.cap(rows[0],"bark",true);out.cap(rows.at(-1),"bark");
    // Bound movement using only the trunk/root cross sections at body
    // height, not the projected canopy or dramatic upper bend.
    out.collisionPositions=rows.filter((_,i)=>levels[i]*h<=1.66+1e-7).flat();
    out.trunkVertices=out.positions.length/3;out.trunkIndices=out.indices.length;
    out.crowns=[];out.forked=topFork;out.hollow=!!hole;
    // Only placement geometry needs these tiny real-contact facts. LOD
    // mesh rebuilds neither retain nor regenerate wildlife surfaces.
    if(!detail&&!treePlacementFacts(spec)){
      out.birdPerches=[];out.birdLimbs=[];
      for(let i=1;i<rows.length;i++){
        const a=average(rows[i-1]),b=average(rows[i]),radius=Math.max(...[rows[i-1],rows[i]].flatMap((row,j)=>row.map(p=>Math.hypot(p[0]-(j?b:a)[0],p[2]-(j?b:a)[2]))));
        out.birdLimbs.push({a,b,radius,limb:-1});
      }
    }

    const branchPhase=range(0,Math.PI*2),branchCount=integer(age.branches);
    function limb(base,mid,end,radius,sides=6,broken=false){
      const axis=unit(end.map((v,i)=>v-base[i])),u=unit(cross([0,1,0],axis)),v=cross(u,axis);
      const profile=elderSpecies?[[base,1],[mid,.81],[add(mid,scale(end.map((q,i)=>q-mid[i]),.60)),.49],[end,broken?.50:.10]]:[[base,1],[mid,.65],[end,broken?.50:.075]];
      const sections=profile.map(([p,f])=>ring(p,u,v,Array(sides).fill(radius*f),phase));
      if(out.birdPerches){
        const limb=out.birdLimbs.length;
        for(let i=1;i<profile.length;i++)out.birdLimbs.push({a:profile[i-1][0],b:profile[i][0],radius:radius*Math.max(profile[i-1][1],profile[i][1]),limb});
        // A vertex on the actual broad ridge of the branch, interpolated
        // between rings, not its centreline or the canopy billboard.
        const a=profile[0][0],b=profile[1][0],dx=b[0]-a[0],dz=b[2]-a[2],run=Math.hypot(dx,dz);
        if(!broken&&run>.32&&Math.abs(b[1]-a[1])/run<1.05&&radius*profile[1][1]>.035){
          const t=.88,top=sections[0].map((p,j)=>p.map((q,k)=>q+(sections[1][j][k]-q)*t)).reduce((p,q)=>p[1]>=q[1]?p:q);
          out.birdPerches.push({point:top,a,b,radius:radius*profile[1][1],limb});
        }
      }
      // Lower solid elder limbs participate in the same trunk envelope.
      // Thin twig tips and high branches do not create invisible blockers.
      // Compute from the full profile before LOD removes a cut stub.
      if(elderSpecies)for(let i=0;i<sections.length;i++){
        if(radius*profile[i][1]>=.075)out.collisionPositions.push(...sections[i].filter(p=>p[1]<=1.50));
      }
      if(detail>=3&&broken)return;
      out.strip(sections);out.cap(sections.at(-1),broken?"cut":"bark");
    }
    function crown(p,width,a,ratio=1){
      const center=add(p,[0,width*(elderSpecies?.035:.085),0]),height=width*(elderSpecies?range(.31,.43):range(.40,.53))*ratio;
      out.crowns.push({center,width,depth:width*(elderSpecies?range(.74,1.00):range(.80,1.22)),height,yaw:a,
        layers:age.layers,foliage:(treeSpecies[spec.species]??treeSpecies.oak).foliage});
    }
    for(let i=0;i<branchCount;i++){
      // Elder forks and branches originate much lower than oak. Older
      // trees show a broad low Y; the outer limbs arc upwards to maintain
      // a walkable opening beneath their outer crowns.
      const low=elderSpecies?older?Math.min(.39,Math.max(.25,.96/h)):.33:older?Math.max(elder?.31:.36,1.77/h):.48;
      const t=low+(branchCount===1?0:i*((elderSpecies?.69:.76)-low)/(branchCount-1))+range(-.025,.025);
      const a=branchPhase+i*2.40+range(-.32,.32),wide=form==="spreading"?1.12:form==="upright"?.86:1;
      const reach=h*age.reach*wide*range(.74,1.04)*(1-.25*i/Math.max(1,branchCount-1));
      const base=center(t),rise=elderSpecies?Math.max(h*range(.17,.25),older?1.66-base[1]:h*.17):h*range(.15,.26),
        mid=add(base,[Math.cos(a)*reach*(elderSpecies?.44:.49),rise*(elderSpecies?.55:.27),Math.sin(a)*reach*(elderSpecies?.44:.49)]);
      const end=add(base,[Math.cos(a)*reach,rise,Math.sin(a)*reach]),radius=r*(elderSpecies?range(.49,.65):range(.38,.50))*(1-.27*i/Math.max(1,branchCount-1));
      const width=h*age.crown*wide*range(.88,1.12)*(1-.12*i/Math.max(1,branchCount-1));
      const broken=elder&&!elderSpecies&&i===0&&random()<.55;
      limb(base,mid,mid.map((v,k)=>v+(end[k]-v)*(broken?.25:elderSpecies?.98:.91)),radius,6,broken);
      if(!broken)crown(end,width,a,form==="upright"?1.10:form==="spreading"?.87:1);
    }
    if(topFork){
      const base=center(forkAt),a=branchPhase+1.2,reach=h*range(.22,.32),rise=h*range(.31,.42);
      const mid=add(base,[Math.cos(a)*reach*.52,rise*.46,Math.sin(a)*reach*.52]),end=add(base,[Math.cos(a)*reach,rise,Math.sin(a)*reach]);
      limb(base,mid,end,r*.63,8);
      crown(end,h*age.crown*1.04,a);
      // A second small, off-axis bunch helps forked crowns read as two
      // distinct leaders instead of a uniformly round canopy.
      crown(mid,h*age.crown*.69,a+.6);
    }
    if(older&&(elderSpecies&&elder||random()<.55)){
      const a=branchPhase+range(0,6.28),base=center(range(.22,.46)),len=r*range(.44,.98);
      const end=add(base,[Math.cos(a)*len,len*.48,Math.sin(a)*len]),mid=add(base,scale(end.map((v,i)=>v-base[i]),.61));
      limb(base,mid,end,r*.27,6,true);
    }
    const width=h*age.crown*(form==="upright"?.94:form==="spreading"?1.12:1);
    crown(center(1),width,branchPhase,form==="upright"?1.08:1);
    if(elderSpecies){
      if(elder&&out.crowns.length<8){
        const a=branchPhase+2.1,base=center(.11),end=add(base,[Math.cos(a)*r*.95,Math.max(.48,h*.20),Math.sin(a)*r*.95]),
          mid=add(base,scale(end.map((v,i)=>v-base[i]),.51));
        limb(base,mid,end,r*.18,5);crown(end,h*.24,a,.95);
      }
      out.trunkVertices=out.positions.length/3;out.trunkIndices=out.indices.length;
      // Display only: one seeded reproductive phase per tree. A few
      // selected crowns bear flowers OR a small berry umbel, not both.
      // No harvesting or simulation identities for these decorations.
      const seasonal=randomStream(Math.imul(spec.seed^0x7196a,2654435761)>>>0),mature=spec.age==="adult"||elder;
      const roll=seasonal(),phase=roll<.47?"flowers":roll<.72&&mature?"elderberries":null;
      if(phase&&(mature||spec.age==="adolescent"&&roll<.29)){
        const candidates=out.crowns.map((p,i)=>({i,y:p.center[1]})).sort((a,b)=>b.y-a.y).slice(0,3);
        const selected=candidates.splice(Math.floor(seasonal()*candidates.length),1)[0];
        if(selected)out.crowns[selected.i].decoration=phase;
        if(mature&&phase==="flowers"&&seasonal()<.25&&candidates.length)out.crowns[candidates[0].i].decoration=phase;
      }
    }
  }else{
    const curve=(random()<.5?-1:1)*L*(spec.bridge?.012:shape.curve),taper=spec.bridge?.94:.74+random()*.15;
    const rows=Array.from({length:5},(_,k)=>{
      const t=k/4,center=[curve*Math.sin(t*Math.PI*.86),r*.12*Math.sin(t*Math.PI),L*(t-.5)];
      const row=ring(center,[1,0,0],[0,-1,0],radii(1+(taper-1)*t),spec.bridge?Math.PI*1.5-Math.PI/n:phase,[0,0,1],
        k===0||k===4?rough.map(x=>x*(k===0?-1:1)):null);
      // A broad weathered crown, not a cylindrical tightrope. Real mesh
      // triangles remain the only footing, even during network prediction.
      if(spec.bridge)for(const p of row)p[1]=Math.min(p[1],center[1]+r*.71);
      return row;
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
      const c=average(rows[Math.round(t*4)]);
      // Keep the crown clear in the final rolled frame, not just model space.
      const roll=spec.roll??0,cr=Math.cos(roll),sr=Math.sin(roll);
      const unroll=([x,y,z])=>[x*cr+y*sr,-x*sr+y*cr,z];
      const axis=unroll(unit([sign*.96,-.07,.24]));
      const u=unit(cross(unroll([0,1,0]),axis)),v=cross(u,axis);
      const base=add(c,scale(axis,r*.72)),radius=r*width;
      const sections=[[0,1],[length*.55,.81],[length,.53]].map(([along,factor])=>
        ring(add(base,scale(axis,along)),u,v,Array(6).fill(radius*factor),phase));
      out.strip(sections);out.cap(sections.at(-1));
    }
    if(!spec.bridge)branch(.43,curve<0?1:-1,r*(1.0+random()*.45),.45);
    if(!spec.bridge&&shape.hollow)branch(.75,curve<0?-1:1,r*.31,.35);
  }
  return out;
}

// Layout uses the identical authored shape without generating texture
// coordinates or seam metadata that only the renderer will ever read.
export const woodPlacementGeometry=spec=>woodGeometry(spec,0,true);
export const placedWoodFacts=(spec,surface=0,geo=woodPlacementGeometry(spec))=>placedWood(spec,surface,geo);

// Grounding is derived from the actual lowest vertex. The renderer and the
// motor's projected footprint both consume these same posed vertices.
export function placedWood(spec,surface=0,geo=woodGeometry(spec),baseLift=null){
  const c=Math.cos(spec.yaw),s=Math.sin(spec.yaw),cr=Math.cos(spec.roll??0),sr=Math.sin(spec.roll??0);
  const points=[];let min=Infinity,max=-Infinity;
  const log=woodForms[spec.form].kind==="log",tree=woodForms[spec.form].kind==="tree",normal=log?terrainNormal(spec.x,spec.z):[0,1,0];
  const endSlope=spec.bridge?(terrainHeight(spec.x+s*spec.length*.48,spec.z+c*spec.length*.48)-terrainHeight(spec.x-s*spec.length*.48,spec.z-c*spec.length*.48))/(spec.length*.96):0;
  const bridgeNormal=[-s*endSlope,1,-c*endSlope].map(v=>v/Math.hypot(1,endSlope));
  const baseTerrain=tree?terrainHeight(spec.x,spec.z):0;
  const transform=([x,y,z])=>{
    const a=x*cr-y*sr,b=x*sr+y*cr,[tx,ty,tz]=tiltVector(a*c+z*s,b,-a*s+z*c,spec.bridge?bridgeNormal:normal);
    const wx=spec.x+tx,wz=spec.z+tz;
    // Let the continuous root base conform to local ground while leaving
    // the upper trunk upright. No hovering toes on a sloping hillside.
    const rootWeight=tree?Math.max(0,1-y/Math.max(.16,spec.diameter*.72))**2:0;
    return {x:wx,y:ty+(rootWeight>0?rootWeight*(terrainHeight(wx,wz)-baseTerrain):0),z:wz};
  };
  for(let i=0;i<geo.positions.length;i+=3){
    const p=transform(geo.positions.slice(i,i+3));points.push(p);min=Math.min(min,p.y);max=Math.max(max,p.y);
  }
  const sink=spec.diameter*(spec.bridge?.49:woodForms[spec.form].kind==="log"?.07:.045);
  const lift=baseLift??seatTerrain(points,spec.x,spec.z,surface,sink).lift;
  for(const p of points)p.y+=lift;
  const windTree=tree?{x:spec.x,z:spec.z,base:lift,height:spec.height,diameter:spec.diameter}:null;
  const crowns=geo.crowns?.map(({center,...crown})=>{
    const p=transform(center);return {...crown,x:p.x,y:p.y+lift,z:p.z,yaw:crown.yaw+spec.yaw,windTree};
  });
  const worldPoint=p=>{const q=transform(p);q.y+=lift;return q;};
  const birdPerches=geo.birdPerches?.map(p=>({...p,point:worldPoint(p.point),a:worldPoint(p.a),b:worldPoint(p.b)}));
  const birdLimbs=geo.birdLimbs?.map(p=>({...p,a:worldPoint(p.a),b:worldPoint(p.b)}));
  const collisionPoints=geo.collisionPositions?.map(p=>{const q=transform(p);q.y+=lift;return q;});
  return {...geo,points,height:max-min,groundLift:lift,...(crowns?{crowns,collisionPoints,windTree,birdPerches,birdLimbs}:{})};
}


// Generation already poses each accepted tree to establish its collision and
// crowns. Keep just the immutable grounding/footprint facts (not vertex arrays).
// A cloned or independently authored spec simply falls back to the normal pose.
const treeFacts=new WeakMap();
export function rememberTreeFacts(spec,geo){
  if(woodForms[spec.form].kind!=="tree")return;
  treeFacts.set(spec,{groundLift:geo.groundLift,height:geo.height,
    spread:Math.max(...geo.crowns.map(c=>Math.hypot(c.x-spec.x,c.z-spec.z)+c.width*.45)),birdPerches:geo.birdPerches??[],birdLimbs:geo.birdLimbs??[],windTree:geo.windTree});
}
export const treePlacementFacts=spec=>treeFacts.get(spec);
