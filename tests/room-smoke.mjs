import assert from 'node:assert/strict';
import {startServer} from '../server/index.js';
import {connectRoom,reconnectRoom} from '../src/network/room-client.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let a,b,c,server;
try{
 server=await startServer(25678);
 a=await connectRoom('http://127.0.0.1:25678');
 const first=await a.checkpoint();console.log('joined',a.id,first.tick,Object.keys(first.items).length);
 assert.equal(a.state().items.size,0);
 assert.equal(a.state().wildlife.size,Object.keys(first.wildlife).length);
 const frogs=[...a.state().wildlife.values()].filter(f=>f.species==="frog");
  assert(frogs.length>=2&&frogs.length<=4);
  assert([...a.state().wildlife.values()].filter(f=>f.species==="rabbit").length===6);
 b=await connectRoom('http://127.0.0.1:25678',{roomId:a.room.roomId});
 await b.checkpoint();
 const state=await (async()=>{for(let i=0;i<50;i++){if(a.state()?.players?.get(b.id))return a.state();await sleep(50)}throw Error('no second player')})();
 const u=state.players.get(a.id);
 const target=Object.entries(first.items).filter(([id,item])=>item.kind==="stick").sort((a,b)=>Math.hypot(a[1].x-u.x,a[1].z-u.z)-Math.hypot(b[1].x-u.x,b[1].z-u.z))[0][1];
 console.log('target',target.id,target.x,target.z);
 assert.equal((await a.command({type:'pickup',id:target.id})).ok,false);
 const go=async (client,item=target)=>{
   for(let i=0;i<210;i++){
    const p=client.state().players.get(client.id),dx=item.x-p.x,dz=item.z-p.z,d=Math.hypot(dx,dz);
    if(d<.58){client.input({x:0,z:0});return;}
    const speed=d>1.4?1:.35;client.input({x:dx/d*speed,z:dz/d*speed});await sleep(70);
   }
   throw Error('approach timed out');
 };
 await Promise.all([go(a),go(b)]);
 const results=await Promise.all([a.command({type:'pickup',id:target.id}),b.command({type:'pickup',id:target.id})]);console.log('pickup race',results);
 assert.equal(results.filter(r=>r.ok).length,1);
 const winner=results[0].ok?a:b,loser=winner===a?b:a;
 await sleep(120);
 const token=winner.room.reconnectionToken,oldId=winner.id;
 await winner.room.leave(false);await sleep(100);
 const recovered=await reconnectRoom('http://127.0.0.1:25678',token);
 const rejoined=await recovered.checkpoint();
 assert.deepEqual(Object.keys(rejoined.wildlife).sort(),Object.keys(first.wildlife).sort());
 assert.equal(recovered.id,oldId);assert.equal(rejoined.items[target.id].location.playerId,oldId);
 if(winner===a)a=recovered;else b=recovered;
 console.log('reconnection retained item ownership');
 const result=await loser.command({type:'drop',slot:0,id:target.id,point:{x:0,z:0}});assert.equal(result.ok,false);
 c=await connectRoom('http://127.0.0.1:25678',{roomId:a.room.roomId});const late=await c.checkpoint();
 assert.deepEqual(Object.keys(late.wildlife).sort(),Object.keys(first.wildlife).sort());
 assert.equal(late.items[target.id].location.playerId,winner.id);
 assert.equal(late.items[target.id].location.type,'inventory');
 const at=recovered.state().players.get(recovered.id);
 const second=Object.values(first.items).filter(i=>i.kind==="stick"&&i.id!==target.id).sort((a,b)=>Math.hypot(a.x-at.x,a.z-at.z)-Math.hypot(b.x-at.x,b.z-at.z))[0];
 await go(recovered,second);
 assert((await recovered.command({type:"pickup",id:second.id})).ok);
 const p=recovered.state().players.get(recovered.id);
 const dropped=await recovered.command({type:'drop',id:target.id,slot:0,all:true,point:{x:p.x+.24,z:p.z}});assert(dropped.ok);assert.equal(dropped.transfer.ids.length,2);
 await sleep(100);
 const announced=JSON.parse(loser.state().players.get(recovered.id).transferPlan);
 assert.equal(announced.ids.length,2);
 await sleep(900);
 assert.equal(loser.state().items.get(target.id).location,'ground');
 assert.equal(loser.state().items.get(second.id).location,'ground');
 assert.equal(loser.state().items.get(second.id).containerId,loser.state().items.get(target.id).containerId);
 console.log('late join and authoritative drop both observed');
 await recovered.leave();await sleep(150);
 console.log('room smoke passed');
}finally{for(const cl of [a,b,c])if(cl)try{await cl.leave()}catch{};if(server)await server.gracefullyShutdown(false);}
