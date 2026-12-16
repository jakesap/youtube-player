// Accept only watch links. Channel links and navigation stay in the browser.
export function watchURL(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "com.jakesap.reelplayer:" && url.hostname === "watch")
      return watchURL("https://m.youtube.com/watch" + url.search);
    if (
      url.protocol !== "https:" ||
      !["m.youtube.com", "www.youtube.com", "youtube.com"].includes(
        url.hostname,
      ) ||
      url.pathname !== "/watch" ||
      !/^[\w-]{11}$/.test(url.searchParams.get("v") || "")
    )
      return;
    return "https://m.youtube.com/watch" + url.search;
  } catch {
    return;
  }
}

export function streamType(value: unknown) {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".googlevideo.com") ||
      url.username ||
      url.password ||
      url.port
    )
      return;
    return url.pathname.includes("/hls") || url.pathname.endsWith(".m3u8")
      ? "hls"
      : undefined;
  } catch {
    return;
  }
}

// YouTube often handles taps in its own router before WKNavigationDelegate.
export const taps = `
if(window === top && /(^|\\.)youtube\\.com$/.test(location.hostname)){
 window.addEventListener('click', event=>{
   const a = event.composedPath().find(node=>node instanceof HTMLAnchorElement);
   if(!a || !/^https:\\/\\/(m\\.|www\\.)?youtube\\.com\\/watch\\?/.test(a.href)) return;
   if(!/^[\\w-]{11}$/.test(new URL(a.href).searchParams.get('v')||''))return;
   window.ReactNativeWebView.postMessage('watch:'+a.href);
   event.preventDefault();
   event.stopImmediatePropagation();
 },true);
}
true;`;

// Keep the watch page active for comments, recommendations and protected media.
// Fixed-resolution MP4s can cap playback at 360p and compete with the page for bandwidth.
export const monitor = `
if(window===top && location.pathname==='/watch' && /(^|\\.)youtube\\.com$/.test(location.hostname)){
 let offered=false, previous='',previousTitle='';
 document.addEventListener('click',e=>{
   if(!e.target?.closest?.('.ytp-fullscreen-button,ytm-fullscreen-button-renderer,.fullscreen-icon'))return;
   e.preventDefault();
   e.stopImmediatePropagation();
   window.ReactNativeWebView.postMessage('reel:expand');
 },true);
 let current, bounds, frame=0;
 window.reelVideo=()=>current?.isConnected ? current :
   (current=document.querySelector('#movie_player video')||document.querySelector('video'));
 document.addEventListener('play',e=>{
   if(window.reelNative && e.target instanceof HTMLMediaElement)e.target.pause()
 },true);
 function update(){
   const video=window.reelVideo();
   if(!video)return;
   if(!window.reelNative && !video.closest('.ad-showing,.ad-interrupting')){
     if(video.muted)video.muted=false;
     if(video.volume===0)video.volume=1;
   }
   if(window.reelStage && !window.reelNative && document.documentElement?.hasAttribute('data-reel-controls')!==false){
     const cc=document.querySelector('.ytp-subtitles-button');
     const end=video.buffered?.length ? video.buffered.end(video.buffered.length-1) : 0;
     window.ReactNativeWebView.postMessage('clock:'+JSON.stringify({
       time:video.currentTime,duration:video.duration,buffer:end,rate:video.playbackRate,
       captions:cc?.getAttribute('aria-pressed')==='true'||!!document.querySelector('.ytp-caption-segment')||video.textTracks?.[0]?.mode==='showing',
       waiting:video.readyState<3&&!video.paused
     }));
   }
   const response=window.ytInitialPlayerResponse;
   const streams=response?.streamingData;
   if(!bounds){
     const element=video.closest('#movie_player')||video;
     const rect=element.getBoundingClientRect();
     if(!rect.width || !rect.height)return;
     if(resize && observed!==element){
       resize.disconnect();
       resize.observe(element);
       observed=element;
     }
     bounds=rect;
   }
   const rect=bounds;
   previousTitle=document.title;
   const state={playing:!video.paused,title:document.title.replace(/ - YouTube$/,''),
     y:Math.round(rect.y),height:Math.round(rect.height),width:innerWidth};
   if(!offered && streams && !new URL(location.href).searchParams.has('list')){
     offered=true;
     state.url=streams.hlsManifestUrl;
   }
   const msg=JSON.stringify(state);
   if(previous!==msg){
     previous=msg;
     window.ReactNativeWebView.postMessage('media:'+msg);
   }
 }
 // Re-measure only when the player actually moves or changes size.
 let observed;
 function layout(){
   if(frame)return;
   frame=requestAnimationFrame(()=>{frame=0;bounds=null;update()});
 }
 const resize=typeof ResizeObserver==='function'?new ResizeObserver(layout):null;
 for(const event of ['loadedmetadata','play','pause','volumechange','ended','playing']){
   document.addEventListener(event,e=>{
     if(e.target.tagName!=='VIDEO')return;
     if(event==='loadedmetadata'||event==='play'){current=null;layout()}
     else update();
   },true);
 }
 document.addEventListener('scroll',()=>{
   if(window.reelNative&&!window.reelStage)layout();
 },{passive:true,capture:true});
 document.addEventListener('scrollend',layout,true);
 window.reelLayout=layout;
 window.reelRefresh=update;
 // A low frequency check catches late metadata and replacement media elements.
 setInterval(()=>{
   if(!current?.isConnected||!bounds||!offered||document.title!==previousTitle)update();
 },1500);
 document.addEventListener('timeupdate',()=>{
   if(window.reelStage&&!window.reelNative&&document.documentElement.hasAttribute('data-reel-controls'))update();
 },true);
}
true;`;

