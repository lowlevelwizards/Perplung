import { networkInterfaces } from "node:os";
import express from "express";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import path from "node:path";
import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { PerplungRoom } from "./room.js";

export async function startServer(port=2567,host="127.0.0.1"){
  const root=fileURLToPath(new URL("../",import.meta.url));
  const sdk=path.join(path.dirname(createRequire(import.meta.url).resolve("@colyseus/sdk/package.json")),"dist/colyseus.js");
  const server=new Server({transport:new WebSocketTransport(),greet:false,gracefullyShutdown:false,
    express:app=>{
      app.get(["/","/index.html"],(_req,res)=>res.sendFile(path.join(root,"index.html")));
      app.use("/src",express.static(path.join(root,"src")));
      app.use("/assets",express.static(path.join(root,"assets")));
      app.get("/colyseus-sdk.js",(_req,res)=>res.sendFile(sdk));
      app.get("/health",(_req,res)=>res.json({ok:true}));
    }
  });
  server.define("perplung",PerplungRoom);
  await server.listen(port,host);
  return server;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
  const port=Number(process.env.PORT??2567),host=process.env.HOST??"127.0.0.1";
  const server=await startServer(port,host);
  console.log("Perplung rooms listening on http://"+host+":"+port);
  if(host==="0.0.0.0")for(const addrs of Object.values(networkInterfaces()))for(const addr of addrs??[])
    if(addr.family==="IPv4"&&!addr.internal)console.log("LAN play: http://"+addr.address+":"+port);
  for(const sig of ["SIGINT","SIGTERM"])process.once(sig,async()=>{await server.gracefullyShutdown(false);process.exit(0);});
}
