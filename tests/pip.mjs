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
    enter: () => window.reelEnterPiP(),
    timeout: () => timeout(),
  };
}
test("PiP is confirmed only on actual presentation and duplicate requests are suppressed", () => {
  const { video, calls, events, enter } = setup();
  enter();
  enter();
  assert.deepEqual(calls, ["pip:manual requested", "picture-in-picture"]);
  video.webkitPresentationMode = "picture-in-picture";
  events.webkitpresentationmodechanged();
  enter();
  assert.deepEqual(calls, [
    "pip:manual requested",
    "picture-in-picture",
    "pip:manual entered",
  ]);
});
test("lifecycle calls from older iOS builds cannot start PiP", () => {
  const { window, calls } = setup();
  window.reelPiP?.(true);
  window.reelPiPBackground?.();
  window.reelPiPActive?.();
  assert.deepEqual(calls, []);
});
test("skip ended, already floating and non-watch videos", () => {
  for (const player of [
    setup({ ended: true }),
    setup({ webkitPresentationMode: "picture-in-picture" }),
    setup({}, "/"),
    setup({}, "/results"),
    setup({}, "/shorts/abc"),
  ]) {
    player.enter();
    assert.deepEqual(player.calls, []);
  }
});
test("unsupported PiP reports failure to the player", () => {
  const { calls, enter } = setup({ webkitSetPresentationMode: undefined });
  enter();
  assert.deepEqual(calls, ["pip:manual requested", "pip:manual unsupported", "reel:no-pip"]);
});
test("silent refusal permits another manual request", () => {
  const { calls, enter, timeout } = setup();
  enter();
  timeout();
  assert.deepEqual(calls.slice(-2), ["pip:manual not confirmed", "reel:no-pip"]);
  enter();
  assert.equal(calls.at(-1), "picture-in-picture");
});
test("closing PiP permits another request even when paused", () => {
  const { video, calls, events, enter } = setup();
  enter();
  video.webkitPresentationMode = "picture-in-picture";
  events.webkitpresentationmodechanged();
  video.webkitPresentationMode = "inline";
  events.webkitpresentationmodechanged();
  assert.equal(calls.at(-1), "pip:manual closed");
  video.paused = true;
  enter();
  assert.equal(calls.at(-1), "picture-in-picture");
});
test("standard PiP remains available without the WebKit method", async () => {
  const { enter, calls } = setup({
    webkitSetPresentationMode: undefined,
    requestPictureInPicture: () => Promise.reject(new Error("blocked")),
  });
  enter();
  await Promise.resolve();
  assert.equal(calls.at(-1), "reel:no-pip");
});
