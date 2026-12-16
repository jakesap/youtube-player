import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Pressable,
  Share,
  Text,
  useColorScheme,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { getURL, injection, rules, update } from "./src/config";

import { File, Paths } from "expo-file-system";
import { Player } from "./src/Player";
import { taps, watchURL } from "./src/watch";
import { Dock } from "./src/Dock";
import { dockPath, hideWebDock, newTab, previewScript, selectTab, tabs, visitTab, type TabPath } from "./src/navigation";
import { FeedPage, useMotionEnabled } from "./src/transitions";
import { installPiP } from "./src/pip";
const browserScript = [injection, taps, hideWebDock, installPiP].join("\n");

// Store only the latest PiP state changes, no page URLs or video metadata.
const pipLog = new File(Paths.cache, "reel-pip.txt");
const minutes = [10, 15, 30, 45, 60, 90];

function navigate(url: string, external = true) {
  if (url === "about:blank") return true;
  try {
    const { hostname, protocol, pathname } = new URL(url);
    if (/(^|\.)youtube\.com$/.test(hostname) && /(?:^|\/)shorts(?:\/|$)/.test(pathname))
      return false;
    if (
      protocol === "https:" &&
      (hostname === "accounts.google.com" ||
        hostname === "youtube.com" ||
        hostname.endsWith(".youtube.com"))
    )
      return true;
    if (external && (protocol === "https:" || protocol === "http:"))
      void Linking.openURL(url).catch(() => {});
  } catch {}
  return false;
}

