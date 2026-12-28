import { randomStream,footprintIndex } from "./generation.js";
import { terrainExtent,terrainHeight,terrainNormal,terrainSlope,reliefAt,dirtCoverage,clearOfWater,clearOfTrails,tiltVector } from "./terrain.js";
import { rockGeometry } from "./rock-geometry.js";
import { woodFamilies } from "./wood-geometry.js";
import { rgb } from "./surface-pigment.js";
import { nearbyHulls,around } from "../game/spatial.js";

// A single periodic painted rock surface: warm stone and cooler seams,
// interrupted strata, blunt flecks and sparse kinked fractures. Bake once,
// never evaluate dozens of marks in the fragment shader.
export function paintCliff(ctx,size=512,seed=18276){
  const rng=randomStream(seed),range=(a,b)=>a+(b-a)*rng(),s=size/512;
  ctx.save();ctx.scale(s,s);ctx.fillStyle="#9A9589";ctx.fillRect(0,0,512,512);
  function wrap(draw,x,y,r){
    for(const dx of [-512,0,512])for(const dy of [-512,0,512])
      if(x+dx+r>=0&&x+dx-r<=512&&y+dy+r>=0&&y+dy-r<=512)draw(x+dx,y+dy);
  }
  const patchColors=["#999D9C","#ADA08A","#8E918F","#B0A18D","#94968C","#AAA396"];
  for(let i=0;i<23;i++){
    const x=range(0,512),y=range(0,512),rx=range(36,98),ry=range(20,65),angle=range(-.4,.4),c=Math.cos(angle),s=Math.sin(angle);
    const points=Array.from({length:9},(_,j)=>{const a=j*Math.PI*2/9,r=range(.73,1.13),u=Math.cos(a)*rx*r,v=Math.sin(a)*ry*r;return [u*c-v*s,u*s+v*c];});
    ctx.fillStyle=patchColors[i%patchColors.length];ctx.globalAlpha=.42;
    wrap((x,y)=>{
      ctx.beginPath();const last=points.at(-1),first=points[0];ctx.moveTo(x+(last[0]+first[0])*.5,y+(last[1]+first[1])*.5);
      for(let j=0;j<points.length;j++){const a=points[j],b=points[(j+1)%points.length];ctx.quadraticCurveTo(x+a[0],y+a[1],x+(a[0]+b[0])*.5,y+(a[1]+b[1])*.5);}ctx.closePath();ctx.fill();
    },x,y,Math.max(rx,ry)*1.2);
  }
  ctx.globalAlpha=1;ctx.lineJoin="round";ctx.lineCap="round";
  function stroke(points,color,width){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);ctx.stroke();
  }
  for(let i=0;i<27;i++){
    const x=range(0,512),y=range(0,512),w=range(32,155),tilt=range(-.15,.11),
      points=[[0,0],[w*.28,range(-4,4)],[w*.59,w*tilt*.5+range(-3,3)],[w,w*tilt]],width=range(2.2,5.3);
    wrap((x,y)=>{
      const p=points.map(([u,v])=>[x+u,y+v]);
      ctx.globalAlpha=.55;stroke(p.map(([u,v])=>[u,v-3]),"#B7B0A0",width*.76);
      ctx.globalAlpha=.86;stroke(p,"#807F79",width);ctx.globalAlpha=1;
    },x,y,w+12);
  }
  // Angular, branched cracks are deliberately short and varied; not a
  // grid of straight repeating lines or a pattern of black outlines.
  for(let i=0;i<8;i++){
    const x=range(0,512),y=range(0,512),w=range(19,44),h=range(24,65),dir=rng()<.5?-1:1,
      pts=[[0,0],[w*range(.12,.65)*dir,h*.28],[w*range(-.35,.1)*dir,h*range(.45,.65)],[w*range(.05,.6)*dir,h*.80],[w*range(-.12,.5)*dir,h]];
    const a=range(-.95,.95),c=Math.cos(a),s=Math.sin(a);
    for(const p of pts){const [u,v]=p;p[0]=u*c-v*s;p[1]=u*s+v*c;}
    wrap((x,y)=>{
      const p=pts.map(([u,v])=>[x+u,y+v]);
      ctx.globalAlpha=.62;stroke(p.map(([u,v])=>[u+2,v]),"#B3ACA0",2.6);ctx.globalAlpha=.87;stroke(p,"#686B69",2.35);ctx.globalAlpha=1;
      if(i%2===0)stroke([p[2],[p[2][0]+w*.60*dir,p[2][1]+h*.10],[p[2][0]+w*.84*dir,p[2][1]+h*.25]],"#777A76",1.7);
    },x,y,h+w);
  }
  for(let i=0;i<112;i++){
    const x=range(0,512),y=range(0,512),r=range(2.1,6.2),wide=i%5===0?range(1.8,3):range(.75,1.35),
      color=["#878A82","#B9B2A1","#8B8A80","#A9A69A"][i%4],angle=range(-.45,.45);
    ctx.fillStyle=color;
    wrap((x,y)=>{ctx.beginPath();ctx.ellipse(x,y,r*wide,r,angle,0,Math.PI*2);ctx.fill();},x,y,r*wide);
  }
  ctx.restore();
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
