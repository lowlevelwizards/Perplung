// Tiny cached one-shot wildlife sounds. Only after a user gesture; one
// audio context and a few short PCM buffers, no continuous ambient loop.
export function createWildlifeAudio(){
  let context=null,master=null,ready=false;
  const buffers=new Map(),active=new Set();
  function unlock(){
    const Audio=globalThis.AudioContext??globalThis.webkitAudioContext;
    if(!Audio)return;
    try{
      if(!context){context=new Audio();master=context.createGain();master.gain.value=.24;master.connect(context.destination);}
      if(context.state!=="running")context.resume().then(()=>{ready=true;}).catch(()=>{});
      else ready=true;
    }catch{}
  }
  if(typeof document!=="undefined"){
    document.addEventListener("pointerdown",unlock,{passive:true});
    document.addEventListener("keydown",unlock,{passive:true});
  }
  function sample(kind,variant=0){
    const key=kind+variant;if(buffers.has(key))return buffers.get(key);
    const rate=context.sampleRate,duration=kind==="croak"?.38:kind==="splash"?.14:kind==="rustle"?.22:kind==="birdCall"?.54:kind==="birdAlarm"?.36:kind==="wingFlutter"?.19:.09;
    const buffer=context.createBuffer(1,Math.round(rate*duration),rate),data=buffer.getChannelData(0);
    let seed=19853+variant*381,noise=0,phase=0;
    for(let i=0;i<data.length;i++){
      const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const white=seed/2147483648-1;
      noise=noise*.91+white*.09;
      const env=Math.min(1,t/.018)*Math.pow(Math.max(0,1-t/duration),1.6);
      if(kind==="croak"){
        // A rounded, raspy two-pulse throat call (not a pitched melody).
        const pitch=157+variant*21+55*Math.exp(-t*16);
        phase+=Math.PI*2*pitch/rate;
        const pulse=.30+.70*Math.pow(.5+.5*Math.sin(t*Math.PI*10),2);
        data[i]=env*pulse*(.43*Math.sin(phase)+.23*Math.sin(phase*2)+.12*Math.sin(phase*3)+.36*noise)*.68;
      }else if(kind==="birdCall"||kind==="birdAlarm"){
        // Natural short chirps, species-specific pitch contours and pulse
        // shapes. Not a looping melody or separate ambient music.
        const alarm=kind==="birdAlarm",count=alarm?4:[2,3,2][variant],u=t/duration*count,n=Math.floor(u),p=u-n;
        const freq=[2200,3250,1550][variant]*(alarm?1.25+.26*(1-p):1+.24*Math.sin(p*Math.PI*2+n*.7));
        phase+=Math.PI*2*freq/rate;
        const pulse=Math.sin(Math.PI*p)**2;
        data[i]=env*pulse*(Math.sin(phase)*.64+Math.sin(phase*2)*.13+noise*.05)*.42;
      }else if(kind==="wingFlutter"){
        data[i]=env*(white*.23+noise*.77)*(.35+.65*Math.sin(t*70)**2)*.35;
      }else if(kind==="splash"){
        phase+=Math.PI*2*(580-380*t/duration)/rate;
        data[i]=env*(noise*.85+white*.10+Math.sin(phase)*.14)*.5;
      }else if(kind==="rustle")data[i]=env*(white*.50+noise*.50)*.35*(.55+.45*Math.sin(t*90)**2);
      else data[i]=env*noise*.45;
    }
    buffers.set(key,buffer);return buffer;
  }
  function play(kind,distance,pan=0,variant=0){
    const range=kind==="birdCall"||kind==="birdAlarm"?16:11;
    if(!ready||context?.state!=="running"||distance>range||active.size>=5)return;
    const attenuation=Math.max(0,1-distance/range)**2;
    if(attenuation<.015)return;
    const source=context.createBufferSource(),volume=context.createGain();
    source.buffer=sample(kind,variant%3);volume.gain.value=attenuation*(kind==="croak"?.70:kind==="splash"?.30:kind==="rustle"?.15:kind==="rabbitLand"?.075:kind==="birdCall"?.34:kind==="birdAlarm"?.42:kind==="wingFlutter"?.12:.12);
    source.connect(volume);
    const panner=context.createStereoPanner?.();
    if(panner){panner.pan.value=Math.max(-.8,Math.min(.8,pan));volume.connect(panner);panner.connect(master);}
    else volume.connect(master);
    active.add(source);source.onended=()=>{active.delete(source);source.disconnect();volume.disconnect();panner?.disconnect();};source.start();
  }
  return {play};
}
