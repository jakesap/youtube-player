import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  ActionSheetIOS,
  AppState,
  Alert,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { GlassView } from "expo-glass-effect";
import { useVideoPlayer, VideoView } from "expo-video";
import { WebView } from "react-native-webview";
import { usePlayerEntrance } from "./transitions";
import { miniBottom } from "./navigation";
import { injection } from "./config";
import { installPiP } from "./pip";
import { Fullscreen, initialClock } from "./Fullscreen";
import {
  exitWebFullscreen,
  inspectQuality,
  toggleCaptions,
  monitor,
  streamType,
  taps,
  watchURL,
  webFullscreen,
} from "./watch";

type Props = {
  motion: boolean;
  url: string;
  close: () => void;
  open: (url: string) => void;
  navigate: (url: string) => boolean;
  sleep: () => void;
  timer: boolean;
  pauseRef: React.MutableRefObject<(() => void) | null>;
  count: (data: string) => void;
};
const script = [injection, taps, monitor, installPiP].join("\n");
export function Player({
  motion,
  url,
  close,
  open,
  navigate,
  sleep,
  timer,
  pauseRef,
  count,
}: Props) {
  const videoView = useRef<VideoView>(null);
  const web = useRef<WebView<{}>>(null);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [full, setFull] = useState(false);
  const [fill, setFill] = useState(false);
  const clock = useRef(initialClock);
  const [mini, setMini] = useState(false);
  const entrance = usePlayerEntrance(motion, mini, full);
  const [native, setNative] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [media, setMedia] = useState({
    playing: false,
    title: "",
    y: 0,
    height: 0,
    width: 0,
  });
  const player = useVideoPlayer(null, (p) => {
    p.staysActiveInBackground = true;
  });
  const active = useRef(false);
  const transfer = useRef<"idle" | "loading" | "handoff" | "done">("idle");
  const run = (code: string) =>
    web.current?.injectJavaScript(
      "(()=>{const v=window.reelVideo?.();" + code + "})();true;",
    );
  function fallback() {
    transfer.current = "done";
    if (!active.current) return;
    active.current = false;
    const position = player.currentTime;
    const resume = player.playing || player.status === "error";
    player.pause();
    setNative(false);
    run(
      "window.reelNative=false;if(v){v.muted=false;if(v.volume===0)v.volume=1;v.currentTime=" +
        position +
        ";" +
        (resume ? "v.play()" : "") +
        "}",
    );
  }
  useEffect(() => {
    const lifecycle = AppState.addEventListener("change", (state) => {
      if (state === "active" || active.current) return;
      // Keep an in-flight stream resolution from replacing the PiP video.
      if (transfer.current !== "idle") transfer.current = "done";
    });
    pauseRef.current = () => {
      player.pause();
      run("v?.pause()");
    };
    const status = player.addListener("statusChange", ({ status }) => {
      if (status === "error") fallback();
      if (status === "readyToPlay" && transfer.current === "loading") {
        transfer.current = "handoff";
        // Snapshot playback immediately before transfer, including timestamp links.
        run(
          "if(v)window.ReactNativeWebView.postMessage('handoff:'+JSON.stringify([v.currentTime,!v.paused]))",
        );
      }
    });
    const playback = player.addListener("playingChange", ({ isPlaying }) =>
      setPlaying(isPlaying),
    );
    return () => {
      lifecycle.remove();
      pauseRef.current = null;
      status.remove();
      playback.remove();
    };
  }, [player, pauseRef]);
  function fullscreen() {
    if (!native && !media.width) {
      Alert.alert(
        "Start playback first",
        "Open fullscreen once the video has loaded.",
      );
      return;
    }
    transfer.current = "done";
    setMini(false);
    setFull(true);
    web.current?.injectJavaScript(webFullscreen);
  }
  function exit() {
    setFull(false);
    setFill(false);
    web.current?.injectJavaScript(exitWebFullscreen);
  }
  useEffect(() => {
    if (!full || !native) return;
    const update = () => {
      clock.current = {
        time: player.currentTime || 0,
        duration: player.duration || 0,
        rate: player.playbackRate,
        buffer: player.bufferedPosition,
        captions: !!player.subtitleTrack,
        waiting: player.status === "loading",
      };
    };
    update();
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, [full, native, player]);
  function captions() {
    if (native && player.availableSubtitleTracks.length) {
      player.subtitleTrack = player.subtitleTrack
        ? null
        : player.availableSubtitleTracks[0];
      return;
    }
    if (native) fallback();
    run(toggleCaptions);
  }
  function pip() {
    if (native)
      void videoView.current
        ?.startPictureInPicture()
        .catch(() => Alert.alert("Picture in Picture unavailable"));
    else {
      transfer.current = "done";
      run("window.reelPiP?.(false)");
    }
  }
  function message(data: string) {
    if (data === "reel:expand") {
      fullscreen();
      return;
    }
    if (data === "reel:no-cc") {
      Alert.alert("Captions unavailable");
      return;
    }
    if (data === "reel:no-pip") {
      Alert.alert("Picture in Picture unavailable");
      return;
    }
    if (data.startsWith("clock:") && !active.current) {
      try {
        const info = JSON.parse(data.slice(6));
        if (Number.isFinite(info.time) && Number.isFinite(info.rate))
          clock.current = { ...info, duration: info.duration || 0 };
      } catch {}
      return;
    }
    if (data.startsWith("quality:")) {
      let report;
      try {
        report = JSON.parse(data.slice(8));
      } catch {
        return;
      }
      if (!Array.isArray(report?.levels)) return;
      const levels = report.levels.filter(
        (level: unknown): level is string =>
          typeof level === "string" &&
          /^(tiny|small|medium|large|hd[0-9]+|highres)$/.test(level),
      );
      const size = native ? player.videoTrack?.size : report;
      const end = native ? player.bufferedPosition : -1;
      const ahead = native
        ? end >= 0 ? Math.max(0, end - player.currentTime) : null
        : report.ahead;
      const details = [
        native ? "Native HLS" : "YouTube",
        Number.isFinite(size?.width) && Number.isFinite(size?.height) &&
          size.width > 0 && size.height > 0 && `${size.width}×${size.height}`,
        Number.isFinite(ahead) && `${Math.floor(ahead)}s buffered`,
      ].filter(Boolean).join(" · ");
      if (!levels.length) {
        Alert.alert(
          "Automatic quality",
          details + "\nThis video does not offer manual quality selection.",
        );
        return;
      }
      const names: Record<string, string> = {
        tiny: "144p",
        small: "240p",
        medium: "360p",
        large: "480p",
        highres: "Highest",
      };
      const options = [
        "Auto",
        ...levels.map((l: string) => names[l] || l.slice(2) + "p"),
        "Cancel",
      ];
      ActionSheetIOS.showActionSheetWithOptions(
        { title: "Quality", message: details, options, cancelButtonIndex: options.length - 1 },
        (index) => {
          if (index === options.length - 1) return;
          if (native) fallback();
          const level = JSON.stringify(levels[index - 1] || "auto");
          run(
            "const p=document.querySelector('#movie_player');p?.setPlaybackQualityRange?.(" +
              level +
              "," +
              level +
              ");p?.setPlaybackQuality?.(" +
              level +
              ")",
          );
        },
      );
      return;
    }
    if (data.startsWith("watch:") && watchURL(data.slice(6))) {
      open(data.slice(6));
      return;
    }
    if (
      data.startsWith("handoff:") &&
      !active.current &&
      transfer.current === "handoff" &&
      player.status === "readyToPlay"
    ) {
      try {
        const [time, resume] = JSON.parse(data.slice(8));
        if (!Number.isFinite(time)) return;
        transfer.current = "done";
        active.current = true;
        run("window.reelNative=true;v?.pause()");
        player.currentTime = time;
        player.muted = false;
        setNative(true);
        if (resume) player.play();
      } catch {
        fallback();
      }
      return;
    }
    if (!data.startsWith("media:")) {
      count(data);
      return;
    }
    try {
      const info = JSON.parse(data.slice(6));
      if (
        !Number.isFinite(info.y) ||
        !(info.height > 0) ||
        !(info.width > 0) ||
        typeof info.title !== "string"
      )
        return;
      setMedia(info);
      const contentType = streamType(info.url);
      if (
        contentType &&
        AppState.currentState === "active" &&
        transfer.current === "idle"
      ) {
        transfer.current = "loading";
        void player
          .replaceAsync({
            uri: info.url,
            contentType,
            metadata: { title: info.title },
          })
          .catch(() => {
            transfer.current = "done";
          });
      }
    } catch {}
  }
  function icon(
    name: React.ComponentProps<typeof SymbolView>["name"],
    label: string,
    onPress: () => void,
    red = false,
  ) {
    return (
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => ({
          width: 44,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.45 : 1,
        })}
      >
        <SymbolView
          name={name}
          size={19}
          tintColor={red ? "#ff374f" : "white"}
        />
      </Pressable>
    );
  }
  const isPlaying = native ? playing : media.playing;
  const toggle = () =>
    native
      ? playing
        ? player.pause()
        : player.play()
      : run("if(v)v.paused?v.play():v.pause()");
  const seek = (seconds: number) =>
    native ? player.seekBy(seconds) : run("if(v)v.currentTime+=" + seconds);
  const w = width - insets.left - insets.right;
  const h = height - insets.top - insets.bottom;
  const ratio = media.width ? w / media.width : 1;
  const stageHeight = media.height * ratio || (w * 9) / 16;
  const scale = mini ? Math.min(112 / w, 64 / stageHeight) : 1;
  const y = media.y * ratio;
  // Crop only the mobile site's standard header. Keep consent and error pages intact.
  const crop = media.y >= 36 && media.y <= 60 ? y : 0;
  const bar = mini ? 0 : 50;
  return (
    <Animated.View
      style={[
        styles.sheet,
        entrance,
        {
          left: full ? 0 : insets.left + (mini ? 8 : 0),
          right: full ? 0 : insets.right + (mini ? 8 : 0),
          bottom: full ? 0 : insets.bottom + (mini ? miniBottom : 0),
          height: full ? height : mini ? 68 : h,
          backgroundColor: full ? "black" : "#111",
          borderRadius: mini ? 18 : 0,
        },
      ]}
    >
      <View
        style={{
          position: "absolute",
          overflow: "hidden",
          top: full ? 0 : mini ? 2 : bar,
          left: 0,
          width: full ? width : mini ? 112 : w,
          height: full ? height : mini ? 64 : h - bar - 54,
        }}
        pointerEvents={mini || full ? "none" : "auto"}
      >
        <View
          style={{
            width: full ? width : w,
            height: full ? height : h - 104 + crop,
            transformOrigin: "top left",
            transform: [
              { scale },
              { translateY: full ? 0 : mini ? -y : -crop },
            ],
          }}
        >
          <WebView<{}>
            ref={web}
            source={{ uri: url }}
            allowsInlineMediaPlayback
            scrollEnabled={!full}
            contentInsetAdjustmentBehavior="never"
            sharedCookiesEnabled
            allowsPictureInPictureMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            injectedJavaScriptBeforeContentLoaded={script}
            injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
            onMessage={(e) => message(e.nativeEvent.data)}
            onLoadEnd={() => setLoaded(true)}
            onShouldStartLoadWithRequest={(req) => {
              if (!req.isTopFrame) return true;
              const next = watchURL(req.url);
              if (
                next &&
                new URL(next).searchParams.get("v") !==
                  new URL(url).searchParams.get("v")
              ) {
                open(next);
                return false;
              }
              if (!next && req.url !== "about:blank" && navigate(req.url)) {
                open(req.url);
                return false;
              }
              return navigate(req.url);
            }}
          />
          {!loaded && (
            <ActivityIndicator
              style={StyleSheet.absoluteFill}
              color="#ff1744"
            />
          )}
          {native && (
            <VideoView
              ref={videoView}
              fullscreenOptions={{ enable: false }}
              contentFit={full && fill ? "cover" : "contain"}
              player={player}
              allowsPictureInPicture
              startsPictureInPictureAutomatically
              onPictureInPictureStart={() => count("pip:native entered")}
              onPictureInPictureStop={() => count("pip:native closed")}
              nativeControls={false}
              style={{
                position: "absolute",
                top: full ? 0 : y,
                width: full ? width : w,
                height: full ? height : stageHeight,
                backgroundColor: "black",
              }}
            />
          )}
        </View>
      </View>
      {full ? (
        <Fullscreen
          title={media.title || "Now playing"}
          url={url}
          playing={isPlaying}
          fill={fill}
          timer={timer}
          clock={clock}
          controlsChanged={(visible) =>
            run(
              "document.documentElement.toggleAttribute('data-reel-controls'," +
                visible +
                ");window.reelRefresh?.()",
            )
          }
          toggle={toggle}
          exit={exit}
          sleep={sleep}
          pip={pip}
          captions={captions}
          quality={() => run(inspectQuality)}
          resize={() => {
            setFill(!fill);
            run(
              "document.documentElement.toggleAttribute('data-reel-fill'," +
                !fill +
                ")",
            );
          }}
          rate={(speed) => {
            if (native) player.playbackRate = speed;
            else run("if(v)v.playbackRate=" + speed);
          }}
          seek={(seconds) => {
            clock.current = { ...clock.current, time: seconds };
            if (native) player.currentTime = seconds;
            else run("if(v)v.currentTime=" + seconds);
          }}
        />
      ) : (
        <>
          <View style={[styles.row, { height: mini ? 68 : 50 }]}>
            {mini ? (
              <Pressable
                accessibilityLabel="Expand video"
                onPress={() => setMini(false)}
                style={{ width: 112, height: 64 }}
              />
            ) : (
              icon("chevron.down", "Minimize video", () => setMini(true))
            )}
            <Pressable
              style={{ flex: 1, paddingHorizontal: 8 }}
              onPress={() => setMini(false)}
            >
              <Text
                numberOfLines={mini ? 2 : 1}
                style={{ fontSize: 14, fontWeight: "600", color: "white" }}
              >
                {media.title || "Now playing"}
              </Text>
            </Pressable>
            {!mini && native && (
              <Pressable accessibilityRole="button" accessibilityLabel="Picture in Picture" onPress={pip} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <SymbolView name="pip.enter" size={19} tintColor="white" />
              </Pressable>
            )}
            {mini
              ? icon(
                  isPlaying ? "pause.fill" : "play.fill",
                  isPlaying ? "Pause" : "Play",
                  toggle,
                )
              : icon(
                  "square.and.arrow.up",
                  "Share video",
                  () => void Share.share({ url }),
                )}
            {icon("xmark", "Close video", close)}
          </View>
          {!mini && (
            <View
              style={[
                styles.row,
                {
                  position: "absolute",
                  bottom: 4,
                  left: 8,
                  right: 8,
                  justifyContent: "space-between",
                },
              ]}
            >
              <View style={styles.row}>
                {icon(
                  timer ? "moon.fill" : "moon",
                  "Sleep timer",
                  sleep,
                  timer,
                )}
                {native
                  ? icon("globe", "Use YouTube controls and captions", fallback)
                  : icon("arrow.clockwise", "Reload player", () =>
                      web.current?.reload(),
                    )}
              </View>
              <GlassView
                colorScheme="dark"
                style={[
                  styles.row,
                  {
                    borderRadius: 24,
                    paddingHorizontal: 6,
                    gap: w < 350 ? 0 : 8,
                  },
                ]}
              >
                {icon("gobackward.10", "Back ten seconds", () => seek(-10))}
                {icon(
                  isPlaying ? "pause.fill" : "play.fill",
                  isPlaying ? "Pause" : "Play",
                  toggle,
                )}
                {icon("goforward.10", "Forward ten seconds", () => seek(10))}
              </GlassView>
              <View
                style={{ width: w < 350 ? 44 : 88, alignItems: "flex-end" }}
              >
                {icon(
                  "arrow.up.left.and.arrow.down.right",
                  "Enter fullscreen",
                  fullscreen,
                )}
              </View>
            </View>
          )}
        </>
      )}
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  sheet: { position: "absolute", backgroundColor: "#111", overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center" },
});
