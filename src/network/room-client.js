async function sdkModule(){
  if(typeof window!=="undefined"){if(!globalThis.Colyseus)throw Error("Colyseus SDK not loaded");return globalThis.Colyseus;}
  return import("@colyseus/sdk");
}
import {createItemJournal} from "../game/item-index.js";
import { protocolVersion,restoreWorld } from "../game/world.js";

// Transport adapter; callers consume confirmed results, schema updates and
// explicit checkpoints. No client message can set a position or grant an item.
export async function connectRoom(endpoint,{roomId=null,seed=0,create=false}={}){
  const {Client,Callbacks}=await sdkModule(),sdk=new Client(endpoint),options={version:protocolVersion,seed};
  const room=roomId?await sdk.joinById(roomId,options):create?await sdk.create("perplung",{...options,inviteOnly:true}):await sdk.joinOrCreate("perplung",options);
  return bindRoom(room,Callbacks);
}
export async function reconnectRoom(endpoint,token){
  const {Client,Callbacks}=await sdkModule(),sdk=new Client(endpoint);
  return bindRoom(await sdk.reconnect(token),Callbacks);
}
async function bindRoom(room,Callbacks){
  // The first replicated state can arrive after the join acknowledgement.
  if(!room.state?.players?.get(room.sessionId))await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{room.onStateChange.remove(check);reject(Error("Room state timed out"));},5000);const check=state=>{if(state.players?.get(room.sessionId)){clearTimeout(timer);room.onStateChange.remove(check);resolve();}};room.onStateChange(check);});
  const input=room.input({mode:"reliable"}),itemPatches=observeItemPatches(room,Callbacks);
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
  return {room,id:room.sessionId,command,checkpoint,itemChangesSince:itemPatches.since,inputHandle:input,input:direction=>{input.data.x=direction.x;input.data.z=direction.z;input.data.faceOnly=!!direction.faceOnly;input.data.jumpId=direction.jumpId??0;return input.send();},
    state:()=>room.state,onState:callback=>room.onStateChange(callback),leave:()=>room.leave()};
}

// The SDK has already decoded each changed row. Reuse those callbacks
// instead of walking every item ever changed on every patch. A checkpoint
// or decoder replacement deliberately takes the conservative full-map path.
export function observeItemPatches(room,Callbacks){
  if(!Callbacks)return {since:()=>null};
  const journal=createItemJournal(),dirty=new Set(),rowListeners=new Map();
  let collection=null,last=null,reset=true,detach=[];
  function unbind(){
    for(const dispose of detach)dispose();detach=[];
    for(const {dispose} of rowListeners.values())dispose();rowListeners.clear();
    collection=null;dirty.clear();journal.reset();reset=true;last=null;
  }
  function bind(state){
    unbind();
    if(!state.items)return;
    const callbacks=Callbacks.get(room);
    collection=state.items;last=state.itemRevision;reset=false;
    function add(row,id){
      const old=rowListeners.get(id);if(old?.row===row)return;
      old?.dispose();dirty.add(id);
      rowListeners.set(id,{row,dispose:callbacks.onChange(row,()=>dirty.add(id))});
    }
    detach=[callbacks.onAdd("items",add),callbacks.onRemove("items",(_row,id)=>{
      rowListeners.get(id)?.dispose();rowListeners.delete(id);dirty.add(id);
    })];
    // Immediate onAdd merely attaches listeners to the initial full state.
    dirty.clear();
  }
  function patch(state){
    if(reset||collection!==state.items){bind(state);return;}
    const revision=state.itemRevision;
    if(revision<last){bind(state);return;}
    if(revision===last)return;
    journal.record(last,revision,dirty);last=revision;dirty.clear();
  }
  bind(room.state);
  room.onStateChange(patch);
  // A reconnect can replace the decoder. Rebind after the first complete
  // state is decoded; a lagging mirror will then recover via the full map.
  room.onDrop(unbind);room.onReconnect(unbind);room.onLeave(unbind);
  return {since:(from,to)=>reset?null:journal.since(from,to)};
}
