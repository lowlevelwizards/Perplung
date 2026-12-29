import assert from "node:assert/strict";
import {startServer} from "../server/index.js";
import {connectRoom} from "../src/network/room-client.js";
let server,a,b;
try{
  server=await startServer(25694);a=await connectRoom("http://127.0.0.1:25694");b=await connectRoom("http://127.0.0.1:25694",{roomId:a.room.roomId});
  for(const c of [a,b]){
    const checkpoint=await c.checkpoint();
    assert.equal(Object.keys(checkpoint.wildlife).length,32);
    assert(!Object.keys(checkpoint.wildlife).some(id=>id.startsWith("firefly:")));
    assert.equal(c.state().wildlife.size,32);
  }
  console.log("both clients share real wildlife only; ambient fireflies are not replicated or saved");
}finally{for(const c of [a,b])if(c)await c.leave();if(server)await server.gracefullyShutdown(false);}
