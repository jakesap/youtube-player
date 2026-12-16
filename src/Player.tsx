import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  ActionSheetIOS,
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
  const web = useRef<WebView<{}>>(null);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [full, setFull] = useState(false);
  const [fill, setFill] = useState(false);
  const clock = useRef(initialClock);
  const [mini, setMini] = useState(false);
  const entrance = usePlayerEntrance(motion, mini, full);
  const [loaded, setLoaded] = useState(false);
  const [media, setMedia] = useState({
    playing: false,
    title: "",
    y: 0,
    height: 0,
    width: 0,
  });
  const run = (code: string) =>
    web.current?.injectJavaScript(
      "(()=>{const v=window.reelVideo?.();" + code + "})();true;",
    );
  useEffect(() => {
    pauseRef.current = () => web.current?.injectJavaScript("window.reelVideo?.()?.pause();true;");
    return () => {
      pauseRef.current = null;
    };
  }, [pauseRef]);
  function fullscreen() {
    if (!media.width) {
      Alert.alert(
        "Start playback first",
        "Open fullscreen once the video has loaded.",
      );
      return;
    }
    setMini(false);
    setFull(true);
    web.current?.injectJavaScript(webFullscreen);
  }
  function exit() {
    setFull(false);
    setFill(false);
    web.current?.injectJavaScript(exitWebFullscreen);
  }
  const captions = () => run(toggleCaptions);
  const pip = () => run("window.reelPiP?.(false)");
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
    if (data.startsWith("clock:")) {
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
      const size = report;
      const ahead = report.ahead;
      const details = [
        "YouTube",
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
  const isPlaying = media.playing;
  const toggle = () => run("if(v)v.paused?v.play():v.pause()");
  const seek = (seconds: number) => run("if(v)v.currentTime+=" + seconds);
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
          rate={(speed) => run("if(v)v.playbackRate=" + speed)}
          seek={(seconds) => {
            clock.current = { ...clock.current, time: seconds };
            run("if(v)v.currentTime=" + seconds);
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
            {!mini && (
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
                {icon("arrow.clockwise", "Reload player", () => web.current?.reload())}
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
