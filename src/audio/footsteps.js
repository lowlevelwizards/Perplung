// Local presentation only. Fetch once at startup, unlock on a real gesture,
// and reuse the decoded samples for every planted grass step.
const samples=[1,2,3].map(i=>new URL("../../assets/audio/grass-step-03-"+i+".wav",import.meta.url));

export function createGrassFootsteps(surfaceAt,{target=globalThis.document,AudioContext=globalThis.AudioContext??globalThis.webkitAudioContext,fetchAsset=globalThis.fetch,random=Math.random}={}){
  let context=null,buffers=null,decoding=false,resuming=false,last=-1;
  if(!AudioContext||!target||!fetchAsset)return {play(){}};
  const bytes=Promise.all(samples.map(async url=>{
    const response=await fetchAsset(url);
    if(!response.ok)throw Error("Footstep asset unavailable");
    return response.arrayBuffer();
  })).catch(()=>null);
  function unlock(){
    try{
      context??=new AudioContext();
      if(context.state!=="running"&&!resuming){
        resuming=true;
        Promise.resolve(context.resume()).catch(()=>{}).finally(()=>{resuming=false;});
      }
      if(!decoding){
        decoding=true;
        bytes.then(data=>data&&Promise.all(data.map(b=>context.decodeAudioData(b))))
          .then(decoded=>{buffers=decoded;}).catch(()=>{});
      }
    }catch{/* Audio is optional on unsupported or blocked browsers. */}
  }
  // iOS Safari can require a touch/pointer release to unlock audio.
  for(const event of ["pointerdown","pointerup","touchend","keydown","click"])
    target.addEventListener(event,unlock,{capture:true,passive:true});

  function play(point,speed,supportId){
    if(!buffers||context.state!=="running"||supportId!=="ground"||speed<=.08||surfaceAt(point.x,point.z).kind!=="grass")return;
    // Pick uniformly from all samples except the last one.
    let index=Math.floor(random()*(buffers.length-(last<0?0:1)));
    if(last>=0&&index>=last)index++;
    last=index;
    const source=context.createBufferSource(),gain=context.createGain();
    source.buffer=buffers[index];
    source.playbackRate.value=.95+random()*.10;
    gain.gain.value=.13+.19*Math.min(1,speed/2.6);
    source.connect(gain);gain.connect(context.destination);
    source.onended=()=>{source.disconnect();gain.disconnect();};
    source.start();
  }
  return {play};
}
