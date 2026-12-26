import { randomStream } from "./generation.js";
import { clamp as bound, lerp as mix } from "../math.js";
const clamp=n=>bound(n,0,1);
export const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
export const surfaceTintStops=[[.68,.74,.90],[1.11,1.045,.93]];
const [shadowTint,sunTint]=surfaceTintStops;
export const surfaceHeightTint=h=>[mix(shadowTint[0],sunTint[0],h),mix(shadowTint[1],sunTint[1],h),mix(shadowTint[2],sunTint[2],h)];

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
