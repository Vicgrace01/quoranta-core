import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";

import { LinearGradient } from "expo-linear-gradient";

import Animated, {
  Easing,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  interpolate
} from "react-native-reanimated";

export const Q_COLORS = {
  background: "#070710",
  background2: "#0A0D18",
  surface: "#111321",
  surface2: "#171729",
  border: "#30294B",
  violet: "#9945FF",
  violetBright: "#B56BFF",
  green: "#14F195",
  greenDark: "#15372F",
  white: "#F7F6FF",
  muted: "#A1A0B6",
  dim: "#696880",
  red: "#FF6685"
};

export function QuorantaMark({
  size = 58,
  animated = false
}: {
  size?: number;
  animated?: boolean;
}) {
  const scale = useSharedValue(0.7);
  const glow = useSharedValue(0.35);

  useEffect(() => {
    if (!animated) return;

    scale.value = withSpringValue();
    glow.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1300 }),
        withTiming(0.4, { duration: 1300 })
      ),
      -1,
      false
    );
  }, [animated, glow, scale]);

  const markStyle = useAnimatedStyle(() => ({
    transform: [{ scale: animated ? scale.value : 1 }],
    opacity: 1
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: animated ? glow.value : 0.5,
    transform: [{ scale: interpolate(glow.value, [0, 1], [0.94, 1.12]) }]
  }));

  return (
    <Animated.View style={[
      { width: size, height: size, alignItems: "center", justifyContent: "center" },
      markStyle
    ]}>
      <Animated.View style={[
        StyleSheet.absoluteFill,
        {
          borderRadius: size * 0.36,
          backgroundColor: Q_COLORS.violet,
          shadowColor: Q_COLORS.violet,
          shadowOpacity: 0.9,
          shadowRadius: size * 0.45,
          elevation: 15
        },
        glowStyle
      ]} />

      <LinearGradient
        colors={[Q_COLORS.violetBright, Q_COLORS.violet, "#35155F"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.34,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderColor: "rgba(255,255,255,0.25)"
        }}
      >
        <Text style={{
          color: "#FFFFFF",
          fontSize: size * 0.62,
          fontWeight: "900",
          letterSpacing: -2
        }}>
          Q
        </Text>
      </LinearGradient>
    </Animated.View>
  );
}

function withSpringValue() {
  return withSequence(
    withTiming(1.08, { duration: 500 }),
    withTiming(1, { duration: 450 })
  );
}

export function OrbitalEmblem({
  size = 250
}: {
  size?: number;
}) {
  const rotation = useSharedValue(0);
  const reverse = useSharedValue(360);
  const pulse = useSharedValue(0.9);

  useEffect(() => {
    rotation.value = withRepeat(
      withTiming(360, {
        duration: 24000,
        easing: Easing.linear
      }),
      -1,
      false
    );

    reverse.value = withRepeat(
      withTiming(0, {
        duration: 16000,
        easing: Easing.linear
      }),
      -1,
      false
    );

    pulse.value = withRepeat(
      withSequence(
        withTiming(1.08, { duration: 1700 }),
        withTiming(0.94, { duration: 1700 })
      ),
      -1,
      true
    );
  }, [pulse, reverse, rotation]);

  const orbitA = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }]
  }));

  const orbitB = useAnimatedStyle(() => ({
    transform: [{ rotate: `${reverse.value}deg` }]
  }));

  const coreStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }]
  }));

  return (
    <View style={{
      width: size,
      height: size,
      alignItems: "center",
      justifyContent: "center"
    }}>
      <Animated.View style={[
        styles.orbitOuter,
        {
          width: size * 0.94,
          height: size * 0.94,
          borderRadius: size,
          borderColor: "rgba(153,69,255,0.44)"
        },
        orbitA
      ]}>
        <View style={styles.orbitNodeViolet} />
        <View style={styles.orbitNodeGreen} />
      </Animated.View>

      <Animated.View style={[
        styles.orbitInner,
        {
          width: size * 0.71,
          height: size * 0.71,
          borderRadius: size,
          borderColor: "rgba(20,241,149,0.32)"
        },
        orbitB
      ]}>
        <View style={styles.orbitNodeGreen2} />
        <View style={styles.orbitNodeViolet2} />
      </Animated.View>

      <Animated.View style={[styles.orbitalCore, coreStyle]}>
        <QuorantaMark size={size * 0.36} />
      </Animated.View>

      <View style={{
        position: "absolute",
        width: size * 0.53,
        height: size * 0.53,
        borderWidth: 1,
        borderRadius: size,
        borderColor: "rgba(255,255,255,0.08)"
      }} />
    </View>
  );
}

