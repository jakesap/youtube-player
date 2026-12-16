import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import script from "../src/script.ts";
import { valid, networkList } from "../src/rules.ts";
import rules from "../rules.json" with { type: "json" };
import player from "./player.json" with { type: "json" };

function page(body = player, fail = false) {
  class XHR {
    readyState = 4;
    open() {}
    get responseText() {
      return JSON.stringify(body);
    }
    get response() {
      return this.responseText;
    }
  }
  const ctx = vm.createContext({
    document: {},
    location: new URL("https://m.youtube.com/"),
    URL,
    Response,
    Request,
    XMLHttpRequest: XHR,
    fetch: async () =>
      new Response(JSON.stringify(body), { headers: { test: "kept" } }),
    addEventListener() {},
    rules,
    filters: networkList(rules).map((r) => r.trigger["url-filter"]),
  });
  vm.runInContext(
    "window=globalThis; try{" +
      script +
      (fail ? "throw Error();" : "") +
      "ReelFilter.install(rules,filters)}catch{}",
    ctx,
  );
  return ctx;
}
test("initial and parsed responses preserve playback and captions", () => {
  const ctx = page();
  ctx.ytInitialPlayerResponse = structuredClone(player);
  const parsed = vm.runInContext(
    "JSON.parse(" + JSON.stringify(JSON.stringify(player)) + ")",
    ctx,
  );
  for (const data of [ctx.ytInitialPlayerResponse, parsed]) {
    assert.deepEqual(Object.keys(data), [
      "streamingData",
      "captions",
      "playerResponse",
    ]);
    assert.deepEqual(Object.keys(data.playerResponse), ["videoDetails"]);
  }
});
test("fetch removes promoted cards only on API endpoints", async () => {
  const body = { items: [{ adSlotRenderer: {} }, { videoRenderer: {} }] };
  const ctx = page(body);
  const res = await ctx.fetch("/youtubei/v1/search?x");
  assert.equal(res.headers.get("test"), "kept");
  assert.deepEqual(await res.json(), { items: [{ videoRenderer: {} }] });
  assert.deepEqual(await (await ctx.fetch("/other")).json(), body);
  assert.equal((await ctx.fetch("https://ads.doubleclick.net/x")).status, 204);
  assert.equal((await ctx.fetch("https://notdoubleclick.net/x")).status, 200);
});
test("initial and paginated feeds drop all community posts and polls", async () => {
  const post = (backstageAttachment) => ({
    richItemRenderer: {
      trackingParams: "item",
      content: {
        backstagePostThreadRenderer: {
          post: { backstagePostRenderer: { contentText: "Question?", backstageAttachment } },
          comments: {},
        },
      },
    },
  });
  const photo = post({ backstageImageRenderer: {} });
  const video = { videoRenderer: { title: "Poll results" } };
  const body = { items: [
    post({ pollRenderer: { choices: [] } }),
    photo,
    post({ backstagePollRenderer: {} }),
    { pollRenderer: {} },
    video,
  ] };
  const ctx = page(body);
  ctx.ytInitialData = structuredClone(body);
  const expected = { items: [video] };
  assert.deepEqual(ctx.ytInitialData, expected);
  assert.deepEqual(await (await ctx.fetch("/youtubei/v1/browse")).json(), expected);
});

test("XHR getters agree", () => {
  const xhr = new (page().XMLHttpRequest)();
  xhr.open("POST", "/youtubei/v1/player");
  assert.equal(JSON.parse(xhr.responseText).adSlots, undefined);
  assert.equal(xhr.responseText, xhr.response);
});
test("failed injection leaves playback data available", async () => {
  assert.deepEqual(
    await (await page(player, true).fetch("/youtubei/v1/player")).json(),
    player,
  );
});
test("schema rejects scripts and invalid version numbers", () => {
  assert.ok(valid(rules));
  assert.ok(!valid({ ...rules, skip: ["button{}"] }));
  assert.ok(!valid({ ...rules, version: -1 }));
});

