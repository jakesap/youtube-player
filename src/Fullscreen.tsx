import React, { useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Pressable,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { selectionAsync } from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Orientation from "expo-screen-orientation";

export type Clock = {
  time: number;
  duration: number;
  buffer: number;
  rate: number;
  captions: boolean;
  waiting: boolean;
};
export const initialClock: Clock = {
  time: 0,
  duration: 0,
  buffer: 0,
  rate: 1,
  captions: false,
  waiting: false,
};
type Props = {
  title: string;
  controlsChanged: (visible: boolean) => void;
  url: string;
  playing: boolean;
  fill: boolean;
  timer: boolean;
  clock: React.RefObject<Clock>;
  toggle: () => void;
  exit: () => void;
  resize: () => void;
  captions: () => void;
  sleep: () => void;
  pip: () => void;
  quality: () => void;
  rate: (speed: number) => void;
  seek: (seconds: number) => void;
};
function timestamp(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  const part = (n: number) => String(n).padStart(2, "0");
  return (
    (value >= 3600 ? Math.floor(value / 3600) + ":" : "") +
    part(Math.floor(value / 60) % 60) +
    ":" +
    part(value % 60)
  );
}
function menu(title: string, items: string[], select: (index: number) => void) {
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title,
      options: [...items, "Cancel"],
      cancelButtonIndex: items.length,
      userInterfaceStyle: "dark",
    },
    (index) => {
      if (index < items.length) select(index);
    },
  );
}
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const glass = isLiquidGlassAvailable();
function Pill({
  children,
  large = false,
}: {
  children: React.ReactNode;
  large?: boolean;
}) {
  return (
    <GlassView
      colorScheme="dark"
      tintColor="rgba(8,8,12,0.34)"
      style={[
        s.pill,
        {
          backgroundColor: glass ? "transparent" : "#222b",
          borderRadius: large ? 40 : 24,
        },
      ]}
    >
      {children}
    </GlassView>
  );
}

