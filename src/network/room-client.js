async function sdkModule(){
  if(typeof window!=="undefined"){if(!globalThis.Colyseus)throw Error("Colyseus SDK not loaded");return globalThis.Colyseus;}
  return import("@colyseus/sdk");
}
import { protocolVersion,restoreWorld } from "../game/world.js";

// Transport adapter; callers consume confirmed results, schema updates and
// explicit checkpoints. No client message can set a position or grant an item.
export async function connectRoom(endpoint,{roomId=null,seed=0,create=false}={}){
  const {Client}=await sdkModule(),sdk=new Client(endpoint),options={version:protocolVersion,seed};
  const room=roomId?await sdk.joinById(roomId,options):create?await sdk.create("perplung",{...options,inviteOnly:true}):await sdk.joinOrCreate("perplung",options);
  return bindRoom(room);
}
export async function reconnectRoom(endpoint,token){
  const {Client}=await sdkModule(),sdk=new Client(endpoint);
  return bindRoom(await sdk.reconnect(token));
}
async function bindRoom(room){
  // The first replicated state can arrive after the join acknowledgement.
  if(!room.state?.players?.get(room.sessionId))await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{room.onStateChange.remove(check);reject(Error("Room state timed out"));},5000);const check=state=>{if(state.players?.get(room.sessionId)){clearTimeout(timer);room.onStateChange.remove(check);resolve();}};room.onStateChange(check);});
  const input=room.input({mode:"reliable"});
  let sequence=0;
  async function checkpoint(){
    const state=await room.request("snapshot");
    sequence=Math.max(sequence,state.players[room.sessionId]?.lastSequence??0);
    return restoreWorld(state);
  }
  async function command(command){
    sequence=Math.max(sequence,room.state?.players?.get(room.sessionId)?.sequence??0)+1;
    return room.request("command",{sequence,command});
  }
  return {room,id:room.sessionId,command,checkpoint,inputHandle:input,input:direction=>{input.data.x=direction.x;input.data.z=direction.z;input.data.faceOnly=!!direction.faceOnly;input.data.jumpId=direction.jumpId??0;return input.send();},
    state:()=>room.state,onState:callback=>room.onStateChange(callback),leave:()=>room.leave()};
}
