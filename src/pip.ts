export const installPiP = `
if(window===top && /(^|\\.)youtube\\.com$/.test(location.hostname)){
 const mode='picture-in-picture';
 const floating=v=>v.webkitPresentationMode===mode||document.pictureInPictureElement===v;
 let session=null, audible=null;
 const report=status=>window.ReactNativeWebView.postMessage('pip:manual '+status);
 const video=()=>window.reelVideo?.();
 function prepare(e){
   const v=e.target;
   if(v.tagName!=='VIDEO')return;
   if(v.paused||v.muted||!v.volume){
     if(v===audible)audible=null;
     return;
   }
   if(v!==video()||v===audible)return;
   audible=v;
   window.ReactNativeWebView.postMessage('reel:audible');
 }
 for(const name of ['playing','volumechange','pause'])
   document.addEventListener?.(name,prepare,true);
 function finish(s,status){
   if(session!==s)return;
   session=null;
   clearTimeout(s.timer);
   for(const event of ['webkitpresentationmodechanged','enterpictureinpicture','leavepictureinpicture','ended'])
     s.v.removeEventListener(event,s.change);
   report(status);
   if(!s.entered)window.ReactNativeWebView.postMessage('reel:no-pip');
 }
 function request(s){
   const v=s.v;
   const fail=e=>{
     if(session===s&&!s.entered)finish(s,e?.name||'unsupported');
   };
   try{
     if(v.disablePictureInPicture)v.disablePictureInPicture=false;
     if(!v.webkitSetPresentationMode && v.requestPictureInPicture){
       v.requestPictureInPicture().then(()=>s.change(),fail);
     }else if(v.webkitSetPresentationMode && v.webkitSupportsPresentationMode?.(mode)!==false){
       v.webkitSetPresentationMode(mode);
     }else fail();
   }catch(e){fail(e)}
 }
 window.reelEnterPiP=()=>{
   const v=video();
   if(!v)return;
   if(session&&session.v!==v)finish(session,'video changed');
   if(session||floating(v)||v.ended)return;
   const s=session={v,entered:false};
   s.change=e=>{
     if(session!==s)return;
     if(v.ended)return finish(s,'ended');
     if(e?.type==='leavepictureinpicture'||(s.entered&&!floating(v))){
       return finish(s,'closed');
     }
     if(floating(v)&&!s.entered){
       s.entered=true;
       report('entered');
     }
   };
   for(const event of ['webkitpresentationmodechanged','enterpictureinpicture','leavepictureinpicture','ended'])
     v.addEventListener(event,s.change);
   s.timer=setTimeout(()=>{
     if(session!==s)return;
     s.change();
     if(session!==s)return;
     if(!s.entered)finish(s,'not confirmed');
     else report(v.paused?'floating paused':'floating playing');
   },2500);
   report('requested');
   request(s);
 };
}
true;`;