// Re-entering fullscreen during the return rotation cancels the pending unlock.
let restoreTimer: ReturnType<typeof setTimeout> | undefined;
export function Fullscreen(p: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [visible, show] = useState(true);
  const [clock, setClock] = useState(p.clock.current);
  const [drag, setDrag] = useState<number | null>(null);
  const [flash, setFlash] = useState("");
  const [track, setTrack] = useState(1);
  const startY = useRef(0);
  useEffect(() => {
    p.controlsChanged(visible);
  }, [visible]);
  const last = useRef({ at: 0, side: 0 });
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastAction = useRef(Date.now());
  const touch = () => {
    clearTimeout(tapTimer.current);
    lastAction.current = Date.now();
    show(true);
  };
  useEffect(() => {
    clearTimeout(restoreTimer);
    const fromPortrait = height > width;
    void Orientation.lockAsync(Orientation.OrientationLock.LANDSCAPE).catch(
      () => {},
    );
    return () => {
      clearTimeout(tapTimer.current);
      const unlock = () => void Orientation.unlockAsync().catch(() => {});
      if (fromPortrait) {
        // Unlocking alone leaves iOS at its current landscape orientation.
        void Orientation.lockAsync(
          Orientation.OrientationLock.PORTRAIT_UP,
        ).catch(() => {});
        restoreTimer = setTimeout(unlock, 500);
      } else unlock();
    };
  }, []);
  useEffect(() => {
    touch();
  }, [p.playing]);
  useEffect(() => {
    const id = setInterval(() => {
      if (visible) setClock(p.clock.current);
      if (p.playing && drag === null && Date.now() - lastAction.current > 3200)
        show(false);
    }, 200);
    return () => clearInterval(id);
  }, [p.playing, drag === null, visible]);
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(""), 650);
    return () => clearTimeout(id);
  }, [flash]);
  const duration = clock.duration || 0;
  const position = drag ?? clock.time;
  const pct = (n: number) =>
    Math.max(0, Math.min(1, duration ? n / duration : 0));
  function jump(delta: number) {
    touch();
    if (duration)
      p.seek(Math.max(0, Math.min(duration, p.clock.current.time + delta)));
  }
  function tap(x: number) {
    const side = x < width * 0.38 ? -1 : x > width * 0.62 ? 1 : 0;
    clearTimeout(tapTimer.current);
    if (
      side &&
      last.current.side === side &&
      Date.now() - last.current.at < 275
    ) {
      last.current.at = 0;
      jump(side * 10);
      setFlash(side < 0 ? "−10 s" : "+10 s");
      return;
    }
    last.current = { at: Date.now(), side };
    if (!visible) touch();
    else if (!side) show(false);
    else tapTimer.current = setTimeout(() => show(false), 275);
  }
  function button(
    name: React.ComponentProps<typeof SymbolView>["name"],
    label: string,
    action: () => void,
    size = 20,
    accent = false,
  ) {
    return (
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={() => {
          touch();
          void selectionAsync().catch(() => {});
          action();
        }}
        style={({ pressed }) => ({
          width: size > 30 ? 74 : size > 22 ? 54 : 44,
          height: size > 30 ? 74 : size > 22 ? 54 : 44,
          justifyContent: "center",
          alignItems: "center",
          opacity: pressed ? 0.6 : 1,
          transform: [{ scale: pressed ? 0.9 : 1 }],
        })}
      >
        <SymbolView
          name={name}
          size={size}
          tintColor={accent ? "#ff3859" : "white"}
        />
      </Pressable>
    );
  }
  function settings() {
    menu(
      "Playback",
      [
        "Speed · " + clock.rate + "×",
        "Quality",
        p.timer ? "Sleep timer · On" : "Sleep timer",
        "Share",
      ],
      (i) => {
        if (i === 0)
          menu(
            "Playback speed",
            speeds.map((n) => (clock.rate === n ? "✓  " : "") + n + "×"),
            (index) => p.rate(speeds[index]),
          );
        if (i === 1) p.quality();
        if (i === 2) p.sleep();
        if (i === 3) void Share.share({ url: p.url });
      },
    );
  }
  const timeAt = (x: number) => Math.min(1, Math.max(0, x / track)) * duration;
  const left = Math.max(16, insets.left + 6),
    right = Math.max(16, insets.right + 6);
  return (
    <View style={StyleSheet.absoluteFill}>
      <StatusBar hidden animated />
      <Pressable
        style={StyleSheet.absoluteFill}
        accessibilityLabel="Show or hide playback controls"
        onPressIn={(e) => {
          startY.current = e.nativeEvent.pageY;
        }}
        onPress={(e) => {
          if (e.nativeEvent.pageY - startY.current > 70) p.exit();
          else tap(e.nativeEvent.locationX);
        }}
      />
      {visible && (
        <View
          pointerEvents="box-none"
          style={[StyleSheet.absoluteFill, { backgroundColor: "#0003" }]}
        >
          <View
            pointerEvents="box-none"
            style={[s.line, { top: insets.top + 10, left, right }]}
          >
            <Pill>{button("chevron.down", "Exit fullscreen", p.exit)}</Pill>
            <Text
              pointerEvents="none"
              numberOfLines={1}
              style={[s.text, { flex: 1, fontSize: 17, marginHorizontal: 14 }]}
            >
              {p.title}
            </Text>
            <Pill>
              {button(
                clock.captions ? "captions.bubble.fill" : "captions.bubble",
                "Captions",
                p.captions,
                20,
                clock.captions,
              )}
              {button("gearshape", "Playback settings", settings)}
            </Pill>
          </View>
          <View
            pointerEvents="box-none"
            style={[
              s.line,
              { top: "50%", marginTop: -37, alignSelf: "center", gap: 32 },
            ]}
          >
            <Pill large>
              {button("gobackward.10", "Back 10 seconds", () => jump(-10), 25)}
            </Pill>
            <Pill large>
              {button(
                p.playing ? "pause.fill" : "play.fill",
                p.playing ? "Pause" : "Play",
                p.toggle,
                33,
              )}
            </Pill>
            <Pill large>
              {button("goforward.10", "Forward 10 seconds", () => jump(10), 25)}
            </Pill>
          </View>
          <View
            pointerEvents="box-none"
            style={{
              position: "absolute",
              left,
              right,
              bottom: Math.max(10, insets.bottom),
            }}
          >
            <View
              style={[s.row, { justifyContent: "space-between" }]}
              pointerEvents="box-none"
            >
              <Pill>
                <Text
                  style={[
                    s.text,
                    { fontVariant: ["tabular-nums"], paddingHorizontal: 15, paddingVertical: 12 },
                  ]}
                >
                  {timestamp(position)}
                  {duration ? "  /  " + timestamp(duration) : ""}
                </Text>
              </Pill>
              <Pill>
                {button("pip.enter", "Picture in Picture", p.pip)}
                {button(
                  p.fill
                    ? "arrow.down.right.and.arrow.up.left"
                    : "arrow.up.left.and.arrow.down.right",
                  "Toggle zoom",
                  p.resize,
                )}
                {button(
                  "arrow.down.right.and.arrow.up.left.square",
                  "Exit fullscreen",
                  p.exit,
                )}
              </Pill>
            </View>
            <View
              accessibilityRole="adjustable"
              accessibilityLabel="Playback position"
              accessibilityValue={{ text: timestamp(position) }}
              accessibilityActions={[
                { name: "increment" },
                { name: "decrement" },
              ]}
              onAccessibilityAction={(e) =>
                jump(e.nativeEvent.actionName === "increment" ? 10 : -10)
              }
              onLayout={(e) => setTrack(e.nativeEvent.layout.width)}
              style={{ height: 36, justifyContent: "center" }}
              onStartShouldSetResponder={() => duration > 0}
              onResponderGrant={(e) => {
                touch();
                setDrag(timeAt(e.nativeEvent.locationX));
              }}
              onResponderMove={(e) => setDrag(timeAt(e.nativeEvent.locationX))}
              onResponderRelease={(e) => {
                p.seek(timeAt(e.nativeEvent.locationX));
                setDrag(null);
                touch();
              }}
              onResponderTerminate={() => setDrag(null)}
            >
              <View
                pointerEvents="none"
                style={{
                  height: drag === null ? 4 : 7,
                  borderRadius: 5,
                  backgroundColor: "#ffffff55",
                }}
              >
                <View
                  style={[
                    s.track,
                    {
                      width: pct(clock.buffer) * track,
                      backgroundColor: "#ffffff66",
                    },
                  ]}
                />
                <View
                  style={[
                    s.track,
                    {
                      width: pct(position) * track,
                      backgroundColor: "#ff1744",
                    },
                  ]}
                />
                <View
                  style={{
                    position: "absolute",
                    left: pct(position) * track - 7,
                    top: "50%",
                    marginTop: -7,
                    width: 14,
                    height: 14,
                    borderRadius: 7,
                    backgroundColor: "#ff1744",
                    transform: [{ scale: drag === null ? 1 : 1.4 }],
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      )}
      {!!flash && (
        <Text
          pointerEvents="none"
          style={[
            s.text,
            { position: "absolute", top: "30%", alignSelf: "center" },
          ]}
        >
          {flash}
        </Text>
      )}
      {clock.waiting && !visible && (
        <ActivityIndicator
          pointerEvents="none"
          color="white"
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  line: { position: "absolute", flexDirection: "row", alignItems: "center" },
  pill: { flexDirection: "row", alignItems: "center", overflow: "hidden" },
  text: {
    fontSize: 14,
    color: "white",
    fontWeight: "600",
    textShadowColor: "#0009",
    textShadowRadius: 4,
  },
  track: { position: "absolute", height: "100%", borderRadius: 5 },
});
