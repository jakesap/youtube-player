import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Platform,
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
import * as Orientation from "expo-screen-orientation";
import { WebView } from "react-native-webview";
import { usePlayerEntrance } from "./transitions";
import { miniBottom } from "./navigation";
import { injection } from "./config";
import { installPiP } from "./pip";
import { monitor, taps, watchURL } from "./watch";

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
// Reopening during portrait restoration must cancel the pending unlock.
let restoreTimer: ReturnType<typeof setTimeout>;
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
  const web = useRef<WebView<object>>(null);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [full, setFull] = useState(false);
  const [mini, setMini] = useState(false);
  const entrance = usePlayerEntrance(motion, mini);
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
  const wasPortrait = useRef(false);
  useEffect(() => {
    if (!full) return;
    clearTimeout(restoreTimer);
    void Orientation.lockAsync(Orientation.OrientationLock.LANDSCAPE_LEFT).catch(() => {});
    return () => {
      const unlock = () => void Orientation.unlockAsync().catch(() => {});
      if (wasPortrait.current) {
        void Orientation.lockAsync(Orientation.OrientationLock.PORTRAIT_UP).catch(() => {});
        restoreTimer = setTimeout(unlock, 500);
      } else unlock();
    };
  }, [full]);
  // iOS can ignore a rotation during the native player presentation.
  const portrait = height > width;
  useEffect(() => {
    if (!full || !portrait) return;
    const retry = setTimeout(() => {
      void Orientation.lockAsync(Orientation.OrientationLock.LANDSCAPE_LEFT).catch(
        () => Alert.alert("Unable to rotate fullscreen video"),
      );
    }, 700);
    return () => clearTimeout(retry);
  }, [full, portrait]);
  const pip = () => run("window.reelEnterPiP?.()");
  function message(data: string) {
    if (data === "reel:fullscreen") {
      if (!full) wasPortrait.current = portrait;
      setFull(true);
      return;
    }
    if (data === "reel:inline") {
      setFull(false);
      return;
    }
    if (data === "reel:no-fullscreen") {
      Alert.alert("Fullscreen unavailable", "Start playback and try again.");
      return;
    }
    if (data === "reel:no-pip") {
      Alert.alert("Picture in Picture unavailable");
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
  const isPlaying = media.playing;
  const toggle = () => run("if(v)v.paused?v.play():v.pause()");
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
          left: insets.left + (mini ? 8 : 0),
          right: insets.right + (mini ? 8 : 0),
          bottom: insets.bottom + (mini ? miniBottom : 0),
          height: mini ? 68 : h,
          borderRadius: mini ? 18 : 0,
        },
      ]}
    >
      <View
        style={{
          position: "absolute",
          overflow: "hidden",
          top: mini ? 2 : bar,
          left: 0,
          width: mini ? 112 : w,
          height: mini ? 64 : h - bar - 54,
        }}
        pointerEvents={mini ? "none" : "auto"}
      >
        <View
          style={{
            width: w,
            height: h - 104 + crop,
            transformOrigin: "top left",
            transform: [
              { scale },
              { translateY: mini ? -y : -crop },
            ],
          }}
        >
          <WebView<object>
            ref={web}
            source={{ uri: url }}
            allowsInlineMediaPlayback
            allowsFullscreenVideo
            onLoadStart={() => setFull(false)}
            contentInsetAdjustmentBehavior="never"
            sharedCookiesEnabled
            allowsPictureInPictureMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            injectedJavaScriptBeforeContentLoaded={script}
            injectedJavaScript={Platform.OS === "android" ? monitor : undefined}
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
      <View style={[styles.row, { height: mini ? 68 : 50 }]}>
        {mini ? (
          <Pressable
            accessibilityLabel="Expand video"
            onPress={() => setMini(false)}
            style={{ width: 112, height: 64 }}
          />
        ) : (
          <IconButton name={{ ios: "chevron.down", android: "keyboard_arrow_down" }} label="Minimize video" onPress={() => setMini(true)} />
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
          <IconButton name={{ ios: "pip.enter", android: "picture_in_picture" }} label="Picture in Picture" onPress={pip} />
        )}
        {mini ? (
          <IconButton
            name={isPlaying ? { ios: "pause.fill", android: "pause" } : { ios: "play.fill", android: "play_arrow" }}
            label={isPlaying ? "Pause" : "Play"}
            onPress={toggle}
          />
        ) : (
          <IconButton
            name={{ ios: "square.and.arrow.up", android: "share" }}
            label="Share video"
            onPress={() => void Share.share(Platform.OS === "ios" ? { url } : { message: url })}
          />
        )}
        <IconButton name={{ ios: "xmark", android: "close" }} label="Close video" onPress={close} />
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
            <IconButton
              name={{ ios: timer ? "moon.fill" : "moon", android: "bedtime" }}
              label="Sleep timer"
              onPress={sleep}
              red={timer}
            />
            <IconButton name={{ ios: "arrow.clockwise", android: "refresh" }} label="Reload player" onPress={() => web.current?.reload()} />
          </View>
          {Platform.OS === "ios" && (
            <IconButton
              name="arrow.up.left.and.arrow.down.right"
              label="Enter fullscreen"
              onPress={() => web.current?.injectJavaScript("window.reelFullscreen?.();true;")}
            />
          )}
        </View>
      )}
    </Animated.View>
  );
}
function IconButton({ name, label, onPress, red }: {
  name: React.ComponentProps<typeof SymbolView>["name"];
  label: string;
  onPress: () => void;
  red?: boolean;
}) {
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

const styles = StyleSheet.create({
  sheet: { position: "absolute", backgroundColor: "#111", overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center" },
});
