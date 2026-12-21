import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  watchURL,
  taps,
  monitor,
} from "../src/watch.ts";

const url = "https://m.youtube.com/watch?v=jNQXAC9IVRw&t=5";
test("watch links preserve timestamps and reject unrelated pages", () => {
  assert.equal(watchURL(url.replace("m.", "www.")), url);
  assert.equal(
    watchURL("com.jakesap.reelplayer://watch?v=jNQXAC9IVRw&t=5"),
    url,
  );
  for (const link of [
    url.replace("watch", "shorts"),
    url.replace("m.", "bad."),
    url.replace("jNQXAC9IVRw", "bad"),
  ])
    assert.equal(watchURL(link), undefined);
});

test("intercept a nested thumbnail tap and send the watch URL", () => {
  class HTMLAnchorElement {
    href = url;
  }
  const messages = [];
  const window = {
    addEventListener(_, handler) {
      this.tap = handler;
    },
    ReactNativeWebView: { postMessage: (m) => messages.push(m) },
  };
  vm.runInNewContext(taps, {
    window,
    top: window,
    location: new URL(url),
    HTMLAnchorElement,
    URL,
  });
  let stopped = false;
  window.tap({
    composedPath: () => [{}, new HTMLAnchorElement()],
    preventDefault() {
      stopped = true;
    },
    stopImmediatePropagation() {},
  });
  assert.deepEqual(messages, ["watch:" + url]);
  assert.ok(stopped);
});

for (const hlsManifestUrl of [undefined, "https://manifest.googlevideo.com/master.m3u8"]) {
  test(hlsManifestUrl ? "keep HLS in the watch page without offering a second stream" : "leave fixed MP4s to YouTube even with a combined 360p stream", () => {
    const messages = [];
    let tick;
    const events = {};
    const video = {
      tagName: "VIDEO",
      muted: true,
      volume: 0,
      paused: false,
      closest: () => null,
      getBoundingClientRect: () => ({ width: 390, height: 219, y: 0 }),
    };
    const document = {
      title: "Sample - YouTube",
      querySelector: () => video,
      addEventListener(name, handler) { events[name] = handler; },
    };
    const formats = [
      { height: 1080, url: "silent", mimeType: "video/mp4" },
      {
        height: 360,
        url: "combined",
        audioQuality: "medium",
        mimeType: "video/mp4",
      },
    ];
    const window = {
      ytInitialPlayerResponse: { streamingData: { formats, hlsManifestUrl } },
      ReactNativeWebView: {
        postMessage: (m) => messages.push(JSON.parse(m.slice(6))),
      },
    };
    vm.runInNewContext(monitor, {
      window,
      top: window,
      location: new URL(url),
      URL,
      document,
      innerWidth: 390,
      setInterval: (fn) => {
        tick = fn;
      },
    });
    tick();
    assert.equal(video.muted, false);
    assert.equal(video.volume, 1);
    video.volume = 0.35;
    video.muted = true;
    events.volumechange({ target: video });
    assert.equal(video.muted, false);
    assert.equal(video.volume, 0.35);
    video.paused = true;
    tick();
    assert.ok(messages.every(m => !("url" in m)));
    assert.equal(messages[0].title, "Sample");
    assert.equal(messages.at(-1).playing, false);
  });
}

function fullscreenFixture(video, timers = { setTimeout, clearTimeout }) {
  const events = {}, messages = [];
  const document = {
    querySelector: () => video,
    addEventListener: (event, handler) => (events[event] = handler),
  };
  const window = {
    ReactNativeWebView: { postMessage: m => messages.push(m) },
    addEventListener: document.addEventListener,
  };
  vm.runInNewContext(monitor, {
    window, top: window, document, location: new URL(url), setInterval() {}, ...timers,
  });
  return { events, messages, document, window };
}

test("inline picture taps toggle controls without pausing, leaving explicit controls alone", () => {
  let hidden = true;
  const player = {
    classList: { contains: name => name === "ytp-autohide" && hidden },
    showControls() { hidden = false; },
    hideControls() { hidden = true; },
  };
  const video = {
    paused: false,
    closest: selector => selector === "#movie_player" ? player : null,
    matches: selector => selector.split(",").includes("video"),
    contains: element => element === video,
  };
  const { events } = fullscreenFixture(video);
  function intercepted(target) {
    let prevented = false, stopped = false;
    events.click({
      target,
      preventDefault() { prevented = true; },
      stopImmediatePropagation() { stopped = true; },
    });
    assert.equal(prevented, stopped);
    return stopped;
  }
  assert.equal(intercepted(video), true);
  assert.equal(hidden, false);
  assert.equal(intercepted(video), true);
  assert.equal(hidden, true);
  assert.equal(intercepted({ matches: () => false }), false);
  video.paused = true;
  assert.equal(intercepted(video), false);
  video.paused = false;
  video.controls = true;
  assert.equal(intercepted(video), false);
  video.controls = false;
  events.webkitbeginfullscreen();
  assert.equal(intercepted(video), false);
});

