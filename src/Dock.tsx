import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { SymbolView } from "expo-symbols";
import { selectionAsync } from "expo-haptics";
import { dockGap, dockHeight, tabs } from "./navigation";

type Props = {
  path: string;
  showMenu: () => void;
  timerActive: boolean;
  select: (path: (typeof tabs)[number]["path"]) => void;
};

const items = [...tabs, { label: "More", icon: "ellipsis", path: null }] as const;

export function Dock({ path, select, showMenu, timerActive }: Props) {
  const dark = useColorScheme() === "dark";
  const { bottom, left, right } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const glass = isLiquidGlassAvailable();
  return (
    <GlassView
      tintColor={dark ? "rgba(12,12,14,0.30)" : "rgba(255,255,255,0.38)"}
      style={[
        s.dock,
        {
          bottom: bottom + dockGap,
          width: Math.min(388, width - left - right - 28),
          backgroundColor: glass ? "transparent" : dark ? "#242424" : "#f4f4f4",
        },
      ]}
    >
      {items.map((tab) => {
        const active = tab.path === path;
        const menu = tab.path === null;
        const color = active || (menu && timerActive)
          ? dark
            ? "#ff5265"
            : "#d4002d"
          : dark
            ? "#fff"
            : "#141414";
        return (
          <Pressable
            key={tab.label}
            accessibilityRole={menu ? "button" : "tab"}
            accessibilityState={menu ? undefined : { selected: active }}
            accessibilityHint={menu && timerActive ? "Sleep timer is on" : undefined}
            accessibilityLabel={tab.label}
            onPressIn={() => void selectionAsync().catch(() => {})}
            onPress={menu ? showMenu : () => select(tab.path)}
            style={({ pressed }) => [
              s.tab,
              {
                backgroundColor:
                  active || pressed
                    ? dark
                      ? "#ffffff23"
                      : "#00000010"
                    : "transparent",
                transform: [{ scale: pressed ? 0.92 : 1 }],
              },
            ]}
          >
            <SymbolView
              name={!menu && active ? tab.selected : tab.icon}
              size={23}
              tintColor={color}
            />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.25}
              style={[s.label, { color }]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </GlassView>
  );
}
const s = StyleSheet.create({
  dock: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    borderRadius: dockHeight / 2,
    height: dockHeight,
    padding: 5,
  },
  tab: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 28,
    gap: 3,
    paddingHorizontal: 3,
  },
  label: { fontSize: 11, fontWeight: "600" },
});