export function CosmicBackdrop() {
  const drift = useSharedValue(0);
  const drift2 = useSharedValue(0);
  const rotate = useSharedValue(0);

  useEffect(() => {
    drift.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 6500, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: 6500, easing: Easing.inOut(Easing.quad) })
      ),
      -1,
      false
    );

    drift2.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 8500 }),
        withTiming(0, { duration: 8500 })
      ),
      -1,
      false
    );

    rotate.value = withRepeat(
      withTiming(360, { duration: 50000, easing: Easing.linear }),
      -1,
      false
    );
  }, [drift, drift2, rotate]);

  const auraA = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(drift.value, [0, 1], [-35, 35]) },
      { translateY: interpolate(drift.value, [0, 1], [20, -30]) },
      { scale: interpolate(drift.value, [0, 1], [0.9, 1.2]) }
    ],
    opacity: interpolate(drift.value, [0, 1], [0.2, 0.38])
  }));

  const auraB = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(drift2.value, [0, 1], [35, -35]) },
      { translateY: interpolate(drift2.value, [0, 1], [-20, 28]) },
      { scale: interpolate(drift2.value, [0, 1], [1.12, 0.88]) }
    ],
    opacity: interpolate(drift2.value, [0, 1], [0.13, 0.32])
  }));

  const gridStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value}deg` }]
  }));

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={["#070610", "#0B0D1B", "#080D15", "#080B13"]}
        locations={[0, 0.36, 0.73, 1]}
        style={StyleSheet.absoluteFill}
      />

      <Animated.View style={[
        styles.aura,
        { top: -150, left: -150, backgroundColor: "#6F31CE" },
        auraA
      ]} />

      <Animated.View style={[
        styles.aura,
        { bottom: -140, right: -150, backgroundColor: "#087B65" },
        auraB
      ]} />

      <Animated.View style={[
        styles.ambientRing,
        gridStyle
      ]} />
    </View>
  );
}

const styles = StyleSheet.create({
  orbitOuter: {
    position: "absolute",
    borderWidth: 1,
    borderStyle: "dashed",
    justifyContent: "space-between",
    alignItems: "center"
  },
  orbitInner: {
    position: "absolute",
    borderWidth: 1.2,
    borderStyle: "solid",
    justifyContent: "space-around",
    alignItems: "flex-start"
  },
  orbitNodeViolet: {
    width: 10,
    height: 10,
    borderRadius: 6,
    backgroundColor: Q_COLORS.violetBright,
    shadowColor: Q_COLORS.violet,
    shadowOpacity: 1,
    shadowRadius: 13
  },
  orbitNodeGreen: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Q_COLORS.green,
    alignSelf: "flex-end"
  },
  orbitNodeGreen2: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Q_COLORS.green,
    alignSelf: "flex-end"
  },
  orbitNodeViolet2: {
    width: 6,
    height: 6,
    borderRadius: 4,
    backgroundColor: Q_COLORS.violetBright
  },
  orbitalCore: {
    width: "49%",
    height: "49%",
    borderRadius: 100,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(22,16,43,0.8)",
    borderWidth: 1,
    borderColor: "rgba(180,120,255,0.2)"
  },
  aura: {
    position: "absolute",
    width: 300,
    height: 300,
    borderRadius: 160
  },
  ambientRing: {
    position: "absolute",
    top: "31%",
    left: "5%",
    width: 340,
    height: 340,
    borderRadius: 180,
    borderWidth: 1,
    borderColor: "rgba(153,69,255,0.035)"
  }
});
