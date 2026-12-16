import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { installPiP } from "../src/pip.ts";
function setup(overrides = {}, path = "/watch") {
  const calls = [],
    events = {};
  let timeout;
  const video = {
    paused: false,
    ended: false,
    readyState: 4,
    disablePictureInPicture: true,
    addEventListener: (name, cb) => {
      events[name] = cb;
    },
    removeEventListener: (name) => delete events[name],
    webkitSetPresentationMode(mode) {
      assert.equal(this.disablePictureInPicture, false);
      calls.push(mode);
    },
    ...overrides,
  };
  const document = { querySelectorAll: () => [video] };
  const window = {
    reelVideo: path === "/watch" ? () => video : undefined,
    ReactNativeWebView: { postMessage: (m) => calls.push(m) },
  };
  vm.runInNewContext(installPiP, {
    window,
    top: window,
    document,
    location: new URL("https://m.youtube.com" + path),
    setTimeout: (cb) => {
      timeout = cb;
    },
    clearTimeout: () => {},
  });
  return {
    video,
    calls,
    events,
    window,
    leave: () => window.reelPiP(true),
    timeout: () => timeout(),
  };
}
test("PiP is confirmed only on actual presentation and duplicate requests are suppressed", () => {
  const { video, calls, events, leave } = setup();
  leave();
  leave();
  assert.deepEqual(calls, ["pip:auto requested", "picture-in-picture"]);
  video.webkitPresentationMode = "picture-in-picture";
  events.webkitpresentationmodechanged();
  leave();
  assert.deepEqual(calls, [
    "pip:auto requested",
    "picture-in-picture",
    "pip:auto entered",
  ]);
});
test("skip paused, ended, unready, native and already floating videos", () => {
  for (const state of [
    { paused: true },
    { ended: true },
    { readyState: 0 },
    { webkitPresentationMode: "picture-in-picture" },
  ]) {
    const { calls, leave } = setup(state);
    leave();
    assert.ok(!calls.includes("picture-in-picture"));
  }
  const { window, calls, leave } = setup();
  window.reelNative = true;
  leave();
  assert.deepEqual(calls, []);
});
test("never auto-float Shorts or feed previews", () => {
  for (const path of ["/", "/results", "/shorts/abc"]) {
    const { calls, leave } = setup({}, path);
    leave();
    assert.equal(
      calls.includes("picture-in-picture"),
      false,
    );
  }
});
test("failed automatic requests report status, manual attempts show an alert", () => {
  const { window, calls, leave } = setup({
    webkitSetPresentationMode: undefined,
  });
  leave();
  assert.deepEqual(calls, ["pip:auto requested", "pip:auto unsupported"]);
  window.reelPiP(false);
  assert.equal(calls.at(-1), "reel:no-pip");
});
test("silent refusal permits a retry", () => {
  const { calls, leave, timeout, window } = setup();
  leave();
  timeout();
  assert.equal(calls.at(-1), "pip:auto not confirmed");
  // The next attempt starts with a new active session.
  window.reelPiPActive();
  leave();
  assert.equal(calls.at(-1), "picture-in-picture");
});
test("closing a manual window cannot leave stale success on a paused automatic attempt", () => {
  const { video, window, calls, events, leave } = setup();
  window.reelPiP(false);
  video.webkitPresentationMode = "picture-in-picture";
  events.webkitpresentationmodechanged();
  video.webkitPresentationMode = "inline";
  events.webkitpresentationmodechanged();
  assert.equal(calls.at(-1), "pip:manual closed");
  video.paused = true;
  leave();
  assert.equal(calls.at(-1), "pip:auto paused before request");
});
test("an interruption during app switch gets one recovery, a dismissed window gets none", () => {
  let plays = 0;
  const { video, window, leave, events } = setup({
    play() {
      plays++;
      return Promise.resolve();
    },
  });
  leave();
  video.paused = true;
  window.reelPiPBackground();
  events.pause({ type: "pause" });
  assert.equal(plays, 1);
  events.leavepictureinpicture({ type: "leavepictureinpicture" });
  window.reelPiPBackground();
  assert.equal(plays, 1);
});
test("a rejected standard PiP promise falls back to the manual WebKit path", async () => {
  const { leave, calls } = setup({
    requestPictureInPicture: () => Promise.reject(new Error("blocked")),
  });
  leave();
  await Promise.resolve();
  assert.equal(calls.at(-1), "picture-in-picture");
});
test("retry once after a window is lost during the Home animation", () => {
  let resumes = 0;
  const { window, events, video, calls, leave } = setup({
    isConnected: true,
    play() {
      resumes++;
      return Promise.resolve();
    },
  });
  leave();
  video.webkitPresentationMode = "picture-in-picture";
  events.webkitpresentationmodechanged();
  video.paused = true;
  video.webkitPresentationMode = "inline";
  events.webkitpresentationmodechanged();
  assert.equal(calls.at(-1), "pip:auto closed during swipe");
  window.reelPiPBackground();
  window.reelPiPBackground();
  assert.equal(calls.filter((x) => x === "picture-in-picture").length, 2);
  assert.equal(resumes, 1);
  video.webkitPresentationMode = "picture-in-picture";
  events.webkitpresentationmodechanged();
  video.webkitPresentationMode = "inline";
  events.webkitpresentationmodechanged();
  assert.equal(calls.at(-1), "pip:auto closed");
  window.reelPiPBackground();
  assert.equal(calls.filter((x) => x === "picture-in-picture").length, 2);
});
