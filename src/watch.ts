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

// Keep one media source in the watch page, including for HLS and fullscreen.
export const monitor = `
if(window===top && location.pathname==='/watch' && !window.reelFullscreen && /(^|\\.)youtube\\.com$/.test(location.hostname)){
 let previous='',previousTitle='';
 const post=message=>window.ReactNativeWebView.postMessage(message);
 let fullscreen=false, addedControls=null, confirmation;
 function resetControls(){
   if(addedControls)addedControls.controls=false;
   addedControls=null;
 }
 function changed(active){
   if(confirmation!==undefined){
     clearTimeout(confirmation);
     confirmation=undefined;
   }
   if(!active)resetControls();
   if(active===fullscreen)return;
   fullscreen=active;
   post(active?'reel:fullscreen':'reel:inline');
 }
 // WebKit presents its media controller outside the DOM fullscreen API.
 document.addEventListener('webkitbeginfullscreen',()=>changed(true),true);
 document.addEventListener('webkitendfullscreen',()=>changed(false),true);
 document.addEventListener('webkitpresentationmodechanged',event=>{
   if(event.target===window.reelVideo())changed(event.target.webkitPresentationMode==='fullscreen');
 },true);
 document.addEventListener('fullscreenchange',()=>changed(!!document.fullscreenElement));
 window.addEventListener?.('pagehide',()=>changed(false));
 function failed(){
   resetControls();
   post('reel:no-fullscreen');
 }
 window.reelFullscreen=()=>{
   const video=window.reelVideo();
   if(!video)return failed();
   try{
     if(video.webkitEnterFullscreen){
       video.webkitEnterFullscreen();
       // WebKit can present the player before delivering its begin event.
       if(!fullscreen){
         changed(true);
         confirmation=setTimeout(()=>{
           if(video.webkitDisplayingFullscreen===true || video.webkitPresentationMode==='fullscreen')return;
           changed(false);
         },2000);
       }
       return;
     }
     // Chromium needs controls on the video itself when it leaves the page.
     if(!video.controls){
       addedControls=video;
       video.controls=true;
     }
     video.requestFullscreen().then(()=>{
       if(document.fullscreenElement)changed(true);
     },failed);
   }catch{failed()}
 };
 // Request fullscreen synchronously while the tap still grants user activation.
 document.addEventListener('click',e=>{
   if(fullscreen)return;
   if(e.target?.closest?.('.ytp-fullscreen-button,ytm-fullscreen-button-renderer,.fullscreen-icon,[aria-label="Enter fullscreen"],[aria-label="Full screen"]')){
     e.preventDefault();
     e.stopImmediatePropagation();
     window.reelFullscreen();
     return;
   }
   // Only the bare picture can trigger YouTube's click-to-pause shortcut.
   // Let the site's buttons and gesture overlays handle their own taps.
   if(!e.target?.matches?.('video,.html5-video-container,#movie_player'))return;
   const video=window.reelVideo();
   if(!video||video.paused||video.controls||!e.target.contains(video))return;
   e.preventDefault();
   e.stopImmediatePropagation();
   const player=video.closest('#movie_player');
   if(player?.classList.contains('ytp-autohide'))player.showControls?.();
   else player?.hideControls?.();
 },true);
 let current, bounds, frame=0;
 window.reelVideo=()=>current?.isConnected ? current :
   (current=document.querySelector('#movie_player video')||document.querySelector('video'));
 function update(){
   const video=window.reelVideo();
   if(!video)return;
   if(!video.closest('.ad-showing,.ad-interrupting')){
     if(video.muted)video.muted=false;
     if(video.volume===0)video.volume=1;
   }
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
 document.addEventListener('scrollend',layout,true);
 // A low frequency check catches late metadata and replacement media elements.
 setInterval(()=>{
   if(!current?.isConnected||!bounds||document.title!==previousTitle)update();
 },1500);
}
true;`;
