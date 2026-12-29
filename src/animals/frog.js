import {generatedRGBA} from "../environment/procedural-textures.js";
import {createAnimalSkin} from "./skin.js";
import {setGloss} from "../materials.js";
import {clamp,lerp,smooth} from "../math.js";

// Local units, front -Z, origin at sole contact. A single skin, a common
// atlas per colorway, and rigidly weighted anatomical parts on a tiny rig.
// Low polygon count with broad smooth surfaces, not triangular flat shading.
const palettes={
  green:{skin:"#83B34C",top:"#A4C55B",spot:"#416D37",belly:"#D8D3A0"},
  ochre:{skin:"#B68C50",top:"#D0AA67",spot:"#77573A",belly:"#E8D5A3"},
  jade:{skin:"#46977F",top:"#77B7A0",spot:"#306D65",belly:"#C9D8AB"}
};
const names=["body","throat","eyeL","eyeR","frontL","frontLowerL","frontFootL","thighL","shinL","footL","frontR","frontLowerR","frontFootR","thighR","shinR","footR"];
const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
const mixColor=(a,b,t)=>a.map((v,i)=>Math.round(lerp(v,b[i],t)));
const materialCache=new WeakMap();
// The right half of the same atlas holds four eyelid frames by three gaze
// positions. Eyes are painted onto the skin of a single mound.
export const eyeTileSize=64,eyeAtlasWidth=256,eyeAtlasHeight=256;
export function frogEyeFrame(seconds,phase=0,kind="rest"){
  const clock=((seconds+phase*1.7)%5.2+5.2)%5.2;
  const blink=clock>4.94?clamp(Math.abs(clock-5.07)/.13,0,1):1;
  const row=Math.round((1-blink)*3);
  const scan=((Math.floor((seconds+phase*2.7)/2.7)%6)+6)%6;
  const gaze=kind==="hop"||kind==="swim"||kind==="dive"||kind==="surface"||kind==="snap"?1:[1,0,1,2,1,1][scan];
  return {row,gaze};
}
function eyeUV(u,v,row=0,gaze=1){
  // Original 128-square pigment occupies the upper-left four cells.
  // All twelve animation frames pack into the remaining 64-square cells.
  const i=row*3+gaze,col=i<4?2+i%2:(i-4)%4,gridRow=i<4?Math.floor(i/2):2+Math.floor((i-4)/4);
  return [(col*eyeTileSize+1.5+u*61)/eyeAtlasWidth,(gridRow*eyeTileSize+1.5+v*61)/eyeAtlasHeight];
}
export function frogEyePixel(skin,top,u,v,row,gaze){
  const X=u-.5,Y=v-.5,base=mixColor(skin,top,.25+.22*clamp(Y+.5,0,1));
  const iris=Math.hypot(X/.31,Y/.28),opening=[.28,.165,.065,0][row];
  const feather=.014;
  if(row===3){
    const line=(1-smooth(clamp((Math.abs(X)-.255)/feather,0,1)))*(1-smooth(clamp((Math.abs(Y+.005)-.012)/feather,0,1)));
    return mixColor(base,[37,43,27],line*.85);
  }
  const aperture=opening*Math.sqrt(Math.max(0,1-(X/.31)**2));
  const cover=(1-smooth(clamp((iris-.95)/.055,0,1)))*(1-smooth(clamp((Math.abs(Y)-aperture+feather)/feather,0,1)));
  if(cover<=0)return base;
  const gold=mixColor([213,157,53],[250,213,100],clamp(v,0,1));
  const ring=smooth(clamp((iris-.84)/.08,0,1));
  const px=[-.095,0,.095][gaze],py=0;
  const pupil=Math.hypot((X-px)/.195,(Y-py)/.087);
  const highlight=Math.hypot((X-px+.085)/.032,(Y-py-.044)/.025);
  const dark=mixColor([34,40,31],[247,234,191],1-smooth(clamp((highlight-.70)/.30,0,1)));
  const irisColor=mixColor(mixColor(gold,dark,1-smooth(clamp((pupil-.87)/.13,0,1))),mixColor(base,[78,77,38],.70),ring);
  return mixColor(base,irisColor,cover);
}
function textureFor(scene,variant){
  const B=BABYLON,p=palettes[variant]??palettes.green,skin=rgb(p.skin),top=rgb(p.top),spot=rgb(p.spot),belly=rgb(p.belly);
  const w=eyeAtlasWidth,h=eyeAtlasHeight,pixels=new Uint8Array(w*h*4);
  const spots=[[.12,.39,.070,.115],[.39,.52,.11,.11],[.25,.83,.075,.10],[.06,.75,.064,.12],[.47,.88,.052,.07],[.91,.58,.06,.07],[.01,.28,.055,.07],[.32,.25,.045,.072],[.23,.59,.04,.056]];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=(x+.5)/128,v=(y+.5)/96;
    let c;
    if(x>=128||y>=128){
      const col=Math.floor(x/eyeTileSize),gridRow=Math.floor(y/eyeTileSize);
      const i=gridRow<2?gridRow*2+col-2:4+(gridRow-2)*4+col;
      const gaze=i%3,row=Math.floor(i/3);
      const a=clamp((x%eyeTileSize-.5)/61,0,1),b=clamp((y%eyeTileSize-.5)/61,0,1);
      c=frogEyePixel(skin,top,a,b,row,gaze);
    }else if(y>=96){
      const swatch=Math.floor(x/16);
      c=[skin,top,spot,belly,rgb("#EAC457"),rgb("#292C22"),rgb("#F7E9C1"),rgb("#776F49")][swatch];
    }else{
      const height=Math.sin(u*Math.PI*2),light=smooth(clamp((height+.08)/1.08,0,1));
      c=mixColor(skin,top,light*.80);
      // A shaped pale chin and underside rises toward the broad muzzle.
      const edge=-.12+.38*(1-smooth(clamp(v/.55,0,1)));
      c=mixColor(c,belly,1-smooth(clamp((height-edge+.045)/.09,0,1)));
      for(const [cx,cy,rx,ry] of spots){
        const dx=Math.min(Math.abs(u-cx),1-Math.abs(u-cx))/rx,dy=(v-cy)/ry;
        const q=dx*dx+dy*dy;
        if(height>-.31&&q<1)c=mixColor(c,spot,(1-smooth(clamp((q-.83)/.17,0,1)))*.88);
      }
      const warm=1+.018*Math.sin(v*14+u*7);
      c=c.map(n=>Math.min(255,n*warm));
    }
    pixels.set([...c,255],(y*w+x)*4);
  }
  const tex=generatedRGBA(pixels,w,h,scene,true,false,B.Texture.TRILINEAR_SAMPLINGMODE);
  tex.wrapU=tex.wrapV=B.Texture.CLAMP_ADDRESSMODE;
  return tex;
}
function getMaterial(scene,variant){
  let cache=materialCache.get(scene);if(!cache){cache=new Map();materialCache.set(scene,cache);}
  if(!cache.has(variant)){
    const B=BABYLON,mat=setGloss(new B.StandardMaterial("frog skin "+variant,scene),.12);
    mat.diffuseColor=B.Color3.White();mat.diffuseTexture=textureFor(scene,variant);cache.set(variant,mat);
  }
  return cache.get(variant);
}
const swatch=(n)=>[(n+.5)/16,112/256];
let template=null;
function modelData(){
  if(template)return template;
  const B=BABYLON,positions=[],indices=[],uvs=[],colors=[],weights=[],boneIndices=[],seams=[],eyeVertices=[];
  function vert(x,y,z,uv,bone,tint=1){
    positions.push(x,y,z);uvs.push(...uv);colors.push(tint,tint,tint,1);
    boneIndices.push(names.indexOf(bone),0,0,0);weights.push(1,0,0,0);
  }
  function loft(rings,bone,n,paint){
    const start=positions.length/3,stride=n+1;
    for(let i=0;i<rings.length;i++){
      const [z,cx,cy,rx,ry]=rings[i];
      for(let j=0;j<=n;j++){
        const a=j/n*Math.PI*2,x=cx+rx*Math.cos(a),y=cy+ry*Math.sin(a),[uv,tint]=paint(i,j/n,a,y,z);
        vert(x,y,z,uv,bone,tint);
      }
      seams.push([start+i*stride,start+i*stride+n]);
      if(i)for(let j=0;j<n;j++){
        const a=start+(i-1)*stride+j,b=a+1,c=b+stride,d=a+stride;
        indices.push(a,c,b,a,d,c);
      }
    }
    const end=start+(rings.length-1)*stride;
    for(let j=1;j<n-1;j++)indices.push(start,start+j,start+j+1,end,end+j+1,end+j);
  }
  function bead(center,extents,bone,color,n=8,paint=null){
    const [x,y,z]=center,[rx,ry,rz]=extents,rows=[[-1,.04],[-.64,.74],[0,1],[.64,.74],[1,.04]];
    loft(rows.map(([t,r])=>[z+t*rz,x,y,rx*r,ry*r]),bone,n,
      (i,u,a,Y,Z)=>paint?paint(i,u,a,Y,Z):[swatch(color),.91+.09*clamp((Math.sin(a)+1)/2,0,1)]);
  }
  // Wide flattened snout, full cheeks, rounded rump. Not a sphere.
  const body=[[-.49,0,.295,.19,.076],[-.445,0,.31,.32,.13],[-.33,0,.345,.395,.22],
    [-.13,0,.365,.412,.265],[.12,0,.35,.386,.273],[.33,0,.285,.30,.216],[.445,0,.24,.125,.114],[.47,0,.24,.024,.028]];
  loft(body,"body",14,(i,u,a,y)=>[[u*.492+.004,(i/(body.length-1)*94+.7)/256],.97+.045*Math.sin(a)]);
  // Mouth across the blunt snout, with a small rise into cheeks. Painted
  // as one narrow dark curved lip, not a human smile or separate teeth.
  function lipAlong(points){
    const start=positions.length/3;
    for(const [x,y,z] of points){
      vert(x,y-.010,z,swatch(5),"body",.85);vert(x,y+.009,z-.001,swatch(5),"body",.85);
    }
    for(let i=1;i<points.length;i++){const a=start+(i-1)*2,b=a+1,c=a+3,d=a+2;indices.push(a,c,b,a,d,c);}
  }
  lipAlong([[-.396,.323,-.33],[-.321,.294,-.447],[-.193,.280,-.494],[0,.280,-.495],[.193,.280,-.494],[.321,.294,-.447],[.396,.323,-.33]]);
  // Throat sac is nearly inside the resting body; it swells only during
  // a croak. It uses the same cream pigment as the underside.
  bead([0,0,0],[.244,.126,.153],"throat",3,10);
  for(const [side,sign] of [["L",1],["R",-1]]){
    // One rounded eye mound per side, not a gold disk/pupil sitting on
    // top. Radial UVs follow the actual sphere and remain skin on the back.
    const eyeRings=[[-1,.04],[-.86,.51],[-.57,.82],[0,1],[.57,.82],[.86,.51],[1,.04]];
    const radial=[.01,.14,.235,.34,.42,.465,.49];
    loft(eyeRings.map(([t,r])=>[t*.135,0,0,.154*r,.158*r]),"eye"+side,12,(i,_u,a)=>{
      const u=.5+radial[i]*Math.cos(a),v=.5+radial[i]*Math.sin(a);
      eyeVertices.push([positions.length/3,u,v]);
      return [eyeUV(u,v),1];
    });
    // Limbs are ellipsoidal along their length; the pose supplies endpoint
    // transforms. Larger rear thighs carry the iconic frog silhouette.
    bead([0,0,0],[.086,.082,.5],"front"+side,0,7);
    bead([0,0,0],[.063,.063,.5],"frontLower"+side,0,7);
    bead([0,0,0],[.193,.182,.5],"thigh"+side,0,10,(i,u,a)=>[[u*.492+.004,(.40+i*.09)*94/256],.94+.06*Math.sin(a)]);
    bead([0,0,0],[.094,.085,.5],"shin"+side,0,7);
    for(const [bone,width,length] of [["frontFoot"+side,.074,.12],["foot"+side,.109,.19]]){
      // Three broad linked lobes create one unmistakably webbed silhouette.
      const outline=[[-.80,.28],[-1,-.17],[-.77,-.53],[-.38,-.50],[-.29,-.37],[0,-.62],[.29,-.37],[.38,-.50],[.77,-.53],[1,-.17],[.80,.28],[.43,.55],[-.43,.55]];
      const base=positions.length/3,n=outline.length;
      for(const [y,taper] of [[-.025,.89],[.022,1]])for(const [x,z] of outline)
        vert(x*width*taper,y,z*length*taper,swatch(0),bone,.91+(y+.025)*1.7);
      for(let j=0;j<n;j++){const a=base+j,b=base+(j+1)%n,c=b+n,d=a+n;indices.push(a,b,c,a,c,d);}
      for(const [offset,y,reverse] of [[0,-.025,true],[n,.022,false]]){
        const center=positions.length/3;vert(0,y,0,swatch(0),bone,1);
        for(let j=0;j<n;j++){const a=base+offset+j,b=base+offset+(j+1)%n;indices.push(center,reverse?b:a,reverse?a:b);}
      }
    }
  }
  const normals=[];
  B.VertexData.ComputeNormals(positions,indices,normals);
  for(const [a,b] of seams){
    const x=normals[a*3]+normals[b*3],y=normals[a*3+1]+normals[b*3+1],z=normals[a*3+2]+normals[b*3+2],d=Math.hypot(x,y,z)||1;
    for(const i of [a,b]){normals[i*3]=x/d;normals[i*3+1]=y/d;normals[i*3+2]=z/d;}
  }
  template={positions,indices,uvs,normals,colors,matricesIndices:boneIndices,matricesWeights:weights,eyeVertices};
  return template;
}
const rest={front:[.27,.33,-.22],elbow:[.35,.16,-.30],frontFoot:[.31,.032,-.42],hip:[.27,.30,.22],knee:[.47,.24,.025],ankle:[.42,.065,.34],rearFoot:[.45,.035,.20]};
const extended={front:[.26,.31,-.24],elbow:[.28,.19,-.45],frontFoot:[.29,.13,-.59],hip:[.24,.31,.20],knee:[.30,.22,.49],ankle:[.26,.15,.81],rearFoot:[.29,.135,.92]};
const stretched={...extended,front:[.23,.28,-.26],elbow:[.25,.22,-.41],frontFoot:[.25,.19,-.52],knee:[.27,.24,.50],ankle:[.24,.22,.86],rearFoot:[.24,.205,.98]};
export function frogPose(kind,t,motion=0,seconds=0){
  const p=clamp(t,0,1);let extension=0,squash=0,croak=0,swimming=false;
  if(kind==="hop"){
    // Strong takeoff, tucked arc and feet-first settle. The brief anticipation
    // is read as physical spring loading, not a delay before movement.
    if(p<.16)squash=Math.sin(p/.16*Math.PI)*.14;
    else if(p<.42)extension=smooth((p-.16)/.18)*(1-.23*smooth((p-.34)/.08));
    else if(p<.82)extension=.77*(1-smooth((p-.42)/.36))+.20*Math.sin((p-.42)/.40*Math.PI);
    else squash=Math.sin((p-.82)/.18*Math.PI)*.15;
  }else if(kind==="swim"){
    swimming=true;extension=.10+.90*(.5-.5*Math.cos(motion*Math.PI*2));
  }else if(kind==="dive"||kind==="surface"){
    swimming=true;extension=(kind==="dive"?.82:.40)*Math.sin(p*Math.PI);
  }else if(kind==="snap"){squash=.17*Math.sin(Math.PI*clamp(p/.38,0,1));extension=.13*Math.sin(Math.PI*p);}
  else if(kind==="croak"){
    // Two deliberate inflations with a perceptible held peak, then a
    // slower deflate. The sac never expands below the ground.
    const puff=(start,peak,hold,end)=>p<start||p>end?0:p<peak?smooth((p-start)/(peak-start)):p<hold?1:1-smooth((p-hold)/(end-hold));
    croak=Math.max(puff(.02,.16,.27,.47),.92*puff(.50,.64,.76,.98));
  }
  else squash=Math.sin(seconds*2.5)*.017;
  const blend=swimming?stretched:extended,parts={};
  for(const key of Object.keys(rest))parts[key]=rest[key].map((v,i)=>lerp(v,blend[key][i],extension)-(i===1&&key!=="rearFoot"&&key!=="frontFoot"?squash*.28:0));
  return {parts,extension,squash,croak,swimming};
}
export function createFrog(scene,variant="green",label="frog"){
  const B=BABYLON,{eyeVertices,...geometry}=modelData();
  const rig=createAnimalSkin(scene,label,names,geometry,getMaterial(scene,variant),[-.65,-.06,-.72],[.65,.88,1.13]),
    {mesh:m,skeleton,set,segment}=rig;
  // Only UVs are writable; blink/gaze select a baked frame on a few
  // vertices, not extra geometry/materials or a canvas updated each frame.
  const uvs=new Float32Array(geometry.uvs);m.setVerticesData(B.VertexBuffer.UVKind,uvs,true);
  let eyeFrame=-1,tongue=null;const tongueFrom=new B.Vector3(0,.25,-.47),tongueTarget=new B.Vector3(),direction=new B.Vector3(),inv=new B.Matrix();
  function paintEyes(seconds,phase,kind){
    const {row,gaze}=frogEyeFrame(seconds,phase,kind),frame=row*3+gaze;
    if(frame===eyeFrame)return;
    eyeFrame=frame;
    for(const [i,u,v] of eyeVertices){const uv=eyeUV(u,v,row,gaze);uvs[i*2]=uv[0];uvs[i*2+1]=uv[1];}
    m.updateVerticesData(B.VertexBuffer.UVKind,uvs);
  }
  function pose(kind,t,motion,seconds,phase=0,target=null){
    const p=frogPose(kind,t,motion,seconds+phase),{parts,extension,squash,croak}=p;
    const sy=1-squash-.09*extension,sz=1+.17*extension,lift=.035*croak;
    set("body",0,lift,0,1+.09*squash,sy,sz);
    set("throat",0,.193*sy-.036*croak,-.385*sz-.080*croak,1+.43*croak,1+.22*croak,1+.63*croak);
    paintEyes(seconds,phase,kind);
    if(kind==="snap"){
      const reach=smooth((t-.21)/.23)*(1-smooth((t-.46)/.28));
      if(!tongue){tongue=B.MeshBuilder.CreateSphere(label+" tongue",{segments:6,diameter:1},scene);tongue.parent=m;tongue.isPickable=false;
        const mat=new B.StandardMaterial("frog tongue",scene);mat.diffuseColor=new B.Color3(.85,.39,.45);mat.specularColor=new B.Color3(.08,.05,.05);tongue.material=mat;
        tongue.onDisposeObservable.addOnce(()=>mat.dispose());}
      if(target){m.computeWorldMatrix(true).invertToRef(inv);B.Vector3.TransformCoordinatesFromFloatsToRef(target.x,target.y,target.z,inv,tongueTarget);}
      else tongueTarget.set(0,.65,-1.7);
      tongueTarget.subtractToRef(tongueFrom,direction);direction.scaleInPlace(reach);
      const length=direction.length();tongue.setEnabled(length>.035);
      if(length>.035){tongue.position.copyFrom(tongueFrom).addInPlace(direction.scale(.5));tongue.scaling.set(.115,length+.065,.115);
        const y=direction.normalize(),z=B.Vector3.Cross(B.Vector3.Right(),y).normalize(),x=B.Vector3.Cross(y,z).normalize();tongue.rotationQuaternion=B.Quaternion.RotationQuaternionFromAxis(x,y,z);}
    }else if(tongue?.isEnabled())tongue.setEnabled(false);
    for(const [side,sign] of [["L",1],["R",-1]]){
      set("eye"+side,sign*.277*(1+.09*squash),.552*sy+lift,-.245*sz,1,sy,sz,-sign*.38,.30);
      segment("front"+side,[parts.front[0],parts.front[1]+lift,parts.front[2]],parts.elbow,sign);
      segment("frontLower"+side,parts.elbow,parts.frontFoot,sign);
      segment("thigh"+side,parts.hip,parts.knee,sign);
      segment("shin"+side,parts.knee,parts.ankle,sign);
      set("frontFoot"+side,sign*parts.frontFoot[0],parts.frontFoot[1],parts.frontFoot[2],1,1,1,-sign*.15);
      set("foot"+side,sign*parts.rearFoot[0],parts.rearFoot[1],parts.rearFoot[2],1,1,1,-sign*.22);
    }
  }
  function palette(name){m.material=getMaterial(scene,name);}
  pose("rest",0,0,0);
  return {mesh:m,pose,palette,skeleton,dispose:rig.dispose};
}