test("a fullscreen tap opens WebKit directly and follows native dismissal", () => {
  let requests = 0;
  const { events, messages } = fullscreenFixture({
    webkitEnterFullscreen() { requests++; },
  });
  events.click({
    target: { closest: selector => selector.includes(".ytp-fullscreen-button") },
    preventDefault() {},
    stopImmediatePropagation() {},
  });
  assert.equal(requests, 1);
  assert.deepEqual(messages, ["reel:fullscreen"]);
  events.webkitbeginfullscreen();
  events.webkitendfullscreen();
  assert.deepEqual(messages, ["reel:fullscreen", "reel:inline"]);
});

test("the toolbar rotates even without WebKit begin events and releases a refused request", () => {
  for (const active of [true, false]) {
    let check;
    const { window, messages, events } = fullscreenFixture({
      webkitEnterFullscreen() {},
      webkitDisplayingFullscreen: active,
    }, {
      setTimeout(callback) { check = callback; return 1; },
      clearTimeout() {},
    });
    window.reelFullscreen();
    assert.deepEqual(messages, ["reel:fullscreen"]);
    check();
    assert.equal(messages.length, active ? 1 : 2);
    events.webkitendfullscreen();
    assert.deepEqual(messages, ["reel:fullscreen", "reel:inline"]);
  }
});

test("a thrown WebKit request never rotates", () => {
  const { window, messages } = fullscreenFixture({
    webkitEnterFullscreen() { throw Error("unavailable"); },
  });
  window.reelFullscreen();
  assert.deepEqual(messages, ["reel:no-fullscreen"]);
});

test("switching to PiP releases fullscreen exactly once", () => {
  const video = { webkitPresentationMode: "fullscreen" };
  const { events, messages } = fullscreenFixture(video);
  events.webkitbeginfullscreen();
  events.webkitpresentationmodechanged({ target: video });
  video.webkitPresentationMode = "picture-in-picture";
  events.webkitpresentationmodechanged({ target: video });
  events.webkitendfullscreen();
  assert.deepEqual(messages, ["reel:fullscreen", "reel:inline"]);
});

test("Android uses the current video and restores its original controls on exit", () => {
  for (const controls of [false, true]) {
    const video = { controls, requestFullscreen: async () => {} };
    const { window, document, events, messages } = fullscreenFixture(video);
    window.reelFullscreen();
    assert.equal(video.controls, true);
    document.fullscreenElement = video;
    events.fullscreenchange();
    document.fullscreenElement = null;
    events.fullscreenchange();
    assert.equal(video.controls, controls);
    assert.deepEqual(messages, ["reel:fullscreen", "reel:inline"]);
  }
});

test("failed requests leave controls and rotation alone", async () => {
  const video = { controls: false, requestFullscreen: () => Promise.reject() };
  const { window, messages } = fullscreenFixture(video);
  window.reelFullscreen();
  await Promise.resolve();
  assert.equal(video.controls, false);
  assert.deepEqual(messages, ["reel:no-fullscreen"]);
});

test("steady playback does not remeasure the page or publish an invisible timeline", () => {
  let reads = 0,
    tick;
  const events = {},
    messages = [];
  const video = {
    isConnected: true,
    paused: false,
    closest: () => null,
    getBoundingClientRect() {
      reads++;
      return { width: 390, height: 219, y: 44 };
    },
  };
  const document = {
    title: "Test",
    querySelector: () => video,
    addEventListener: (event, callback) => (events[event] = callback),
    documentElement: { hasAttribute: () => false },
  };
  const window = {
    ReactNativeWebView: { postMessage: (m) => messages.push(m) },
  };
  vm.runInNewContext(monitor, {
    document,
    window,
    top: window,
    URL,
    innerWidth: 390,
    location: new URL(url),
    setInterval: (fn) => (tick = fn),
  });
  tick();
  assert.equal(events.timeupdate, undefined);
  for (let i = 0; i < 120; i++) {
    tick();
  }
  assert.equal(reads, 1);
  assert.equal(messages.length, 1);
});
