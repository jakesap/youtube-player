// Only the watch player is eligible. UIApplication and
// UIScene can both notify the same page during a single swipe Home.
export const installPiP = `
if(window===top && /(^|\\.)youtube\\.com$/.test(location.hostname)){
 const mode='picture-in-picture';
 const floating=v=>v.webkitPresentationMode===mode||document.pictureInPictureElement===v;
 let inactive=false, session=null, interrupted=null, audible=null;
 const report=(auto,status)=>window.ReactNativeWebView.postMessage('pip:'+(auto?'auto ':'manual ')+status);
 const video=()=>{
   if(window.reelNative)return;
   return window.reelVideo?.();
 };
 function prepare(e){
   const v=e.target;
   if(v.tagName!=='VIDEO'||window.reelNative)return;
   if(v.paused||v.muted||!v.volume){
     if(v===audible)audible=null;
     return;
   }
   if(v!==video()||v===audible||inactive)return;
   audible=v;
   window.ReactNativeWebView.postMessage('reel:audible');
 }
 for(const name of ['playing','volumechange','pause'])
   document.addEventListener?.(name,prepare,true);
 function finish(s,status){
   if(session!==s)return;
   session=null;
   clearTimeout(s.timer);
   for(const event of ['webkitpresentationmodechanged','enterpictureinpicture','leavepictureinpicture','pause','ended'])
     s.v.removeEventListener(event,s.change);
   report(s.auto,status);
   if(!s.auto&&!s.entered)window.ReactNativeWebView.postMessage('reel:no-pip');
 }
 function recover(s){
   // Never revive a paused video, a dismissed window, or a later user pause.
   if(!s.auto||!s.background||!inactive||s.resumed||s.v.ended||!s.v.paused||
      Date.now()-s.start>1500||session!==s)return;
   s.resumed=true;
   report(true,'resume');
   try{s.v.play().catch(()=>{if(session===s)report(true,'resume blocked')})}catch{}
 }
 function request(s,standard){
   const v=s.v;
   const fail=e=>{
     if(session!==s||s.entered)return;
     if(standard && v.webkitSetPresentationMode)return request(s,false);
     finish(s,e?.name||'unsupported');
   };
   try{
     if(v.disablePictureInPicture)v.disablePictureInPicture=false;
     if(standard){
       v.requestPictureInPicture().then(()=>s.change(),fail);
     }else if(v.webkitSetPresentationMode && v.webkitSupportsPresentationMode?.(mode)!==false){
       v.webkitSetPresentationMode(mode);
     }else fail();
   }catch(e){fail(e)}
 }
 window.reelPiP=auto=>{
   if(auto && inactive)return;
   if(auto){inactive=true;interrupted=null}
   const v=video();
   if(!v)return;
   if(session&&session.v!==v)finish(session,'video changed');
   if(session||floating(v))return;
   if(v.ended||(auto&&(v.paused||v.readyState<1))){
     if(auto)report(true,v.ended?'ended':v.paused?'paused before request':'not ready');
     return;
   }
   begin(v,auto,false);
 };
 function begin(v,auto,retry){
   const s=session={v,auto,start:Date.now(),entered:false,resumed:false,background:retry};
   s.change=e=>{
     if(session!==s)return;
     if(v.ended)return finish(s,'ended');
     if(e?.type==='leavepictureinpicture'||(s.entered&&!floating(v))){
       // A window dismissed by iOS during the Home animation never reached
       // the background. Only this case gets a second presentation attempt.
       if(auto&&inactive&&!s.background&&Date.now()-s.start<1500){
         interrupted=s;
         return finish(s,'closed during swipe');
       }
       return finish(s,'closed');
     }
     if(floating(v)&&!s.entered){
       s.entered=true;
       report(auto,'entered');
     }
     if(e?.type==='pause')recover(s);
   };
   for(const event of ['webkitpresentationmodechanged','enterpictureinpicture','leavepictureinpicture','pause','ended'])
     v.addEventListener(event,s.change);
   s.timer=setTimeout(()=>{
     if(session!==s)return;
     s.change();
     if(session!==s)return;
     if(!s.entered)finish(s,'not confirmed');
     else report(auto,v.paused?'floating paused':'floating playing');
   },2500);
   report(auto,retry?'background retry':'requested');
   if(retry)recover(s);
   request(s,!!v.requestPictureInPicture&&((auto&&!retry)||!v.webkitSetPresentationMode));
 };
 window.reelPiPBackground=()=>{
   if(!inactive)window.reelPiP(true);
   const prior=interrupted;
   interrupted=null;
   if(prior&&!session&&Date.now()-prior.start<1800&&prior.v.isConnected&&
      !prior.v.ended&&!window.reelNative&&!floating(prior.v)){
     begin(prior.v,true,true);
     return;
   }
   const s=session;
   if(!s?.auto||s.background)return;
   s.background=true;
   report(true,(floating(s.v)?'floating ':'inline ')+(s.v.paused?'paused':'playing'));
   recover(s);
 };
 window.reelPiPActive=()=>{
   inactive=false;
   interrupted=null;
   const s=session;
   if(s?.auto&&!floating(s.v))finish(s,s.entered?'closed on return':'no window');
 };
}
true;`;
