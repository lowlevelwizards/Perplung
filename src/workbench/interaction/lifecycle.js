// One owner for a held world gesture. Pointer picking supplies normalized
// progress, this controller serializes release/cancel/commit. Invalidation
// prevents an old pointer completing after movement or a mode switch.
export function createHoldLifecycle(){
  let active=null,epoch=0;
  function reserve(kind,{duration,valid=()=>true,start,progress,complete,cancel,hint}){
    active?.stop();const version=++epoch;
    let started=false,finished=false;
    const job={kind,stop};
    const current=()=>!finished&&version===epoch&&(active===job||!active&&!started)&&valid();
    function stop(){
      if(finished)return;
      finished=true;
      if(active===job){active=null;cancel?.();}
      else if(!started&&version===epoch&&!active)cancel?.();
    }
    return {
      duration,
      update(value){
        if(!current())return false;
        if(!started){started=true;active=job;start?.();}
        progress?.(value);return true;
      },
      complete(){
        if(!current()||active!==job){stop();return;}
        finished=true;active=null;complete?.();
      },
      cancel:stop,
      hint(){if(finished&&version===epoch&&!active&&valid())hint?.();}
    };
  }
  return {
    reserve,is:kind=>active?.kind===kind,
    get busy(){return !!active;},
    interrupt(){epoch++;active?.stop();}
  };
}

// Shared stall watchdog for a committed approach. Each verb still owns its
// authored reach, tolerance and pace; no competing path or movement owner.
export function approachStalled(intent,distance,dt,improvement,timeout){
  if(intent.bestDistance==null||distance<intent.bestDistance-improvement){
    intent.bestDistance=distance;intent.stalled=0;return false;
  }
  intent.stalled=(intent.stalled??0)+dt;
  return intent.stalled>timeout;
}

// The selected item at gesture/approach start is the only item that may be
// used at commit, even if a replicated inventory update replaces its slot.
export const sameSlotItem=(slots,index,id)=>id!=null&&slots[index]?.id===id;
