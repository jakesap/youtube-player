import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  watchURL,
  streamType,
  taps,
  monitor,
  webFullscreen,
  exitWebFullscreen,
  toggleCaptions,
  inspectQuality,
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

test("only allow HTTPS HLS playlists from the YouTube CDN", () => {
  assert.equal(
    streamType("https://r1.googlevideo.com/videoplayback"),
    undefined,
  );
  assert.equal(
    streamType("https://manifest.googlevideo.com/api/manifest/hls_playlist/a"),
    "hls",
  );
  assert.equal(streamType("https://googlevideo.com.example.org/x.m3u8"), undefined);
  assert.equal(streamType("http://r1.googlevideo.com/x.m3u8"), undefined);
});

for (const hlsManifestUrl of [undefined, "https://manifest.googlevideo.com/master.m3u8"]) {
  test(hlsManifestUrl ? "offer HLS once" : "leave fixed MP4s to YouTube even with a combined 360p stream", () => {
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
    assert.equal(messages[0].url, hlsManifestUrl);
    assert.equal(messages[0].title, "Sample");
    assert.ok(messages.slice(1).every(m => !m.url));
    assert.equal(messages.at(-1).playing, false);
  });
}

test("quality reports decoded dimensions and only contiguous buffer ahead", () => {
  const v = {
    videoWidth: 1280, videoHeight: 720, currentTime: 12,
    buffered: { length: 2, start: i => [10, 30][i], end: i => [17, 60][i] },
  };
  let report;
  const read = () => vm.runInNewContext(inspectQuality, {
    v,
    document: { querySelector: () => ({ getAvailableQualityLevels: () => ["hd720"] }) },
    window: { ReactNativeWebView: { postMessage: m => report = JSON.parse(m.slice(8)) } },
  });
  read();
  assert.deepEqual(report, { width: 1280, height: 720, ahead: 5, levels: ["hd720"] });
  v.currentTime = 21;
  read();
  assert.equal(report.ahead, 0);
});

test("fullscreen changes only the page styling and restores the inline player", () => {
  const styles = [];
  const window = {};
  const document = {
    createElement: () => ({ remove: () => styles.pop() }),
    documentElement: {
      appendChild: (style) => styles.push(style),
      removeAttribute() {},
    },
  };
  const context = { window, document };
  vm.runInNewContext(webFullscreen, context);
  vm.runInNewContext(webFullscreen, context);
  assert.equal(styles.length, 1);
  assert.match(styles[0].textContent, /height:100vh/);
  assert.match(styles[0].textContent, /object-fit:contain/);
  vm.runInNewContext(exitWebFullscreen, context);
  assert.equal(styles.length, 0);
  assert.equal(window.reelStage, null);
});
test("fullscreen reports playback, buffering and progress for the custom scrubber", () => {
  let tick;
  const data = [];
  const video = {
    currentTime: 12,
    duration: 80,
    paused: false,
    playbackRate: 1.5,
    readyState: 4,
    buffered: { length: 1, end: () => 42 },
    closest: () => null,
    getBoundingClientRect: () => ({ width: 800, height: 390, y: 0 }),
  };
  const window = {
    reelStage: {},
    ReactNativeWebView: { postMessage: (m) => data.push(m) },
  };
  const document = {
    querySelector: (s) => (s.includes("video") ? video : null),
    addEventListener() {},
    title: "Test",
  };
  vm.runInNewContext(monitor, {
    window,
    top: window,
    document,
    innerWidth: 800,
    location: new URL(url),
    setInterval: (fn) => {
      tick = fn;
    },
  });
  tick();
  assert.deepEqual(JSON.parse(data[0].slice(6)), {
    time: 12,
    duration: 80,
    rate: 1.5,
    buffer: 42,
    captions: false,
    waiting: false,
  });
  window.reelNative = true;
  tick();
  assert.equal(data.length, 2);
});
test("captions switch text tracks when no YouTube caption button is available", () => {
  const v = { textTracks: [{ mode: "hidden" }] };
  const document = { querySelector: () => null };
  vm.runInNewContext(toggleCaptions, { v, document });
  assert.equal(v.textTracks[0].mode, "showing");
  vm.runInNewContext(toggleCaptions, { v, document });
  assert.equal(v.textTracks[0].mode, "hidden");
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
  window.reelStage = {};
  for (let i = 0; i < 120; i++) {
    events.timeupdate();
    tick();
  }
  assert.equal(reads, 1);
  assert.equal(messages.length, 1);
});
