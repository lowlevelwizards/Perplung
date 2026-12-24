import assert from "node:assert/strict";
import { startServer } from "../server/index.js";
import { connectRoom } from "../src/network/room-client.js";
import { createOnlineClient } from "../src/network/online-client.js";
import { Predict } from "@colyseus/sdk";

// Real SDK input acknowledgements + rollback on a room with 120ms simulated
// latency, rather than a second made-up client simulation.
const server=await startServer(25686);
server.simulateLatency(120);
let connection,client,observer;
try{
  connection=await connectRoom("http://127.0.0.1:25686",{create:true});
  client=await createOnlineClient(connection,Predict);
  observer=await connectRoom("http://127.0.0.1:25686",{roomId:connection.room.roomId});
  const start=client.motion().position.z;
  let maxLead=0;
  const frame=direction=>{
    let steps=client.frame(performance.now());
    while(steps-->0){client.move(1/60,direction,false);client.tick();}
    const row=connection.state().players.get(client.id);
    maxLead=Math.max(maxLead,Math.abs(client.motion().position.z-row.z));
  };
  for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,16));frame({x:0,z:-1});}
  assert(client.motion().position.z<start-1);
  for(let i=0;i<75;i++){await new Promise(r=>setTimeout(r,16));frame({x:0,z:0});}
  const p=client.motion().position,remote=observer.state().players.get(client.id);
  assert(Math.hypot(p.x-remote.x,p.z-remote.z)<.15,"positions converge after stopping");
  assert(maxLead>.04&&maxLead<1.1,"local prediction leads without excessive drift");
  assert(connection.inputHandle.lastProcessed>0,"processed input acks received");
  assert(observer.state().players.get(client.id).motorState===undefined,"private motor checkpoint was not broadcast");
  console.log("120ms latency simulation: peak prediction lead",maxLead.toFixed(3),"m; final drift",Math.hypot(p.x-remote.x,p.z-remote.z).toFixed(3),"m");
}finally{await observer?.leave();await client?.leave();await server.gracefullyShutdown(false);}
