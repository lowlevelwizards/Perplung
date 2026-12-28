import { randomStream,footprintIndex } from "./generation.js";
import { terrainExtent,dirtMaskSize,dirtMaskForLayout,rockMask,terrainHeight,terrainNormal,terrainSlope,reliefAt,dirtCoverage,clearOfWater,clearOfTrails,tiltVector } from "./terrain.js";
import {landforms,bermPaintProfile,regionalRelief} from "./terrain-relief.js";
import { rockGeometry } from "./rock-geometry.js";
import { woodFamilies } from "./wood-geometry.js";
import { rgb } from "./surface-pigment.js";
import { nearbyHulls,around } from "../game/spatial.js";

// Hand-composed, periodic rock painting. Big planes read first, a few
// fractured shelf edges and crevices read second. The same tile wraps
// across the world; no scattered random line/speckle shader.
export function paintCliff(ctx,size=512){
  ctx.save();ctx.scale(size/512,size/512);
  ctx.fillStyle="#99978A";ctx.fillRect(0,0,512,512);
  function periodic(points,draw){
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    for(const dx of [-512,0,512])for(const dy of [-512,0,512])
      if(maxX+dx>=0&&minX+dx<=512&&maxY+dy>=0&&minY+dy<=512)draw(points.map(([x,y])=>[x+dx,y+dy]));
  }
  function plane(points,color,alpha=1,soft=0){
    ctx.fillStyle=color;ctx.globalAlpha=alpha;
    periodic(points,p=>{
      ctx.beginPath();
      if(!soft){ctx.moveTo(...p[0]);for(const q of p.slice(1))ctx.lineTo(...q);}
      else{
        const blend=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
        ctx.moveTo(...blend(p.at(-1),p[0],1-soft));
        for(let i=0;i<p.length;i++){const q=p[i],next=p[(i+1)%p.length];ctx.quadraticCurveTo(...q,...blend(q,next,soft));ctx.lineTo(...blend(q,next,1-soft));}
      }
      ctx.closePath();ctx.fill();
    });
    ctx.globalAlpha=1;
  }
  // Interlocking quiet planes: some warm, some slate, broad shapes rather
  // than mottled circular blobs. Off-tile edges wrap before baking.
  const planes=[
    [[[-54,-15],[98,-28],[169,13],[154,65],[71,102],[-45,83]],"#ACA696"],
    [[[115,-24],[260,-26],[344,36],[307,96],[219,110],[152,65]],"#8B908B"],
    [[[302,-6],[485,-33],[551,35],[553,116],[440,146],[351,96]],"#A8A394"],
    [[[-36,109],[88,83],[168,111],[154,182],[87,214],[-43,181]],"#91958B"],
    [[[154,102],[288,86],[343,143],[310,216],[220,247],[135,181]],"#B0A696"],
    [[[336,126],[438,127],[531,104],[548,202],[477,233],[363,204]],"#8E938F"],
    [[[-56,207],[85,203],[162,248],[129,322],[10,353],[-57,299]],"#AAA392"],
    [[[148,235],[262,225],[339,263],[301,330],[202,352],[131,314]],"#8C918D"],
    [[[323,229],[433,217],[551,250],[540,330],[455,372],[364,331]],"#ABA392"],
    [[[18,342],[145,323],[188,391],[155,469],[44,489],[-38,447]],"#8D938D"],
    [[[173,355],[290,328],[375,378],[345,469],[240,512],[155,468]],"#ADA594"],
    [[[376,360],[466,346],[551,384],[552,475],[466,515],[357,471]],"#91958B"]
  ];
  for(const [p,color] of planes)plane(p,color,.73,.15);
  // Each outcrop has a light weathered upper lip, a broad coherent face
  // and an interrupted cooler underside. Tapered ends avoid ruler stripes.
  const shelves=[
    [[[-66,60],[17,54],[66,59],[108,51],[183,55],[210,69]],[14,30,31,24,21,4]],
    [[[258,109],[300,101],[348,104],[388,94],[456,90],[520,96],[564,112]],[2,15,26,25,20,14,1]],
    [[[37,179],[84,169],[123,171],[164,158],[207,155],[253,161],[274,172]],[1,14,24,27,18,13,1]],
    [[[-45,276],[13,265],[67,267],[103,259],[146,263],[188,278]],[5,23,28,26,16,1]],
    [[[226,250],[271,244],[314,250],[350,236],[394,231],[450,239]],[1,12,20,29,19,1]],
    [[[68,365],[108,351],[165,347],[205,354],[248,342],[288,345],[335,361]],[2,17,25,32,22,16,1]],
    [[[362,418],[409,411],[448,400],[487,405],[538,399],[578,413]],[1,19,25,25,18,3]],
    [[[-42,474],[31,468],[86,475],[133,461],[166,455],[205,467]],[4,14,22,18,12,1]]
  ];
  for(const [i,[ridge,depth]] of shelves.entries()){
    const top=ridge.map(([x,y],j)=>[x,y-depth[j]*.22]),middle=ridge.map(([x,y],j)=>[x,y+depth[j]*.26]),
      bottom=ridge.map(([x,y],j)=>[x+(j%2?3:-2),y+depth[j]]);
    plane([...top,...bottom.slice().reverse()],i%3===0?"#A6A18F":"#A29E90",.95,.13);
    plane([...top,...middle.slice().reverse()],"#BCB29D",.90,.13);
    plane([...middle,...bottom.slice().reverse()],i%2?"#858A85":"#818683",.82,.13);
    // A short warm brushstroke hugs some ledges, never outlining all.
    const j=1+(i%2),p=top.slice(j,j+3);
    plane([...p,...p.map(([x,y],k)=>[x,y+(k===1?6:1)]).reverse()],"#CBC0A8",.62,.2);
  }
  // A handful of joints actually meet shelf lips, with chipped wedges
  // instead of unrelated little scribbles or uniform outlines.
  const joints=[
    [[183,55],[183,84],[171,107],[176,137],[162,158]],
    [[388,94],[383,132],[398,155],[379,184]],
    [[123,171],[136,198],[123,219],[146,263]],
    [[314,250],[316,278],[299,303],[311,336]],
    [[165,347],[158,383],[179,410],[176,439],[166,455]],
    [[448,400],[443,431],[456,450],[446,482]]
  ];
  for(const [i,p] of joints.entries()){
    const q=p.map(([x,y],j)=>[x+([1,5,3,4,0][j]??1),y+1]);
    plane([...p,...q.reverse()],"#676F6C",.80,.12);
    if(i%2===0){const [x,y]=p[2];plane([[x,y],[x-15,y+5],[x-23,y+23],[x-11,y+9]],"#747C75",.75,.12);}
  }
  // Sparse paired brush flecks are clusters, not evenly distributed noise.
  const spots=[[35,29],[49,34],[87,129],[97,134],[240,40],[250,48],[284,191],[295,187],[455,162],[466,166],[18,233],[31,238],[112,296],[121,300],[198,293],[213,297],[384,288],[396,294],[466,339],[479,342],[51,405],[59,414],[257,422],[270,429],[339,464],[352,470]];
  for(const [i,[x,y]] of spots.entries()){
    const r=i%2?3:6,w=i%3?1.3:1.9;
    plane([[x-r*w,y],[x-r*.4,y-r*.6],[x+r*w,y-r*.36],[x+r*.55,y+r*.5],[x-r*.45,y+r*.62]],i%4<2?"#C2B9A4":"#7E8983",.65,.24);
  }
  ctx.restore();
}