// Keep the actual media element in its document. Reparenting can reset playback.
export const webFullscreen = `
(()=>{
 if(window.reelStage)return;
 const style=document.createElement('style');
 style.textContent=[
 'html,body{background:#000!important;overflow:hidden!important}',
 'body *{visibility:hidden!important}',
 'body *:has(video){transform:none!important;contain:none!important;clip-path:none!important;overflow:visible!important;filter:none!important}',
 '#movie_player,body video{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;background:#000!important}',
 'body video{visibility:visible!important;object-fit:contain!important}',
 'body video::-webkit-media-controls{display:none!important}',
 'html[data-reel-fill] body video{object-fit:cover!important}',
 'html[data-reel-controls] .ytp-caption-window-container{transform:translateY(-44px)!important}',
 '.ytp-caption-window-container,.ytp-caption-window-container *,.caption-window,.caption-window *{visibility:visible!important}'
 ].join('');
 window.reelStage=style;
 document.documentElement.appendChild(style);
 window.reelLayout?.();
})();true;`;

export const exitWebFullscreen = `
window.reelStage?.remove();
window.reelStage=null;
window.reelLayout?.();
document.documentElement.removeAttribute('data-reel-fill');
document.documentElement.removeAttribute('data-reel-controls');
true;`;

// After a seek, later buffered ranges can be separated from the playhead by a gap.
export const inspectQuality = `
const p=document.querySelector('#movie_player');
let ahead=0;
for(let i=0;i<(v?.buffered.length||0);i++){
  if(v.buffered.start(i)<=v.currentTime && v.currentTime<v.buffered.end(i)){
    ahead=v.buffered.end(i)-v.currentTime;
    break;
  }
}
window.ReactNativeWebView.postMessage('quality:'+JSON.stringify({
  levels:p?.getAvailableQualityLevels?.()||[],
  width:v?.videoWidth,height:v?.videoHeight,ahead:v?ahead:null
}));
`;

export const toggleCaptions = `
const p=document.querySelector('#movie_player');
const button=document.querySelector('.ytp-subtitles-button');
if(button && !button.disabled)button.click();
else if(p?.toggleSubtitles)p.toggleSubtitles();
else if(v?.textTracks.length){
 const t=v.textTracks[0];t.mode=t.mode==='showing'?'hidden':'showing';
}else window.ReactNativeWebView.postMessage('reel:no-cc');
`;
