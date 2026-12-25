// Local transport has the same authenticated command boundary as a room.
export function createLocalClient(session,id="local"){
  const player=session.join(id);
  return {
    id,player:()=>player,world:()=>session.state,motion:()=>player.motion,
    command:cmd=>session.command(id,player.lastSequence+1,cmd),
    stop:()=>session.input(id,{x:0,z:0}),
    // Studio tuning is explicitly local; no equivalent network command.
    configure:values=>Object.assign(player.settings,values),settings:()=>player.settings,
    move(dt,direction,faceOnly,view,jumpId=0){
      session.input(id,{x:direction.x,z:direction.z,faceOnly,jumpId});
      return session.move(id,view);
    },
    tick:()=>session.tick(),snapshot:()=>session.snapshot(),checkpoint:()=>session.checkpoint()
  };
}