// Join only thin isolated grassy ribbons within exposed landforms. The
// original footprint and gameplay surface remain untouched. Directional
// run filling reads immutable input (no recursive expansion); it cannot
// paint across broad meadow, water, or a flat valley bottom.
export function continuousReliefPaint(layout){
  const coverage=dirtMaskForLayout(layout),base=dirtMaskForLayout(layout,false),stone=rockMask;
  const size=dirtMaskSize,n=size/2,step=terrainExtent*2/n,maxSpan=Math.floor(1.85/step),strong=150;
  // The bridge mask is intentionally coarse; its low-frequency transitions
  // avoid angular scanline artifacts and reduce one-time work fourfold.
  const soil=new Uint8Array(n*n),mineral=new Uint8Array(n*n),fill=new Uint8Array(n*n),stoneFill=new Uint8Array(n*n);
  for(let z=0;z<n;z++)for(let x=0;x<n;x++){
    const i=z*2*size+x*2,j=z*n+x;
    soil[j]=(coverage[i]+coverage[i+1]+coverage[i+size]+coverage[i+size+1])*.25;
    mineral[j]=(stone[i]+stone[i+1]+stone[i+size]+stone[i+size+1])*.25;
  }
  const world=(i,j)=>[(i+.5)*step-terrainExtent,(j+.5)*step-terrainExtent];
  function scan(i,j,dx,dz){
    let prev=-1,px=0,pz=0,kstep=0,axis=Math.hypot(dx,dz);
    while(i>=0&&j>=0&&i<n&&j<n){
      const k=j*n+i;
      if(soil[k]>=strong){
        const gap=kstep-prev-1,pk=pz*n+px;
        if(prev>=0&&gap>=1&&gap*axis<=maxSpan){
          const a=world(px,pz),b=world(i,j),m=world(px+dx*(gap+1)*.5,pz+dz*(gap+1)*.5);
          if(Math.abs(reliefAt(...a))>.12&&Math.abs(reliefAt(...b))>.12&&Math.abs(reliefAt(...m))>.14){
            const ha=terrainHeight(...a),hb=terrainHeight(...b),hm=terrainHeight(...m);
            // Both lips must be true eroded slope, not a trail painted
            // beside a meadow. Protect the low points of actual gullies.
            if(hm>=Math.min(ha,hb)-.10&&hm<=Math.max(ha,hb)+.045&&
               (mineral[pk]>18||Math.hypot(...terrainSlope(...a))>.31)&&
               (mineral[k]>18||Math.hypot(...terrainSlope(...b))>.31)){
              const tone=Math.min(245,Math.max(225,Math.min(soil[k],soil[pk]))),rockTone=Math.round(Math.min(mineral[k],mineral[pk])*.76);
              for(let t=1;t<=gap;t++){
                const idx=(pz+dz*t)*n+px+dx*t;
                fill[idx]=Math.max(fill[idx],tone-soil[idx]);stoneFill[idx]=Math.max(stoneFill[idx],rockTone-mineral[idx]);
              }
            }
          }
        }
        prev=kstep;px=i;pz=j;
      }
      i+=dx;j+=dz;kstep++;
    }
  }
  for(let k=0;k<n;k++){
    scan(0,k,1,0);scan(k,0,0,1);scan(k,0,1,1);scan(k,0,-1,1);
    if(k){scan(0,k,1,1);scan(n-1,k,-1,1);}
  }
  // Apply a compact separable kernel to the bridge contribution only.
  // The original texture's campsite/path borders are not blurred.
  function soften(input){
    const temp=new Float32Array(n*n),out=new Float32Array(n*n),weights=[1,2,3,2,1];
    for(let z=0;z<n;z++)for(let x=0;x<n;x++){
      let s=0;for(let d=-2;d<=2;d++)if(x+d>=0&&x+d<n)s+=input[z*n+x+d]*weights[d+2];temp[z*n+x]=s/9;
    }
    for(let z=0;z<n;z++)for(let x=0;x<n;x++){
      let s=0;for(let d=-2;d<=2;d++)if(z+d>=0&&z+d<n)s+=temp[(z+d)*n+x]*weights[d+2];out[z*n+x]=s/9;
    }
    return out;
  }
  const added=soften(fill),addedStone=soften(stoneFill),dirt=coverage.slice(),rock=stone.slice();
  // Iterate coarse interpolation quads. Empty quads skip four fine
  // pixels at once, and each occupied quad checks terrain only once.
  for(let j=-1;j<n;j++)for(let i=-1;i<n;i++){
    const x0=Math.max(0,i),x1=Math.min(n-1,i+1),z0=Math.max(0,j),z1=Math.min(n-1,j+1),
      a=z0*n+x0,b=z0*n+x1,c=z1*n+x0,d=z1*n+x1;
    if(Math.max(added[a],added[b],added[c],added[d])<1)continue;
    const p=[(i+1)*step-terrainExtent,(j+1)*step-terrainExtent],
      influence=Math.min(1,Math.max(0,(Math.abs(reliefAt(...p))-.08)/.14));
    if(influence<=0||!clearOfWater(...p,step*.68))continue;
    for(let v=0;v<2;v++)for(let u=0;u<2;u++){
      const x=i*2+1+u,z=j*2+1+v;if(x<0||x>=size||z<0||z>=size)continue;
      const fx=.25+.5*u,fz=.25+.5*v,k=z*size+x;
      const value=(added[a]*(1-fx)+added[b]*fx)*(1-fz)+(added[c]*(1-fx)+added[d]*fx)*fz;
      if(value<1)continue;
      dirt[k]=Math.min(255,Math.round(coverage[k]+value*1.9*influence));
      const rv=(addedStone[a]*(1-fx)+addedStone[b]*fx)*(1-fz)+(addedStone[c]*(1-fx)+addedStone[d]*fx)*fz;
      rock[k]=Math.min(dirt[k],Math.round(stone[k]+rv*1.5*influence));
    }
  }
  // Explicit authored berm cross-section owns both positive and negative
  // relief, including the saddle where the signed height is zero. The
  // generic gap correction must not fill turf on crests or leave grass in
  // the cut. Paint only within the feature's existing bounding rectangle.
  const fineStep=step*.5,toIndex=x=>Math.max(0,Math.min(size-1,Math.floor((x+terrainExtent)/fineStep)));
  for(const f of landforms.filter(f=>f.kind==="berm")){
    for(let z=toIndex(f.z-f.radius);z<=toIndex(f.z+f.radius);z++)for(let x=toIndex(f.x-f.radius);x<=toIndex(f.x+f.radius);x++){
      const wx=(x+.5)*fineStep-terrainExtent,wz=(z+.5)*fineStep-terrainExtent,profile=bermPaintProfile(f,wx,wz);
      if(!profile||profile.weight<.001)continue;
      // A small berm can run into the base of the tall regional shelf.
      // Never stamp its turf cap vertically up that unrelated cliff.
      const independent=Math.max(0,Math.min(1,(.65-Math.abs(regionalRelief(wx,wz)))/.47));
      if(!independent)continue;
      // Local landforms yield to paths. Do not paint a hypothetical berm
      // if the height field removed it completely under a trail.
      const h=Math.max(Math.abs(reliefAt(wx,wz)),Math.abs(reliefAt(wx+.45,wz)),Math.abs(reliefAt(wx-.45,wz)),Math.abs(reliefAt(wx,wz+.45)),Math.abs(reliefAt(wx,wz-.45)));
      const weight=profile.weight*independent*Math.min(1,Math.max(0,(h-.04)/.12));
      if(!weight)continue;
      const k=z*size+x,[sx,sz]=terrainSlope(wx,wz),grade=Math.hypot(sx,sz),
        soil=Math.round(profile.soil*255),mineral=Math.round(soil*Math.min(.92,Math.max(.08,(grade-.22)*1.38)));
      dirt[k]=Math.max(base[k],Math.round(dirt[k]+(soil-dirt[k])*weight));
      rock[k]=Math.min(dirt[k],Math.round(rock[k]+(mineral-rock[k])*weight));
    }
  }
  return {dirt,rock};
}
export function createCliffTexture(scene){
  const B=BABYLON,texture=new B.DynamicTexture("painted exposed rock",512,scene,true,B.Texture.TRILINEAR_SAMPLINGMODE);
  paintCliff(texture.getContext());texture.update();texture.wrapU=texture.wrapV=B.Texture.WRAP_ADDRESSMODE;texture.anisotropicFilteringLevel=4;
  return texture;
}
const downhill=(x,z)=>{
  const [dx,dz]=terrainSlope(x,z),grade=Math.hypot(dx,dz);
  return {x:-dx/(grade||1),z:-dz/(grade||1),grade};
};
// Visual-only deterministic scatter. Use real terrain gradients and masks;
// surfaces, collisions, routes, world items and save data remain unchanged.
export function reliefDetails(layout,mask,cells){
  const rng=randomStream((layout.seed^0x2ca15e)>>>0),range=(a,b)=>a+(b-a)*rng(),
    roots=[],rocks=[],grass=[],used=footprintIndex([]),
    grassIndex=footprintIndex(layout.grass.tufts.filter(t=>t.rootY==null).map(t=>[t.x,t.z,.12])),
    props=layout.solidHulls;
  const clear=(x,z,r)=>clearOfWater(x,z,r)&&clearOfTrails(x,z,r)&&!nearbyHulls(props,around(x,z,r)).some(h=>Math.hypot(h.x-x,h.z-z)<h.radius+r*.7);
  const enoughSpace=(x,z,r)=>!used.near(x,z,r).some(([a,b,rr])=>Math.hypot(a-x,b-z)<r+rr);
  const cover=(x,z)=>dirtCoverage(x,z,mask);
  for(let iz=-terrainExtent+1;iz<terrainExtent-1;iz+=1.2)for(let ix=-terrainExtent+1;ix<terrainExtent-1;ix+=1.2){
    const x=ix+range(-.36,.36),z=iz+range(-.36,.36);
    if(Math.abs(reliefAt(x,z))<.17)continue;
    const down=downhill(x,z),grade=down.grade,soil=cover(x,z);
    if(grade<.22||!clear(x,z,.15))continue;
    // Rock chips emerge from exposed soil and stone, rather than floating
    // on a flat meadow. Keep these small and partly buried, not footholds.
    if(soil>.62&&grade>.55&&rng()<.25&&enoughSpace(x,z,.34)){
      const size=range(.22,.52),color=["#92958E","#ABA08C","#818886","#B4A694"][Math.floor(rng()*4)];
      rocks.push({x,z,size,depth:range(.70,1.25),height:range(.50,.80),yaw:range(0,Math.PI*2),color,shape:rng()<.56?"fractured":"irregular"});
      used.reserve([x,z,.25]);continue;
    }
    // A grass-to-dirt transition with a genuine descending face below.
    // A short scan toward the upper bank finds the rooted edge.
    if(grade<.40||soil<.32||rng()>.68)continue;
    let lip=null;
    for(const back of [.20,.42,.65,.88,1.12]){
      const a=x-down.x*back,b=z-down.z*back,d=downhill(a,b);
      if(cover(a,b)<.48&&d.grade<.85&&terrainHeight(a,b)-terrainHeight(x+down.x*.35,z+down.z*.35)>.40&&clear(a,b,.18)){
        lip={x:a,z:b,...{dx:down.x,dz:down.z}};break;
      }
    }
    if(!lip||!enoughSpace(lip.x,lip.z,.48))continue;
    used.reserve([lip.x,lip.z,.40]);
    const {dx,dz}=lip;
    // Irregular little fringes at the actual green lip. Reuse the existing
    // atlas, wind, interaction, culling and regional grass batches.
    const count=2+Math.floor(rng()*2);
    for(let i=0;i<count;i++){
      const across=(i-(count-1)*.5)*.17+range(-.07,.07),forward=range(-.20,.10),a=lip.x+dz*across+dx*forward,b=lip.z-dx*across+dz*forward;
      if(cover(a,b)>.63||!clear(a,b,.10)||grassIndex.near(a,b,.13).some(([gx,gz])=>Math.hypot(gx-a,gz-b)<.15))continue;
      const height=range(.24,.41),width=height*range(1.12,1.45),tone=range(.94,1.09);
      grass.push({x:a,z:b,height,width,bend:range(-.065,.065),lean:range(-.045,.045),cell:cells[Math.floor(rng()*cells.length)],color:[tone,tone*1.01,tone*.96,1],habitat:"reliefLip"});
      grassIndex.reserve([a,b,.12]);
    }
    // Only expose major roots where a nearby tree actually has a root
    // system on the upper bank. Occasional grass-root tendrils are shorter.
    const near=layout.trees.filter(t=>Math.hypot(t.x-lip.x,t.z-lip.z)<t.diameter*1.2+1.65&&terrainHeight(t.x,t.z)>=terrainHeight(lip.x,lip.z)-.25)
      .sort((a,b)=>Math.hypot(a.x-lip.x,a.z-lip.z)-Math.hypot(b.x-lip.x,b.z-lip.z))[0];
    if(rng()>(near?.92:.25))continue;
    const length=near?range(.95,2.10):range(.45,.95),steps=Math.ceil(length/.15),width=near?range(.14,.23):range(.085,.13),
      color=near?woodFamilies[near.species??"oak"].bark:"#A88963";
    function trace(a,b,heading,steps,width,branch=false){
      const points=[],phase=range(0,Math.PI*2);
      for(let i=0;i<=steps;i++){
        const d=downhill(a,b),t=i/steps;
        if(i>1&&(d.grade<.37||!clearOfWater(a,b,.08)||!clearOfTrails(a,b,.08)))break;
        points.push({x:a,z:b,width:width*(1-t*.90),lift:i===0?.014:.058*(1-t*.65)});
        const drift=Math.sin(phase+i*.7)*.28+heading;
        const nx=d.x+d.z*drift,nz=d.z-d.x*drift,n=Math.hypot(nx,nz)||1;
        a+=nx/n*.15;b+=nz/n*.15;
      }
      if(points.length<3)return null;
      roots.push({x:points[0].x,z:points[0].z,points,color,branch});
      if(!branch&&near&&points.length>=6&&rng()<.60){
        const q=points[Math.floor(points.length*.42)];trace(q.x,q.z,heading+(rng()<.5?-.8:.8),Math.floor(steps*.5),q.width*.60,true);
      }
      return points;
    }
    trace(lip.x,lip.z,range(-.35,.35),steps,width);
  }
  return {roots,rocks,grass};
}
// One vertex-colored, shadow-receiving batch per region for both exposed
// roots and embedded mineral chips. Shared rock lofts, no new colliders.
export function reliefGeometry(rows){
  const positions=[],indices=[],colors=[];
  const vertex=(x,y,z,c)=>{const i=positions.length/3;positions.push(x,y,z);colors.push(...c,1);return i;};
  for(const row of rows){
    const tone=rgb(row.color).map(n=>n/255);
    if(row.points){
      const start=positions.length/3;
      for(const [i,p] of row.points.entries()){
        const a=row.points[Math.max(0,i-1)],b=row.points[Math.min(row.points.length-1,i+1)],dx=b.x-a.x,dz=b.z-a.z,n=Math.hypot(dx,dz)||1;
        for(const side of [-1,0,1]){
          const x=p.x+dz/n*p.width*.5*side,z=p.z-dx/n*p.width*.5*side;
          vertex(x,terrainHeight(x,z)+(side===0?p.lift+p.width*.37:p.lift*.57+.013),z,tone.map((n,j)=>n*(side===0?.89:side<0?.70:.78)*(j===2?1.08:1)));
        }
        if(i){const k=start+(i-1)*3;indices.push(k,k+1,k+3,k+1,k+4,k+3,k+1,k+2,k+4,k+2,k+5,k+4);}
      }
    }else{
      const geo=rockGeometry[row.shape],normal=terrainNormal(row.x,row.z),start=positions.length/3,c=Math.cos(row.yaw),s=Math.sin(row.yaw),y=terrainHeight(row.x,row.z)+row.size*.035;
      for(let i=0;i<geo.positions.length;i+=3){
        const [u,v,w]=geo.positions.slice(i,i+3),[x,h,z]=tiltVector((u*c+w*s)*row.size,v*row.size*row.height,(-u*s+w*c)*row.size*row.depth,normal);
        const wx=row.x+x,wz=row.z+z,plane=y+h;
        vertex(wx,plane+Math.max(-.06,Math.min(.06,terrainHeight(wx,wz)-terrainHeight(row.x,row.z)-(x*-normal[0]+z*-normal[2])/normal[1])),wz,tone.map((n,j)=>n*(.90+.22*(v+.25))*(j===2?1.025:1)));
      }
      for(const i of geo.indices)indices.push(start+i);
    }
  }
  return {positions,indices,colors};
}
export function createReliefBatch(scene,rows,material){
  const B=BABYLON,geometry=reliefGeometry(rows);if(!geometry.indices.length)return null;
  const mesh=new B.Mesh("exposed roots and embedded rock",scene),normals=[],data=new B.VertexData();
  B.VertexData.ComputeNormals(geometry.positions,geometry.indices,normals);Object.assign(data,geometry,{normals});data.applyToMesh(mesh);
  mesh.material=material;mesh.receiveShadows=true;mesh.isPickable=false;mesh.freezeWorldMatrix();return mesh;
}
