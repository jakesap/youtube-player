import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { dockPath, tabs, selectTab, hideWebDock, newTab, visitTab, previewScript } from "../src/navigation.ts";

test("dock keeps the three long-form destinations and tracks library aliases", () => {
  assert.deepEqual(
    tabs.map((tab) => tab.label),
    ["Home", "Subscriptions", "You"],
  );
  for (const { path } of tabs)
    assert.equal(dockPath("https://m.youtube.com" + path + "?app=m"), path);
  assert.equal(dockPath("https://www.youtube.com/feed/library"), "/feed/you");
  assert.equal(dockPath("https://accounts.google.com/"), null);
  assert.equal(dockPath("https://youtube.com.example.org/"), null);
});

test("dock reuses the site link, falls back to its route, and scrolls on reselection", () => {
  let result;
  const location = {
    pathname: "/",
    assign: (url) => {
      result = url;
    },
  };
  const document = {
    querySelectorAll: () => [
      {
        pathname: "/feed/library",
        click: () => {
          result = "library";
        },
      },
    ],
  };
  const window = {
    scrollTo: () => {
      result = "top";
    },
  };
  for (const [path, expected] of [
    ["/feed/you", "library"],
    ["/feed/subscriptions", "https://m.youtube.com/feed/subscriptions"],
    ["/", "top"],
  ]) {
    vm.runInNewContext(selectTab(path), { document, location, window });
    assert.equal(result, expected);
  }
});

test("replacement styles affect YouTube navigation only", () => {
  const styles = [];
  const window = {};
  const document = {
    createElement: () => ({}),
    documentElement: { appendChild: (node) => styles.push(node.textContent) },
  };
  for (const hostname of ["m.youtube.com", "accounts.google.com"]) {
    vm.runInNewContext(hideWebDock, {
      location: { hostname },
      window,
      top: window,
      document,
    });
  }
  assert.equal(styles.length, 1);
  assert.match(styles[0], /ytm-pivot-bar-renderer/);
  assert.doesNotMatch(styles[0], /shorts/i);
});

test("feeds load lazily and reuse the same pages across dock switches", () => {
  const home = newTab("/");
  const first = visitTab([home], "/feed/subscriptions");
  assert.equal(first.length, 2);
  const all = visitTab(first, "/feed/you");
  all[2].url = "https://m.youtube.com/feed/library?app=m";
  let pages = all;
  for (const { path } of tabs) {
    pages = visitTab(pages, path);
    assert.equal(pages.length, 3);
    pages.forEach((page, i) => assert.equal(page, all[i]));
  }
  assert.equal(pages[0], home);
  assert.equal(pages[1], first[1]);
  const location = new URL(all[2].url);
  let scrolled = false;
  vm.runInNewContext(selectTab("/feed/you"), {
    location, window: { scrollTo: () => { scrolled = true; } },
  });
  assert.ok(scrolled);
});

test("leaving a nested page or failed feed drops it from the cache", () => {
  for (const changes of [{ url: "https://m.youtube.com/shorts/abc" }, { failed: true }]) {
    const home = { ...newTab("/"), ...changes };
    const pages = visitTab([home], "/feed/you");
    assert.equal(pages.length, 1);
    assert.equal(pages[0].path, "/feed/you");
    assert.notEqual(visitTab(pages, "/")[1], home);
  }
});

test("hidden feeds pause current and future media without interrupting the player", () => {
  class HTMLMediaElement {
    paused = false;
    pause() { this.paused = true; }
  }
  const video = new HTMLMediaElement();
  let play;
  const context = vm.createContext({
    HTMLMediaElement, window: {}, location: { pathname: "/shorts/abc" },
    document: {
      querySelectorAll: () => [video],
      addEventListener: (_, listener) => { play = listener; },
    },
  });
  vm.runInContext(previewScript(false, true), context);
  assert.ok(video.paused);
  video.paused = false;
  play({ target: video });
  assert.ok(video.paused);
  vm.runInContext(previewScript(true, false), context);
  video.paused = false;
  play({ target: video });
  assert.ok(video.paused);
  context.location.pathname = "/";
  video.paused = false;
  play({ target: video });
  assert.equal(video.paused, false);
});
