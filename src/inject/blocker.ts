import type { Rules } from "../rules";

export function install(rules: Rules, filters: string[]) {
  if (!/(^|\.)youtube\.com$/.test(location.hostname)) return;
  const attempt = (fn: () => void) => {
    try {
      fn();
    } catch {}
  };
  const report = (type: string) =>
    attempt(() => (window as any).ReactNativeWebView.postMessage(type));
  const paths = rules.paths.map((path) => path.split("."));
  const parse = JSON.parse;
  const cards = new Set(rules.cards);
  // Filter whole feed entries, never the channel metadata or action buttons
  // inside a video. Keep structural rows and continuation tokens for scrolling.
  const nonVideos = new Set([
    "reelShelfRenderer", "reelItemRenderer", "shortsLockupViewModel",
    "shortsLockupViewModelV2", "shortsShelfRenderer", "shortsVideoRenderer",
    "backstagePostThreadRenderer", "backstagePostRenderer", "postRenderer",
    "postThreadRenderer", "communityPostRenderer", "postViewModel",
    "channelRenderer", "compactChannelRenderer", "gridChannelRenderer",
    "playlistRenderer", "compactPlaylistRenderer", "gridPlaylistRenderer",
    "radioRenderer", "compactRadioRenderer", "gridRadioRenderer",
    "showRenderer", "promotedVideoRenderer", "playlistWithContextRenderer",
    "channelWithContextRenderer", "radioWithContextRenderer", "compactStationRenderer",
    "searchRefinementCardRenderer", "recognitionShelfRenderer",
    "clarificationRenderer", "statementBannerRenderer", "feedNudgeRenderer",
    "inlineSurveyRenderer", "brandVideoShelfRenderer", "adSlotRenderer",
  ]);
  const videoKeys = [
    "videoRenderer", "compactVideoRenderer", "videoWithContextRenderer",
    "gridVideoRenderer", "playlistVideoRenderer", "playlistPanelVideoRenderer",
    "videoCardRenderer", "lockupViewModel", "movieRenderer", "compactMovieRenderer",
  ];
  function hideEntry(item: any) {
    const content = item.richItemRenderer?.content ?? item.richSectionRenderer?.content ?? item;
    const tab = content.tabRenderer ?? content.tabViewModel;
    const chip = content.chipCloudChipRenderer ?? content.chipViewModel;
    const label = tab?.title ?? tab?.tabTitle ?? chip?.text?.simpleText ??
      chip?.text?.runs?.[0]?.text ?? chip?.text;
    if (typeof label === "string" && /^(shorts|posts|community|playlists|channels|mixes)$/i.test(label.trim()))
      return true;
    if (tab?.endpoint?.commandMetadata?.webCommandMetadata?.url?.endsWith("/shorts")) return true;
    const key = Object.keys(content).find(k => nonVideos.has(k) || videoKeys.includes(k));
    if (!key) {
      if (item.richItemRenderer) return !content.continuationItemRenderer;
      return false;
    }
    if (nonVideos.has(key)) return true;
    const video = content[key];
    if (!video) return false;
    if (key === "lockupViewModel" && video.contentType &&
        video.contentType !== "LOCKUP_CONTENT_TYPE_VIDEO") return true;
    const endpoint = video.navigationEndpoint ?? video.rendererContext?.commandContext?.onTap?.innertubeCommand;
    return !!endpoint?.reelWatchEndpoint ||
      endpoint?.commandMetadata?.webCommandMetadata?.webPageType === "WEB_PAGE_TYPE_SHORTS" ||
      /^(?:https?:\/\/[^/]+)?\/shorts(?:[/?#]|$)/.test(endpoint?.commandMetadata?.webCommandMetadata?.url ?? "") ||
      video.thumbnailOverlays?.some?.((overlay: any) => overlay.thumbnailOverlayTimeStatusRenderer?.style === "SHORTS");
  }
  const cardKeys = [...rules.cards, ...nonVideos, "richItemRenderer", "lockupViewModel",
    "chipCloudChipRenderer", "chipViewModel", "tabRenderer", "tabViewModel",
    "reelWatchEndpoint", "SHORTS", "WEB_PAGE_TYPE_SHORTS", "richSectionRenderer",
  ].map((key) => JSON.stringify(key)).concat("/shorts/");
  const adKeys = paths.map((path) => JSON.stringify(path[path.length - 1]));
  const hasCards = (text: string) => cardKeys.some((key) => text.includes(key));
  const needsFilter = (text: string) =>
    adKeys.some((key) => text.includes(key)) || hasCards(text);

  function prune(data: any, deep = false) {
    if (!data || typeof data !== "object") return false;
    let changed = false;
    for (const [first, second] of paths) {
      const parent = second ? data[first] : data;
      const key = second || first;
      if (parent && typeof parent === "object" && Object.hasOwn(parent, key)) {
        delete parent[key];
        changed = true;
      }
    }
    if (deep) {
      const seen = new WeakSet();
      function visit(obj: any): boolean {
        if (!obj || typeof obj !== "object" || seen.has(obj)) return false;
        seen.add(obj);
        if (Array.isArray(obj)) {
          for (let i = obj.length - 1; i >= 0; i--) {
            if ((obj[i] && typeof obj[i] === "object" && hideEntry(obj[i])) || visit(obj[i])) {
              obj.splice(i, 1);
              changed = true;
            }
          }
        } else {
          // Remove empty shelf headings left after filtering mixed rows.
          const shelf = obj.richShelfRenderer ?? obj.shelfRenderer ?? obj.horizontalCardListRenderer;
          for (const key of Object.keys(obj)) {
            if (cards.has(key)) return true;
            if (visit(obj[key])) {
              if (key === "richShelfRenderer" || key === "shelfRenderer" || key === "richSectionRenderer") return true;
              delete obj[key];
              changed = true;
              if (!Object.keys(obj).length) return true;
            }
          }
          const rows = shelf?.contents ?? shelf?.cards ?? shelf?.content?.horizontalListRenderer?.items ??
            shelf?.content?.verticalListRenderer?.items ?? shelf?.content?.expandedShelfContentsRenderer?.items;
          if (Array.isArray(rows) && !rows.length) return true;
          if (obj.richSectionRenderer && !obj.richSectionRenderer.content) return true;
        }
        return false;
      }
      visit(data);
    }
    if (changed) report("pruned");
    return changed;
  }

  for (const key of ["ytInitialPlayerResponse", "ytInitialData"])
    attempt(() => {
      let value = (window as any)[key];
      Object.defineProperty(window, key, {
        configurable: true,
        enumerable: true,
        get: () => value,
        set(next) {
          value = next;
          attempt(() => prune(next, key === "ytInitialData"));
        },
      });
      prune(value, key === "ytInitialData");
    });
  attempt(() => {
    JSON.parse = function (text, reviver) {
      const result = parse(text, reviver);
      attempt(() => prune(result));
      return result;
    };
  });

  const api = /\/youtubei\/v1\/(player|next|browse|search)(?:[?#/]|$)/;
  const blocked = filters.map((filter) => new RegExp(filter, "i"));
  function isAd(url: string) {
    if (!blocked.some((re) => re.test(url))) return false;
    report("blocked");
    return true;
  }
  attempt(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      let url = "";
      attempt(() => {
        url = new URL(
          input instanceof Request ? input.url : String(input),
          location.href,
        ).href;
      });
      if (isAd(url)) return new Response(null, { status: 204 });
      const response = await original(input, init);
      if (api.test(url) && response.ok)
        try {
          const text = await response.clone().text();
          if (!needsFilter(text)) return response;
          const data = parse(text);
          if (prune(data, hasCards(text)))
            return new Response(JSON.stringify(data), {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            });
        } catch {}
      return response;
    };
  });
  attempt(() => {
    const proto = XMLHttpRequest.prototype;
    const open = proto.open;
    const send = proto.send;
    const urls = new WeakMap<XMLHttpRequest, string>();
    const cache = new WeakMap<XMLHttpRequest, unknown>();
    proto.open = function (
      this: XMLHttpRequest,
      ...args: Parameters<typeof open>
    ) {
      urls.delete(this);
      cache.delete(this);
      attempt(() =>
        urls.set(this, new URL(String(args[1]), location.href).href),
      );
      return open.apply(this, args);
    } as typeof open;
    proto.send = function (body) {
      if (isAd(urls.get(this) || "")) {
        this.abort();
        this.dispatchEvent(new Event("error"));
        this.dispatchEvent(new Event("loadend"));
        return;
      }
      return send.call(this, body);
    };
    for (const key of ["responseText", "response"]) {
      const descriptor = Object.getOwnPropertyDescriptor(proto, key);
      if (!descriptor?.get) continue;
      Object.defineProperty(proto, key, {
        ...descriptor,
        get(this: XMLHttpRequest) {
          const raw = descriptor.get!.call(this);
          if (this.readyState !== 4 || !api.test(urls.get(this) || ""))
            return raw;
          if (cache.has(this)) return cache.get(this);
          try {
            if (typeof raw === "string" && !needsFilter(raw)) {
              cache.set(this, raw);
              return raw;
            }
            const data = typeof raw === "string" ? parse(raw) : raw;
            const changed = prune(
              data,
              typeof raw === "string"
                ? hasCards(raw)
                : !urls.get(this)?.includes("/youtubei/v1/player"),
            );
            cache.set(
              this,
              changed && typeof raw === "string" ? JSON.stringify(data) : raw,
            );
            return cache.get(this);
          } catch {
            return raw;
          }
        },
      });
    }
  });

  attempt(() => {
    for (const [key, value] of [
      ["hidden", false],
      ["visibilityState", "visible"],
    ] as const)
      Object.defineProperty(document, key, {
        configurable: true,
        get: () => value,
      });
    window.addEventListener(
      "visibilitychange",
      (e) => e.stopImmediatePropagation(),
      true,
    );
  });
  // YouTube can change routes without a WebView navigation request.
  attempt(() => {
    if (window !== top) return;
    const shorts = /(?:^|\/)shorts(?:\/|$)/;
    window.addEventListener("click", (event) => {
      const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);
      if (!(link instanceof HTMLAnchorElement) || !shorts.test(link.pathname) ||
          !/(^|\.)youtube\.com$/.test(link.hostname)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    const guard = () => {
      if (shorts.test(location.pathname)) location.replace("/");
    };
    document.addEventListener("yt-navigate-finish", guard);
    window.addEventListener("popstate", guard);
    guard();
  });
  function mount() {
    attempt(() => {
      const style = document.createElement("style");
      style.textContent =
        "button,a,[role=button]{touch-action:manipulation}" +
        [
          "ytm-reel-shelf-renderer", "ytm-reel-item-renderer", "ytm-shorts-lockup-view-model",
          "ytm-shorts-lockup-view-model-v2", "ytm-shorts-shelf-renderer", "ytm-shorts-player",
          "ytm-backstage-post-thread-renderer", "ytm-backstage-post-renderer", "ytm-post-renderer",
          "ytm-channel-with-context-renderer", "ytm-playlist-with-context-renderer", "ytm-radio-with-context-renderer",
          "ytm-channel-renderer", "ytm-compact-channel-renderer", "ytm-playlist-renderer",
          "ytm-compact-playlist-renderer", "ytm-radio-renderer", "ytm-compact-radio-renderer",
          "ytm-rich-section-renderer:has(ytm-reel-shelf-renderer)",
          "ytm-rich-item-renderer:has(ytm-backstage-post-thread-renderer,ytm-post-renderer)",
          'a:is([href^="/shorts/"],[href^="/shorts?"],[href="/shorts"],[href*="youtube.com/shorts/"],[href$="/shorts"])',
          ':is(ytm-rich-item-renderer,ytm-video-with-context-renderer,ytm-compact-video-renderer,yt-lockup-view-model):has(a[href^="/shorts/"],a[href*="youtube.com/shorts/"])',
          ':is(ytm-chip-cloud-chip-renderer,yt-chip-cloud-chip-view-model,ytm-tab-renderer,[role="tab"]):is([aria-label="Shorts" i],:has([aria-label="Shorts" i],a[href$="/shorts"]))',
          ...rules.hide,
        ]
          .map((selector) => selector + "{display:none!important}")
          .join("");
      document.documentElement.appendChild(style);
    });
    if (!rules.state.length) return;
    const stateSelector = rules.state.join(",");
    const skipSelector = rules.skip.join(",");
    let current: HTMLVideoElement | undefined;
    let timer = 0;
    let muted: HTMLVideoElement | undefined;
    const check = () => {
      timer = 0;
      attempt(() => {
        const player = current?.isConnected && current.closest(stateSelector);
        const video = player ? current : undefined;
        if (muted && muted !== video) {
          muted.muted = false;
          muted = undefined;
        }
        if (!player) return;
        if (video && !video.muted) {
          muted = video;
          video.muted = true;
        }
        if (video && Number.isFinite(video.duration))
          attempt(() => {
            video.currentTime = video.duration;
          });
        if (skipSelector)
          player.querySelector<HTMLElement>(skipSelector)?.click();
        schedule();
      });
    };
    function schedule() {
      if (!timer) timer = window.setTimeout(check, 200);
    }
    // Watch the current video's ancestors only. Feed mutations, elapsed time
    // labels, subtitles and unrelated Shorts should never schedule an ad scan.
    const observer = new MutationObserver(schedule);
    function track(video: HTMLVideoElement) {
      if (current !== video) {
        observer.disconnect();
        current = video;
        for (let el: Element | null = video; el; el = el.parentElement) {
          observer.observe(el, {
            attributes: true,
            attributeFilter: ["class"],
          });
        }
      }
      schedule();
    }
    for (const event of ["play", "loadedmetadata"]) {
      document.addEventListener(
        event,
        (e) => {
          if (
            e.target instanceof HTMLVideoElement &&
            (event === "play" || !current?.isConnected || current.paused)
          )
            track(e.target);
        },
        true,
      );
    }
    const existing = document.querySelector("video");
    if (existing) track(existing);
  }
  if (document.documentElement) attempt(mount);
  else
    document.addEventListener("readystatechange", () => attempt(mount), {
      once: true,
    });
}
