import { Client } from "@colyseus/sdk";
import { protocolVersion } from "../game/world.js";

// Transport adapter; callers consume confirmed results, schema updates and
// explicit checkpoints. No client message can set a position or grant an item.
export async function connectRoom(endpoint,{roomId=null,seed=0}={}){
  const sdk=new Client(endpoint),options={version:protocolVersion,seed};
  const room=roomId?await sdk.joinById(roomId,options):await sdk.joinOrCreate("perplung",options);
  return bindRoom(room);
}
export async function reconnectRoom(endpoint,token){
  const sdk=new Client(endpoint);
  return bindRoom(await sdk.reconnect(token));
}
function bindRoom(room){
  let sequence=0;
  async function checkpoint(){
    const state=await room.request("snapshot");
    sequence=Math.max(sequence,state.players[room.sessionId]?.lastSequence??0);
    return state;
  }
  async function command(command){
    sequence=Math.max(sequence,room.state?.players?.get(room.sessionId)?.sequence??0)+1;
    return room.request("command",{sequence,command});
  }
  return {room,id:room.sessionId,command,checkpoint,input:direction=>room.send("input",{x:direction.x,z:direction.z,faceOnly:!!direction.faceOnly}),
    state:()=>room.state,onState:callback=>room.onStateChange(callback),leave:()=>room.leave()};
}
