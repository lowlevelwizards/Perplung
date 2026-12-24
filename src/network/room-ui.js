import { connectRoom, reconnectRoom } from "./room-client.js";
import { createOnlineClient } from "./online-client.js";

const sdkVersion="0.18.10";
function endpointOf(value){
  const url=new URL(value.trim());
  if(!["http:","https:","ws:","wss:"].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error("Enter a valid server address.");
  if(url.protocol==="ws:")url.protocol="http:";
  if(url.protocol==="wss:")url.protocol="https:";
  if(location.protocol==="https:"&&url.protocol!=="https:")throw Error("This HTTPS page needs an HTTPS multiplayer server. For LAN play, open the game from the local server.");
  return url.href.replace(/\/$/,"");
}
function loadScript(url){
  return new Promise((resolve,reject)=>{const script=document.createElement("script");script.src=url;script.onload=resolve;script.onerror=()=>{script.remove();reject(Error("Unable to load multiplayer SDK"));};document.head.append(script);});
}
async function ensureSDK(endpoint){
  if(globalThis.Colyseus)return;
  // A LAN or hosted Colyseus server serves the pinned installed distribution.
  if(new URL(endpoint).origin===location.origin){
    try{await loadScript(new URL("/colyseus-sdk.js",location.href).href);if(globalThis.Colyseus)return;}catch{}
  }
  await loadScript("https://cdn.jsdelivr.net/npm/@colyseus/sdk@"+sdkVersion+"/dist/colyseus.js");
  if(!globalThis.Colyseus)throw Error("Unable to load multiplayer SDK");
}
const sessionGet=key=>{try{return sessionStorage.getItem(key);}catch{return null;}};
const sessionSet=(key,value)=>{try{sessionStorage.setItem(key,value);}catch{}};
const sessionRemove=key=>{try{sessionStorage.removeItem(key);}catch{}};
const tokenKey=(endpoint,room)=>"perplung:room:"+endpoint+":"+room;
export function createRoomUI(){
  const button=document.getElementById("room-button"),dialog=document.getElementById("room-dialog"),server=document.getElementById("room-server"),code=document.getElementById("room-code"),
    feedback=document.getElementById("room-feedback"),joinPanel=document.getElementById("room-join-panel"),activePanel=document.getElementById("room-active-panel"),
    invite=document.getElementById("room-invite"),roomLabel=document.getElementById("room-label"),status=document.getElementById("room-status");
  const params=new URL(location.href).searchParams;
  const fromStatic=location.hostname.endsWith("github.io");
  server.value=params.get("server")||sessionGet("perplung:last-server")||(!fromStatic?location.origin:"");
  code.value=params.get("room")||"";
  let current=null,key=null,connecting=false;
  function showMessage(text){feedback.textContent=text;feedback.hidden=!text;}
  function setStatus(text){status.textContent=text;button.textContent=text==="Connected"?"Online":text==="Offline"?"Multiplayer":text;button.dataset.status=text;button.setAttribute("aria-label",text==="Offline"?"Multiplayer":text);}
  function navigate(creating){
    try{
      const endpoint=endpointOf(server.value),roomId=code.value.trim();
      if(!creating&&!/^[A-Za-z0-9_-]{1,80}$/.test(roomId))throw Error("Enter the room code from your friend.");
      sessionSet("perplung:last-server",endpoint);
      const url=new URL(location.href);url.searchParams.set("server",endpoint);url.searchParams.delete("room");url.searchParams.delete("create");
      if(creating)url.searchParams.set("create","1");else url.searchParams.set("room",roomId);
      location.assign(url.href);
    }catch(error){showMessage(error.message);}
  }
  button.addEventListener("click",()=>{if(!dialog.open)dialog.showModal();});
  document.getElementById("room-close").addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>document.getElementById("viewport")?.focus({preventScroll:true}));
  document.getElementById("room-create").addEventListener("click",()=>navigate(true));
  document.getElementById("room-join").addEventListener("click",()=>navigate(false));
  document.getElementById("room-copy").addEventListener("click",async()=>{
    try{await navigator.clipboard.writeText(invite.value);showMessage("Invite copied");}
    catch{invite.focus();invite.select();showMessage("Select and copy the invite link.");}
  });
  document.getElementById("room-leave").addEventListener("click",async()=>{
    if(key)sessionRemove(key);if(current)try{await current.leave();}catch{}
    const url=new URL(location.href);for(const k of ["server","room","create"])url.searchParams.delete(k);
    location.assign(url.href);
  });
  const requested=!!params.get("server")&&(params.has("room")||params.has("create"));
  async function connect(){
    if(!requested)return null;
    connecting=true;setStatus("Joining…");dialog.showModal();showMessage("Connecting to room…");
    joinPanel.hidden=true;activePanel.hidden=false;
    let connection;
    try{
      const endpoint=endpointOf(params.get("server"));await ensureSDK(endpoint);
      const roomId=params.get("room");
      key=roomId?tokenKey(endpoint,roomId):null;
      const token=key&&sessionGet(key);
      if(token){
        try{connection=await reconnectRoom(endpoint,token);}catch{sessionRemove(key);}
      }
      connection??=await connectRoom(endpoint,{roomId,create:!roomId});
      key=tokenKey(endpoint,connection.room.roomId);
      const saveToken=()=>sessionSet(key,connection.room.reconnectionToken);saveToken();
      connection.room.onReconnect(saveToken);
      current=await createOnlineClient(connection,globalThis.Colyseus.Predict,setStatus);
      const url=new URL(location.href);url.searchParams.set("room",connection.room.roomId);url.searchParams.delete("create");
      history.replaceState(history.state,"",url);invite.value=url.href;
      roomLabel.textContent=connection.room.roomId;
      setStatus("Connected");showMessage("");dialog.close();return current;
    }catch(error){
      console.error("Room connection failed",error);
      if(connection)try{await connection.leave();}catch{}
      setStatus("Offline");showMessage(error.message||"Unable to join room. Check the server address and room code.");
      joinPanel.hidden=false;activePanel.hidden=false;roomLabel.textContent="Not connected";invite.hidden=true;document.getElementById("room-copy").hidden=true;
      // No silent creation of a different room on a failed invite.
      return null;
    }finally{connecting=false;}
  }
  function update(count){
    if(current?.connected()){const text="Online · "+(count+1);if(button.textContent!==text)button.textContent=text;}
  }
  return {connect,update,requested,dialog,connecting:()=>connecting};
}
