export const dockHeight = 64;
export const dockGap = 8;
export const miniBottom = dockHeight + 2 * dockGap;
export const tabs = [
  { label: "Home", path: "/", icon: "house", selected: "house.fill" },
  {
    label: "Subscriptions",
    path: "/feed/subscriptions",
    icon: "play.rectangle.on.rectangle",
    selected: "play.rectangle.on.rectangle.fill",
  },
  {
    label: "You",
    path: "/feed/you",
    icon: "person.crop.circle",
    selected: "person.crop.circle.fill",
  },
] as const;

export function dockPath(value: string) {
  try {
    const { protocol, hostname, pathname } = new URL(value);
    if (
      protocol !== "https:" ||
      !["youtube.com", "m.youtube.com", "www.youtube.com"].includes(hostname)
    )
      return null;
    return pathname === "/feed/library" ? "/feed/you" : pathname;
  } catch {
    return null;
  }
}

// Hide only the site's navigation. Keep its links in the DOM so YouTube can
// route taps internally, including account-specific versions of the You tab.
export const hideWebDock = `
if(window===top && ['m.youtube.com','www.youtube.com','youtube.com'].includes(location.hostname)){
 const mount=()=>{
   const style=document.createElement('style');
   style.textContent='ytm-pivot-bar-renderer,ytm-pivot-bar-item-renderer,ytm-pivot-bar,ytm-bottom-navigation-renderer,.pivot-bar,.pivot-bar-container{display:none!important} body{padding-bottom:${miniBottom}px!important}';
   document.documentElement.appendChild(style);
 };
 if(document.documentElement)mount();
 else document.addEventListener('DOMContentLoaded',mount,{once:true});
}
true;`;

export function selectTab(path: (typeof tabs)[number]["path"]) {
  return `
 (()=>{
   const path=${JSON.stringify(path)};
   if(location.pathname===path||(path==='/feed/you'&&location.pathname==='/feed/library')){window.scrollTo({top:0,behavior:'smooth'});return}
   const link=Array.from(document.querySelectorAll('ytm-pivot-bar-renderer a,ytm-pivot-bar-item-renderer a,.pivot-bar a')).find(a=>a.pathname===path||(path==='/feed/you'&&a.pathname==='/feed/library'));
   if(link)link.click();
   else location.assign('https://m.youtube.com'+path);
 })();true;`;
}

export type TabPath = (typeof tabs)[number]["path"];

export function newTab(path: TabPath) {
  const source = { uri: "https://m.youtube.com" + path };
  return { path, source, url: source.uri, back: false, failed: false };
}

type Page = ReturnType<typeof newTab>;

export function visitTab(pages: Page[], next: TabPath) {
  // Only retain feeds. Leaving a channel should not reopen it
  // the next time the user asks for that feed.
  const feeds = pages.filter((p) => dockPath(p.url) === p.path && !p.failed);
  return feeds.some((p) => p.path === next) ? feeds : [...feeds, newTab(next)];
}

export function previewScript(active: boolean, watching: boolean) {
  return `
    window.reelActive=${active};
    window.reelWatching=${watching};
    if(!window.reelPreviewGuard){
      window.reelPreviewGuard=v=>{
        if(!(v instanceof HTMLMediaElement)||v.paused)return;
        if(!window.reelActive||window.reelWatching||location.pathname.startsWith('/shorts/'))v.pause();
      };
      document.addEventListener('play',e=>window.reelPreviewGuard(e.target),true);
    }
    document.querySelectorAll('video,audio').forEach(window.reelPreviewGuard);
    true;`;
}