function Browser() {
  const dark = useColorScheme() === "dark";
  const bg = dark ? "#0f0f0f" : "#ffffff";
  const ink = dark ? "#fff" : "#121212";
  const [pages, setPages] = useState(() => [newTab("/")]);
  const [active, setActive] = useState<TabPath>("/");
  const motion = useMotionEnabled();
  const [direction, setDirection] = useState(1);
  const selected = useRef<TabPath>("/");
  const views = useRef<Partial<Record<TabPath, WebView<object> | null>>>({});
  const page = pages.find((p) => p.path === active)!;
  const path = dockPath(page.url);
  function web() {
    return views.current[selected.current];
  }
  function select(next: TabPath) {
    if (next === selected.current) {
      if (page.failed) web()?.reload();
      else web()?.injectJavaScript(selectTab(next));
      return;
    }
    const index = (tab: TabPath) => tabs.findIndex((item) => item.path === tab);
    setDirection(Math.sign(index(next) - index(selected.current)));
    selected.current = next;
    setPages((prev) => visitTab(prev, next));
    setActive(next);
  }
  function updatePage(tab: TabPath, changes: Partial<typeof page>) {
    const foreground = tab === selected.current;
    const reset = foreground && changes.url &&
      /^https:\/\/(accounts\.google\.com\/|([\w-]+\.)?youtube\.com\/(signin|logout|signout|switch_account|account_switcher))/.test(changes.url);
    setPages((prev) => {
      if (!foreground && (changes.failed || (changes.url && dockPath(changes.url) !== tab)))
        return prev.filter((p) => p.path !== tab);
      const kept = reset ? prev.filter((p) => p.path === tab) : prev;
      return kept.map((p) => p.path === tab ? { ...p, ...changes } : p);
    });
  }
  const stats = useRef({ blocked: 0, pruned: 0, pip: [] as string[] });
  const [watch, setWatch] = useState("");
  const pauseRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    for (const [tab, view] of Object.entries(views.current))
      view?.injectJavaScript(previewScript(tab === active, !!watch));
  }, [active, watch]);
  function count(data: string) {
    if (/^pip:(auto |manual |native )[a-zA-Z ]{1,28}$/.test(data)) {
      const history = stats.current.pip;
      history.push(data.slice(4));
      if (history.length > 12) history.shift();
      try {
        pipLog.write(history.join("\n"));
      } catch {}
    }
    if (data === "blocked" || data === "pruned") stats.current[data]++;
  }
  const open = useCallback((url: string) => {
    const next = watchURL(url);
    if (next) {
      web()?.injectJavaScript(
        "document.querySelectorAll('video,audio').forEach(v=>v.pause());true;",
      );
      setWatch(next);
    } else if (navigate(url)) {
      setWatch("");
      web()?.injectJavaScript(
        "location.assign(" + JSON.stringify(url) + ");true;",
      );
    }
  }, []);
  useEffect(() => {
    const link = (url: string | null | undefined) => {
      if (url && watchURL(url)) open(url);
    };
    void Linking.getInitialURL().then(link);
    const sub = Linking.addEventListener("url", (e) => link(e.url));
    return () => sub.remove();
  }, [open]);
  const [deadline, setDeadline] = useState(0);

  useEffect(() => {
    if (getURL()) void update().catch(() => {});
  }, []);
  useEffect(() => {
    if (!deadline) return;
    const check = () => {
      if (Date.now() >= deadline) {
        web()?.injectJavaScript(
          "document.querySelectorAll('video,audio').forEach(v=>v.pause());true;",
        );
        pauseRef.current?.();
        setDeadline(0);
      }
    };
    const id = setTimeout(check, Math.max(0, deadline - Date.now()));
    const sub = AppState.addEventListener("change", check);
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [deadline]);

  function sleep() {
    const title = deadline
      ? "Pause at " +
        new Date(deadline).toLocaleTimeString([], {
          hour: "numeric",
          minute: "2-digit",
        })
      : "Sleep timer";
    const options = [
      ...minutes.map((n) => n + " minutes"),
      ...(deadline ? ["Stop timer"] : []),
      "Cancel",
    ];
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options, cancelButtonIndex: options.length - 1 },
      (i) => {
        if (i !== options.length - 1)
          setDeadline(minutes[i] ? Date.now() + minutes[i] * 60000 : 0);
      },
    );
  }
  function debug() {
    Alert.alert(
      "Reel · Rules v" + rules.version,
      stats.current.blocked +
        " blocked fetch/XHR requests\n" +
        stats.current.pruned +
        " pruned responses\nPicture in Picture\n" +
        (stats.current.pip.slice(-5).join("\n") || "No request"),
      [
        {
          text: "Rules URL",
          onPress: () =>
            Alert.prompt(
              "Rules URL",
              "Use a trusted HTTPS file. Clear for bundled rules.",
              (value) => {
                update(value.trim())
                  .then((message) => Alert.alert(message))
                  .catch((e) => Alert.alert("Update failed", String(e)));
              },
              "plain-text",
              getURL(),
            ),
        },
        { text: "Done", style: "cancel" },
      ],
    );
  }
  function showMenu() {
    const actions = [
      { label: "Back", run: () => web()?.goBack(), disabled: !page.back },
      { label: "Home", run: () => select("/") },
      { label: "Reload", run: () => web()?.reload() },
      { label: deadline ? "Sleep Timer (On)" : "Sleep Timer", run: sleep },
      { label: "Share", run: () => void Share.share({ url: page.url }) },
      { label: "Diagnostics", run: debug },
    ];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: [...actions.map(({ label }) => label), "Cancel"],
        cancelButtonIndex: actions.length,
        disabledButtonIndices: actions.flatMap((a, i) => a.disabled ? [i] : []),
      },
      (index) => actions[index]?.run(),
    );
  }
  return (
    <SafeAreaView
      edges={["top", "left", "right", "bottom"]}
      style={{ flex: 1, backgroundColor: bg }}
    >
      <View style={{ flex: 1, overflow: "hidden" }}>
        {pages.map(({ path: tab, source, url }) => (
          <FeedPage
            key={tab}
            active={tab === active}
            direction={direction}
            motion={motion}
            path={dockPath(url)}
          >
            <WebView<object>
              ref={(view) => { views.current[tab] = view; }}
              source={source}
              style={{ backgroundColor: bg }}
              startInLoadingState
              renderLoading={() => (
                <ActivityIndicator
                  style={{ position: "absolute", alignSelf: "center", top: "45%" }}
                  color="#ff1744"
                />
              )}
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              allowsPictureInPictureMediaPlayback
              allowsBackForwardNavigationGestures
              pullToRefreshEnabled
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              contentInsetAdjustmentBehavior="never"
              injectedJavaScriptBeforeContentLoaded={browserScript}
              injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
              onMessage={({ nativeEvent: { data } }) => {
                if (tab !== selected.current) return;
                if (data.startsWith("watch:") && watchURL(data.slice(6)))
                  open(data.slice(6));
                else count(data);
              }}
              onShouldStartLoadWithRequest={(req) => {
                if (!req.isTopFrame) return true;
                if (tab !== selected.current)
                  return !watchURL(req.url) && navigate(req.url, false);
                if (watchURL(req.url)) {
                  open(req.url);
                  return false;
                }
                return navigate(req.url);
              }}
              onOpenWindow={({ nativeEvent: { targetUrl } }) => {
                if (tab !== selected.current) return;
                if (watchURL(targetUrl)) open(targetUrl);
                else if (navigate(targetUrl))
                  web()?.injectJavaScript(
                    "location.assign(" + JSON.stringify(targetUrl) + ");true;",
                  );
              }}
              onNavigationStateChange={({ canGoBack, url }) =>
                updatePage(tab, { back: canGoBack, url })
              }
              onContentProcessDidTerminate={() => views.current[tab]?.reload()}
              onLoadStart={() => updatePage(tab, { failed: false })}
              onError={() => updatePage(tab, { failed: true })}
              onLoadEnd={() => views.current[tab]?.injectJavaScript(
                previewScript(tab === selected.current, !!watch),
              )}
              renderError={() => <View />}
            />
          </FeedPage>
        ))}
      </View>
      {page.failed && (
        <View
          style={{
            position: "absolute",
            top: "45%",
            alignSelf: "center",
            alignItems: "center",
          }}
        >
          <Text style={{ color: ink, fontSize: 18, fontWeight: "600" }}>
            Couldn’t load YouTube
          </Text>
          <Pressable
            onPress={() => {
              updatePage(active, { failed: false });
              web()?.reload();
            }}
          >
            <Text style={{ padding: 16, color: "#ff1744" }}>Try again</Text>
          </Pressable>
        </View>
      )}
      {path !== null && (
        <Dock
          path={path}
          showMenu={showMenu}
          timerActive={!!deadline}
          select={select}
        />
      )}
      {!!watch && (
        <Player
          key={watch}
          motion={motion}
          url={watch}
          open={open}
          close={() => setWatch("")}
          navigate={navigate}
          count={count}
          sleep={sleep}
          timer={!!deadline}
          pauseRef={pauseRef}
        />
      )}
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Browser />
    </SafeAreaProvider>
  );
}