test("ad checks watch player ancestry only and follow the next Short", () => {
  const observed = new Set(),
    listeners = {};
  const parent = {};
  class Video {
    parentElement = parent;
    isConnected = true;
  }
  const first = new Video(),
    second = new Video();
  const ctx = vm.createContext({
    document: {
      documentElement: { appendChild() {} },
      createElement: () => ({}),
      querySelector: () => first,
      addEventListener: (name, fn) => (listeners[name] = fn),
    },
    location: new URL("https://m.youtube.com/shorts/test"),
    HTMLVideoElement: Video,
    setTimeout: () => 1,
    addEventListener() {},
    rules,
    MutationObserver: class {
      disconnect() {
        observed.clear();
      }
      observe(node, options) {
        observed.add(node);
        if (options.subtree) observed.add("subtree");
      }
    },
  });
  vm.runInContext(
    "window=globalThis;" + script + "ReelFilter.install(rules,[])",
    ctx,
  );
  assert.deepEqual(observed, new Set([first, parent]));
  listeners.play({ target: second });
  assert.deepEqual(observed, new Set([second, parent]));
});

test("keep videos, live streams, metadata and pagination across feed transports", async () => {
  const rich = content => ({ richItemRenderer: { content, trackingParams: "keep" } });
  const video = rich({ videoWithContextRenderer: {
    title: "Shorts explained", videoId: "regular", owner: { channelRenderer: {} },
  } });
  const live = { lockupViewModel: { contentType: "LOCKUP_CONTENT_TYPE_VIDEO", contentId: "live" } };
  const more = { continuationItemRenderer: { token: "next" } };
  const body = { items: [
    video, { channelRenderer: {} }, { playlistRenderer: {} }, { compactRadioRenderer: {} },
    rich({ shortsLockupViewModel: {} }), { reelShelfRenderer: {} },
    { lockupViewModel: { contentType: "LOCKUP_CONTENT_TYPE_PLAYLIST" } },
    { compactVideoRenderer: { navigationEndpoint: { reelWatchEndpoint: {} } } },
    rich({ videoRenderer: { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: "SHORTS" } }] } }),
    { videoWithContextRenderer: { navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: "/shorts/test" } } } } },
    rich({ newUnknownPromotionRenderer: {} }), live, more,
  ] };
  const ctx = page(body);
  const expected = { items: [video, live, more] };
  ctx.ytInitialData = structuredClone(body);
  assert.deepEqual(ctx.ytInitialData, expected);
  for (const api of ["search", "browse", "next"]) {
    const url = "/youtubei/v1/" + api;
    assert.deepEqual(await (await ctx.fetch(url)).json(), expected);
    const xhr = new ctx.XMLHttpRequest();
    xhr.open("POST", url);
    assert.deepEqual(JSON.parse(xhr.responseText), expected);
  }
});

test("remove empty Shorts shelves and tabs while preserving mixed shelves and comments", () => {
  const shelf = contents => ({ richSectionRenderer: {
    trackingParams: "section", content: { richShelfRenderer: { title: "row", contents } },
  } });
  const short = { shortsLockupViewModel: {} };
  const video = { videoRenderer: { videoId: "keep" } };
  const comment = { commentThreadRenderer: { text: "Shorts" } };
  const tab = { tabRenderer: { title: "Videos" } };
  const ctx = page();
  ctx.ytInitialData = { items: [
    shelf([short]), shelf([short, video]), comment, tab,
    { tabRenderer: { title: "Shorts" } },
    { chipCloudChipRenderer: { text: { simpleText: "Playlists" } } },
  ] };
  assert.deepEqual(ctx.ytInitialData, { items: [shelf([video]), comment, tab] });
});

test("block Shorts links and internal route changes without intercepting regular videos", () => {
  const events = {};
  const listen = (name, cb) => { events[name] = cb; };
  class Anchor extends URL {}
  const ctx = vm.createContext({
    HTMLAnchorElement: Anchor, document: { addEventListener: listen },
    location: { hostname: "m.youtube.com", pathname: "/", replace: path => ctx.redirect = path },
    addEventListener: listen, rules,
  });
  vm.runInContext("window=top=globalThis;" + script + "ReelFilter.install(rules,[])", ctx);
  for (const path of ["/shorts/test", "/@creator/shorts", "/watch?v=abc", "/results"]) {
    let blocked = false;
    events.click({
      composedPath: () => [new Anchor("https://m.youtube.com" + path)],
      preventDefault() { blocked = true; }, stopImmediatePropagation() {},
    });
    assert.equal(blocked, path.includes("shorts"));
  }
  ctx.location.pathname = "/shorts/abc";
  events["yt-navigate-finish"]();
  assert.equal(ctx.redirect, "/");
});
