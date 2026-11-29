import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { useQuorantaWallet } from "../wallet/wallet-context";
import Animated, {
  FadeIn,
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing
} from "react-native-reanimated";

import {
  CosmicBackdrop,
  OrbitalEmblem,
  Q_COLORS
} from "../components/QuorantaVisuals";

export default function SplashScreen() {
  const router = useRouter();
  const { account } = useQuorantaWallet();

  const progress = useSharedValue(0);
  const line = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, {
      duration: 1200,
      easing: Easing.out(Easing.exp)
    });
    line.value = withTiming(1, { duration: 2000 });

    const timer = setTimeout(() => {
      void (async () => {
        let emailSession = false;
        try {
          if (supabase) {
            const { data } = await supabase.auth.getSession();
            emailSession = Boolean(data.session);
          }
        } catch {
          // Wallet access remains available if the email identity service is unreachable.
        }
        router.replace(account || emailSession ? "/(app)" as any : "/welcome" as any);
      })();
    }, 2500);

    return () => clearTimeout(timer);
  }, [account, router, line, progress]);

  const reveal = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 20 }]
  }));

  const bar = useAnimatedStyle(() => ({
    width: `${line.value * 100}%`
  }));

  return (
    <View style={styles.screen}>
      <CosmicBackdrop />

      <View style={styles.center}>
        <Animated.View entering={FadeIn.duration(850)}>
          <OrbitalEmblem size={245} />
        </Animated.View>

        <Animated.View style={[styles.identity, reveal]}>
          <Text style={styles.wordmark}>QUORANTA</Text>
          <Text style={styles.tagline}>
            AUTONOMOUS CAPITAL. UNDER CONTROL.
          </Text>
        </Animated.View>
      </View>

      <View style={styles.footer}>
        <Animated.Text
          entering={FadeInDown.delay(600).duration(800)}
          style={styles.footerText}
        >
          BUILT FOR THE AUTONOMOUS ECONOMY
        </Animated.Text>
        <View style={styles.track}>
          <Animated.View style={[styles.progress, bar]} />
        </View>
        <Text style={styles.version}>
          SOLANA · PROGRAMMABLE FINANCIAL AUTHORITY
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Q_COLORS.background,
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 75
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 30
  },
  identity: { alignItems: "center", gap: 10 },
  wordmark: {
    color: Q_COLORS.white,
    fontSize: 25,
    fontWeight: "900",
    letterSpacing: 7
  },
  tagline: {
    color: Q_COLORS.muted,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 2
  },
  footer: { width: "78%", alignItems: "center", gap: 13 },
  footerText: {
    color: Q_COLORS.muted,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 1.8
  },
  track: {
    height: 2,
    width: "100%",
    borderRadius: 2,
    backgroundColor: "#28213A",
    overflow: "hidden"
  },
  progress: {
    height: 2,
    backgroundColor: Q_COLORS.green,
    borderRadius: 2
  },
  version: { color: Q_COLORS.dim, fontSize: 7, letterSpacing: 1 }
});
