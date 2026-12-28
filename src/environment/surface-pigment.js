import { randomStream } from "./generation.js";
import { clamp as bound, lerp as mix } from "../math.js";
const clamp=n=>bound(n,0,1);
export const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
export const surfaceTintStops=[[.68,.74,.90],[1.11,1.045,.93]];
const [shadowTint,sunTint]=surfaceTintStops;
export const surfaceHeightTint=h=>[mix(shadowTint[0],sunTint[0],h),mix(shadowTint[1],sunTint[1],h),mix(shadowTint[2],sunTint[2],h)];

// Stone-only chromatic shading. Timber and moss retain their established
// palette, while natural mineral surfaces have a cooler teal/slate base
// and a slightly warmer upper plane (rather than a gray luminance ramp).
export const stoneHeightTint=h=>[mix(.60,1.13,h),mix(.75,1.07,h),mix(.82,.94,h)];
const cyclic=x=>x-Math.floor(x);
const ease=x=>{const t=clamp(x);return t*t*(3-2*t);};
const hash=(x,y,z,seed)=>{
  let h=(Math.imul(x,0x45d9f3b)^Math.imul(y,0x27d4eb2d)^Math.imul(z,0x9e3779b1)^seed)>>>0;
  h=Math.imul(h^(h>>>16),0x45d9f3b)>>>0;return (h>>>0)/4294967296;
};
// Shared surface projection for the rock's two atlas islands. The top
// rim of the cylindrical unwrap lies on the very same projected circle.
export function stoneProjection(u,v,top=false,out=[]){
  if(top){out[0]=u;out[1]=v;out[2]=1;}
  else{
    const a=u*Math.PI*2,r=.49+(1-v)*.71;
    out[0]=.5+Math.cos(a)*r;out[1]=.5+Math.sin(a)*r;out[2]=v;
  }
  return out;
}
// This is baked into the existing atlases, never evaluated in a scene
// shader. Bands share a coherent curved bedding coordinate: on a loose
// rock it flows around the volume, on a cliff it is periodic in both axes.
export function createStonePigment(seed,banded=true,cliff=false){
  const random=randomStream(seed+719),a=random()*Math.PI*2,c=Math.cos(a),s=Math.sin(a),tilt=.20+random()*.40,phase=random()*Math.PI*2;
  const levels=banded?[.12,.34,.63,.82]:[.18,.52,.83],width=cliff?.005:.019;
  function paint(base,x,z,h,out,offset=0){
    const x0=x-.5,z0=z-.5;
    const bed=cliff?h+.074*Math.sin(x*Math.PI*2+.55)+.035*Math.sin(x*Math.PI*4-1.1)+.033*Math.sin((x+h)*Math.PI*2)+.009*Math.sin((3*x+h)*Math.PI*2):
      h*.92+tilt*(x0*c+z0*s)+.11*Math.sin(x0*3.1+z0*2.4+phase)+.032*Math.sin(x0*6.4-z0*4.8+phase*.7);
    const p=cyclic(bed),wave=Math.sin(p*Math.PI*2+1.2);
    // A few large contiguous tonal washes, not noisy patches or an
    // identical bright stripe on every layer.
    const wash=1+.07*wave+.047*Math.sin(p*Math.PI*4-.8),dark=clamp((1-wash)*3.5),warm=clamp((wash-1)*4);
    let vein=0,twin=0,which=0;
    for(let i=0;i<levels.length;i++){
      const dist=Math.abs(p-levels[i]),d=Math.min(dist,1-dist),w=width*(i%2?.74:1);
      const strength=1-ease((d-w*.38)/(w*.80));
      if(strength>vein){vein=strength;which=i;}
      // A second, finer line appears beside selected mineral seams.
      if(banded&&i%2===0){const d2=Math.abs(p-levels[i]-.024);twin=Math.max(twin,1-ease((d2-w*.16)/(w*.56)));}
    }
    // Sparse stipple gathers along layers and warm plane edges. Hash the
    // surface coordinate, not the raster UV island, so seams stay clean.
    const ix=Math.round(x*128),iz=Math.round(z*128),iy=Math.round(h*128),
      speck=hash(cliff?ix%128:ix,cliff?iy%128:iy,iz,seed),
      fleck=(speck<(cliff?.014:.022)&&wave>.50?.092:speck>(cliff?.991:.982)&&wave<-.18?-.072:0);
    const strength=cliff?.76:banded?1:.86,bright=vein*strength*(which%3===1?0:.85)+twin*.44,darkLine=vein*strength*(which%3===1?.90:.10);
    for(let k=0;k<3;k++){
      const bias=k===0?1-dark*.23+warm*.11:k===1?1-dark*.045+warm*.035:1+dark*.055-warm*.11;
      const ground=base[k]*(wash+fleck)*bias;
      const highlight=base[k]*(k===0?.99:k===1?1.32:1.31)+(k===0?5:9);
      const seam=base[k]*(k===0?.60:k===1?.72:.77);
      out[offset+k]=Math.round(Math.max(0,Math.min(255,mix(mix(ground,highlight,bright*.78),seam,darkLine*.74))));
    }
    return out;
  }
  return paint;
}

// Pure surface pigment samplers: the moss painter and rooted foliage can
// use the same repeatable field independently of the underlying rock mesh.
// Broad, low-contrast mineral patches underneath the graphic marks.
// Ellipses overlap into irregular stains; no small noisy texels.
export function mineralPatches(seed){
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
const mossColors=["#65A36D","#79BA72","#9DD182","#BCE39A"].map(rgb);
// The color sample is reused; copy it if it needs to survive another query.
export function mossPattern(seed){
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
    // Conservative bounds of the rotated ellipses. Reject empty
    // spaces before testing six lobes, retaining the exact pigment math.
    const minX=Math.min(...lobes.map(b=>b.x-Math.max(b.rx,b.ry)));
    const maxX=Math.max(...lobes.map(b=>b.x+Math.max(b.rx,b.ry)));
    const minY=Math.min(...lobes.map(b=>b.y-Math.max(b.rx,b.ry)));
    const maxY=Math.max(...lobes.map(b=>b.y+Math.max(b.rx,b.ry)));
    clumps.push({x,y,r,c,s,lobes,tips,minX,maxX,minY,maxY});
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
      const q=clumps[i];if(u<q.minX||u>q.maxX||v<q.minY||v>q.maxY)continue;let depth=-1;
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
