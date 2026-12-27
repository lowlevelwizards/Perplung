import {ropeLength,ropeCurve,ropeEndFor,pointOnRope,nearbyRopeAnchors,ropeItems,occupiedAnchor,ropeTravelPlan} from "../game/rope.js";
import { clamp,lerp } from "../math.js";

// Only installed ropes get render resources. Static spans are rebuilt on
// item revision; moving free ends update in small spatial increments.
export function createRopeView(viewport,character,client,assets){
  const B=BABYLON,{scene}=viewport,material=assets.rope.mesh.material,rows=new Map();
  const amber=new B.StandardMaterial("rope anchor cue",scene);amber.disableLighting=true;amber.emissiveColor=B.Color3.FromHexString("#FFD264");
  const white=new B.StandardMaterial("rope climb cue",scene);white.disableLighting=true;white.emissiveColor=B.Color3.White();
  const cue=B.MeshBuilder.CreateTorus("rope anchor / climb cue",{diameter:.30,thickness:.024,tessellation:20},scene);
  cue.isPickable=false;cue.material=amber;cue.setEnabled(false);
  let enabled=false,list=[],revision=-1,near=[],held=null,cacheKey="",clock=0,optionsCache=[];
  const v=p=>new B.Vector3(p.x,p.y,p.z),dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  function tube(name,points,radius,mat=material){
    const mesh=B.MeshBuilder.CreateTube(name,{path:points.map(v),radius,tessellation:6,cap:B.Mesh.CAP_ALL},scene);
    mesh.material=mat;mesh.isPickable=false;return mesh;
  }
  function knot(a){
    const ring=Array.from({length:17},(_,i)=>{const h=i*Math.PI/8;return {x:a.center.x+Math.cos(h)*(a.rx+.045),y:a.center.y+.015*Math.sin(h),z:a.center.z+Math.sin(h)*(a.rz+.045)};});
    const tie=tube("rope wrap",ring,.035),lump=assets.rope.mesh.clone("rope knot",null,true);
    lump.material=material;lump.position.copyFrom(v(a.point));lump.scaling.setAll(.10);lump.rotation.y=a.side*Math.PI/4;lump.isPickable=false;lump.setEnabled(true);
    return [tie,lump];
  }
  function dispose(row){row.mesh?.dispose();for(const m of row.knots)m.dispose();row.coil?.dispose();}
  function sync(){
    const world=client.world();if(revision===world.itemRevision)return;
    revision=world.itemRevision;list=ropeItems(world);
    for(const [id,row] of rows)if(!list.some(i=>i.id===id)){dispose(row);rows.delete(id);}
    for(const item of list){
      const r=item.rope,key=JSON.stringify([r.a,r.b]);let row=rows.get(item.id);
      if(!row||row.key!==key){if(row)dispose(row);row={key,knots:[...knot(r.a),...(r.b?knot(r.b):[])],mesh:null,coil:null,last:"",travel:null};rows.set(item.id,row);}
      row.travel=ropeTravelPlan(item,viewport.colliders);row.last="";
    }
  }
  function endpoint(item){
    const r=item.rope,world=client.world(),loc=item.location;
    if(r.b)return r.b.point;
    if(loc.type==="inventory"){
      if(loc.playerId===client.id){character.root.computeWorldMatrix(true);return character.sockets.handL.getAbsolutePosition();}
      const p=world.players[loc.playerId]?.motion?.position;return p?ropeEndFor(p):r.a.point;
    }
    if(r.fall){
      const t=clamp((world.tick-r.fall.releaseTick)/Math.max(1,r.fall.finishTick-r.fall.releaseTick),0,1);
      return {x:lerp(r.fall.from.x,r.end.x,t),y:lerp(r.fall.from.y,r.end.y,t)+.28*4*t*(1-t),z:lerp(r.fall.from.z,r.end.z,t)};
    }
    return r.end??r.a.point;
  }
  function updateLine(item,row){
    const r=item.rope,end=endpoint(item),key=[end.x,end.y,end.z].map(n=>Math.round(n*25)).join(":");
    if(key===row.last)return;row.last=key;
    const curve=ropeCurve(r.a,end,viewport.colliders,r.b);
    if(!curve){row.mesh?.setEnabled(false);return;}
    // Fixed topology allows in-place tube updates. A little natural sag
    // comes from the shared route; idle lines do not allocate new meshes.
    const n=32,length=Math.min(ropeLength,curve.length),path=Array.from({length:n+1},(_,i)=>v(pointOnRope(curve.points,length*i/n)));
    if(length<.05){row.mesh?.setEnabled(false);return;}
    row.mesh=B.MeshBuilder.CreateTube("deployed rope "+item.id,{path,radius:.034,tessellation:7,cap:B.Mesh.CAP_ALL,updatable:true,...(row.mesh?{instance:row.mesh}:{})},scene);
    row.mesh.material=material;row.mesh.isPickable=false;row.mesh.setEnabled(enabled);
    if(!row.baseUV)row.baseUV=Array.from(row.mesh.getVerticesData(B.VertexBuffer.UVKind));
    if(row.uvLength===undefined||Math.abs(row.uvLength-length)>.3){const uv=row.baseUV.slice();for(let i=1;i<uv.length;i+=2)uv[i]*=Math.max(1,length*6);row.mesh.updateVerticesData(B.VertexBuffer.UVKind,uv);row.uvLength=length;}
    if(!r.b&&item.location.type==="rope"){
      if(!row.coil){row.coil=assets.rope.mesh.clone("dangling rope end",null,true);row.coil.isPickable=false;}
      row.coil.position.copyFrom(v(r.end));row.coil.scaling.setAll(.055);row.coil.setEnabled(enabled);
    }else if(row.coil){row.coil.dispose();row.coil=null;}
  }
  function available(anchor,item){
    const r=item?.rope;
    return !!item&&!occupiedAnchor(client.world(),anchor.id,item.id)&&(!r||r.a.id!==anchor.id&&(()=>{const c=ropeCurve(r.a,anchor.point,viewport.colliders,anchor);return c&&c.length<=ropeLength;})());
  }
  function candidates(){
    const p=client.motion().position,world=client.world(),out=[];
    if(held)for(const a of near)if(available(a,held))out.push({action:"attach",anchor:a,point:a.point,id:held.id,stand:a.stand,ready:true});
    for(const item of list){
      if(item.location.type==="transfer"||Object.values(world.players).some(p=>p.motion?.traversal?.ropeId===item.id))continue;
      const r=item.rope,row=rows.get(item.id);
      for(const a of [r.a,r.b].filter(Boolean))if((!client.player().slots[4]||client.player().slots[4]===item.id)&&(item.location.type!=="inventory"||item.location.playerId===client.id)&&dist(p,a.stand)<4.3&&Math.abs(p.y-a.stand.y)<1.4)
        out.push({action:"untie",anchor:a,point:a.point,id:item.id,stand:a.stand,ready:true});
      if(!held&&!client.player().slots[4]&&row?.travel)for(const end of ["a","b"]){
        const stand=row.travel[end];if(dist(p,stand)>4.0||Math.abs(p.y-stand.y)>1.3)continue;
        const marker={x:stand.x,y:stand.y+.38,z:stand.z};
        // Keep the climb cue distinct from the dropped coil and the knot.
        const other=row.travel[end==="a"?"b":"a"],d=dist(stand,other)||1;
        marker.x+=(other.x-stand.x)/d*.35;marker.z+=(other.z-stand.z)/d*.35;
        out.push({action:"mount",id:item.id,end,point:marker,stand,ready:false});
      }
    }
    return out;
  }
  function hit(x,y,hold){
    if(!enabled)return null;sync();const {project}=viewport.projection();
    let best=null,score=Infinity;
    for(const c of optionsCache){
      if(hold?c.action==="mount":c.action!=="mount")continue;
      const p=project(v(c.point)),d=Math.hypot(p.x-x,p.y-y);
      if(p.z>=0&&p.z<=1&&d<(hold?37:30)&&d<score){score=d;best=c;}
    }
    return best;
  }
  return {
    setActive(on){enabled=on;cue.setEnabled(false);for(const r of rows.values()){r.mesh?.setEnabled(on);r.coil?.setEnabled(on);for(const m of r.knots)m.setEnabled(on);}},
    hit,update(dt,item){
      if(!enabled)return;sync();held=item?.kind==="rope"?item:null;clock+=dt;
      const p=client.motion().position;
      if(clock>=.08){
        clock=0;const key=[Math.round(p.x*5),Math.round(p.y*5),Math.round(p.z*5),held?.id,revision].join(":");
        if(key!==cacheKey){cacheKey=key;
          const seen=new Set();near=held?nearbyRopeAnchors(viewport.colliders,p,4.5).filter(a=>{if(seen.has(a.id))return false;seen.add(a.id);return true;}).slice(0,10):[];
        }
        for(const item of list)updateLine(item,rows.get(item.id));
        optionsCache=candidates();
      }
      const options=optionsCache.filter(c=>dist(p,c.stand)<1.45).sort((a,b)=>Number(b.action==="attach")-Number(a.action==="attach")||dist(p,a.stand)-dist(p,b.stand));
      const c=options[0];if(!c){cue.setEnabled(false);return;}
      cue.material=c.ready?amber:white;cue.position.copyFrom(v(c.point));cue.rotation.x=Math.PI/2;cue.setEnabled(true);
    }
  };
}
