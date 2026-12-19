export function player(api,closed){
  const dialog=document.querySelector('#watch');
  const container=document.querySelector('#player');
  const notice=document.querySelector('#playNotice');
  let current, generation=0, pending=Promise.resolve();
  const progress = p => ({ticket:p.ticket,position:p.video?.currentTime,duration:p.video?.duration});
  function stop(){
    generation++;
    const p=current;
    current=null;
    if(p){
      clearInterval(p.timer);
      clearInterval(p.move);
      pending=api('/api/stop',progress(p),true).catch(()=>{});
      p.hls?.destroy();
      if(p.video) {
        p.video.pause();
        p.video.removeAttribute('src');
        p.video.load();
      }
    }
    container.replaceChildren();
  }
  dialog.addEventListener('close',()=>{stop();pending.then(closed);});
  window.addEventListener('pagehide',stop);
  function showError(text){
    stop();
    notice.textContent=text;
  }
  function playHls(p,info) {
    const stage=document.createElement('div');
    stage.className='stage';
    const video=p.video=document.createElement('video');
    video.controls=true;
    video.playsInline=true;
    video.autoplay=true;
    video.disablePictureInPicture=true;
    video.disableRemotePlayback=true;
    video.setAttribute('controlslist','nodownload nofullscreen noremoteplayback');
    video.oncontextmenu=e=>e.preventDefault();
    video.addEventListener('loadedmetadata',()=>{
      if(info.position>0 && info.position<video.duration-2) video.currentTime=info.position;
    },{once:true});
    const mark=document.createElement('div');
    mark.className='watermark';
    mark.textContent=info.watermark;
    stage.append(video,mark);
    if(stage.requestFullscreen){
      const full=document.createElement('button');
      full.className='full';
      full.textContent='Full screen';
      full.onclick=async()=>{
        try {
          if(document.fullscreenElement) await document.exitFullscreen();
          else await stage.requestFullscreen();
        } catch {notice.textContent='Full screen is unavailable here.';}
      };
      stage.onfullscreenchange=()=>{full.textContent=document.fullscreenElement?'Exit full screen':'Full screen';};
      stage.append(full);
    }
    container.append(stage);
    const move=()=>{
      mark.style.left=Math.round(Math.random()*Math.max(0,stage.clientWidth-mark.offsetWidth-12)+6)+'px';
      mark.style.top=(19+Math.random()*45)+'%';
    };
    move();
    p.move=setInterval(move,5000);
    const error=()=>{if(current===p)showError('Could not play this lesson. Close the player and try again.');};
    if(window.Hls?.isSupported()){
      const hls=p.hls=new window.Hls({maxBufferLength:30,maxMaxBufferLength:40});
      hls.on(window.Hls.Events.ERROR,(_,err)=>{if(err.fatal)error();});
      hls.loadSource(info.url);
      hls.attachMedia(video);
    } else if(video.canPlayType('application/vnd.apple.mpegurl')){
      video.onerror=error;
      video.src=info.url;
    } else error();
  }
  return async function open(course){
    const seq=++generation;
    dialog.querySelector('#lessonTitle').textContent=course.title;
    notice.textContent='Opening lesson…';
    dialog.showModal();
    await pending;
    if(seq!==generation)return;
    try{
      const info=await api('/api/play/'+course.id,{});
      if(seq!==generation){await api('/api/stop',{ticket:info.ticket});return;}
      const p=current={ticket:info.ticket};
      notice.textContent='Close this lesson before switching devices.';
      p.timer=setInterval(async()=>{
        try { await api('/api/heartbeat',progress(p)); }
        catch(err){if(current===p)showError(err.message);}
      },15000);
      if(info.mode==='drm'){
        const frame=document.createElement('iframe');
        frame.src=info.url;
        frame.title=course.title;
        frame.allow='encrypted-media; fullscreen; autoplay';
        frame.allowFullscreen=true;
        container.append(frame);
      }else playHls(p,info);
    }catch(err){if(seq===generation)showError(err.message);}
  };
}
