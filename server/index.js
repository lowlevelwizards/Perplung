import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { PerplungRoom } from "./room.js";

export async function startServer(port=2567,host="127.0.0.1"){
  const server=new Server({transport:new WebSocketTransport(),greet:false,gracefullyShutdown:false});
  server.define("perplung",PerplungRoom);
  await server.listen(port,host);
  return server;
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
  const port=Number(process.env.PORT??2567),host=process.env.HOST??"127.0.0.1";
  const server=await startServer(port,host);
  console.log("Perplung rooms listening on "+host+":"+port);
  for(const sig of ["SIGINT","SIGTERM"])process.once(sig,async()=>{await server.gracefullyShutdown(false);process.exit(0);});
}
