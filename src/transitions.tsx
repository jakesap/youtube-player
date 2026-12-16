import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet } from "react-native";

export function useMotionEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let pending = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduce) => {
      pending = false;
      setEnabled(!reduce);
    });
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (pending) setEnabled(!reduce);
    }).catch(() => {});
    return () => {
      pending = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

function animate(value: Animated.Value, toValue: number, duration: number) {
  const animation = Animated.timing(value, {
    toValue,
    duration,
    easing: Easing.out(Easing.cubic),
    useNativeDriver: true,
    isInteraction: false,
  });
  animation.start();
  return () => animation.stop();
}

type PageProps = React.PropsWithChildren<{
  active: boolean;
  direction: number;
  path: string | null;
  motion: boolean;
}>;

export function FeedPage({ active, direction, path, motion, children }: PageProps) {
  const [visibility] = useState(() => new Animated.Value(motion ? 0 : Number(active)));
  const route = path;
  const previous = useRef({ active, route });

  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { active, route };
    if (!motion) {
      visibility.setValue(Number(active));
      return;
    }
    if (active && last.active && last.route !== route && route && last.route) {
      visibility.setValue(0.78);
    }
    return animate(visibility, Number(active), active ? 220 : 150);
  }, [active, motion, route, visibility]);

  const offset = (active ? 24 : -24) * direction;
  const translateX = useMemo(() => visibility.interpolate({
    inputRange: [0, 1],
    outputRange: [offset, 0],
  }), [visibility, offset]);

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: visibility,
          zIndex: active ? 1 : 0,
          transform: [{ translateX }],
        },
      ]}
      pointerEvents={active ? "auto" : "none"}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? "auto" : "no-hide-descendants"}
    >
      {children}
    </Animated.View>
  );
}

export function usePlayerEntrance(motion: boolean, mini: boolean, full: boolean) {
  const [progress] = useState(() => new Animated.Value(motion ? 0 : 1));
  const previous = useRef({ mini, full });
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { mini, full };
    if (!motion || full || last.full) {
      progress.setValue(1);
      return;
    }
    if (last.mini !== mini) progress.setValue(0);
    return animate(progress, 1, mini ? 160 : 230);
  }, [motion, mini, full, progress]);

  return useMemo(() => ({
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }),
    transform: [{ translateY: progress.interpolate({
      inputRange: [0, 1], outputRange: [mini ? -12 : 32, 0],
    }) }],
  }), [progress, mini]);
}
