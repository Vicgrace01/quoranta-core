import React from "react";
import {
  Pressable, ScrollView, StyleSheet, Text, View
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";

import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp
} from "react-native-reanimated";

import {
  CosmicBackdrop,
  OrbitalEmblem,
  QuorantaMark,
  Q_COLORS
} from "../components/QuorantaVisuals";

export default function WelcomeScreen() {
  const router = useRouter();
  const networkLabel =
    process.env.EXPO_PUBLIC_NETWORK_LABEL ?? "SOLANA NETWORK";

  const go = (intent: "create" | "signin") => {
    // Navigate immediately; native haptics are optional feedback.
    router.push({ pathname: "/auth", params: { intent } } as any);
    void Haptics.impactAsync(
      Haptics.ImpactFeedbackStyle.Medium
    ).catch(() => {});
  };

  return (
    <SafeAreaView style={styles.safe}>
      <CosmicBackdrop />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={FadeIn.duration(700)} style={styles.header}>
          <View style={styles.brand}>
            <QuorantaMark size={42} animated />
            <View>
              <Text style={styles.brandName}>QUORANTA</Text>
              <Text style={styles.brandMeta}>FINANCIAL AUTHORITY LAYER</Text>
            </View>
          </View>
          <View style={styles.networkBadge}>
            <View style={styles.dot} />
            <Text style={styles.networkText}>{networkLabel.toUpperCase()}</Text>
          </View>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(150).duration(850)}
          style={styles.hero}
        >
          <View style={styles.heroLabel}>
            <View style={styles.numberBadge}>
              <Text style={styles.numberText}>01</Text>
            </View>
            <Text style={styles.eyebrow}>
              THE AUTONOMOUS ECONOMY NEEDS RULES
            </Text>
          </View>

          <Text style={styles.headline}>
            Give agents{"\n"}
            <Text style={styles.violet}>power.</Text>{" "}
            Keep{"\n"}
            <Text style={styles.green}>control.</Text>
          </Text>

          <Text style={styles.description}>
            Shared treasuries. Independent agents. Enforceable spending
            policies. Every payment accountable on-chain.
          </Text>
        </Animated.View>

        <Animated.View
          entering={FadeInUp.delay(230).duration(950)}
          style={styles.orbitStage}
        >
          <OrbitalEmblem size={258} />

          <View style={styles.floatCard}>
            <View style={styles.floatTop}>
              <View style={styles.dot} />
              <Text style={styles.floatLabel}>POLICY ENGINE</Text>
              <Text style={styles.live}>LIVE</Text>
            </View>
            <Text style={styles.floatTitle}>Programmable capital</Text>
            <Text style={styles.floatSub}>
              AUTHORIZE · LIMIT · SETTLE
            </Text>
          </View>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(350).duration(800)}
          style={styles.featureStrip}
        >
          {[
            ["01", "SHARED", "Collateral"],
            ["02", "POLICY", "Enforcement"],
            ["03", "PROOF", "Settlement"]
          ].map((item, index) => (
            <React.Fragment key={item[0]}>
              {index > 0 && <View style={styles.featureDivider} />}
              <View style={styles.feature}>
                <Text style={styles.featureNumber}>{item[0]}</Text>
                <Text style={styles.featureTitle}>{item[1]}</Text>
                <Text style={styles.featureCaption}>{item[2]}</Text>
              </View>
            </React.Fragment>
          ))}
        </Animated.View>

        <Animated.View
          entering={FadeInUp.delay(480).duration(850)}
          style={styles.actions}
        >
          <Pressable
            onPress={() => void go("create")}
            accessibilityRole="button"
            accessibilityLabel="Create your Quoranta treasury"
            accessibilityHint="Connect your Solana wallet to establish treasury authority"
            android_ripple={{ color: "rgba(255,255,255,0.16)" }}
            style={({ pressed }) => [
              styles.primaryOuter,
              pressed && styles.actionPressed
            ]}
          >
            <LinearGradient
              colors={[Q_COLORS.violetBright, Q_COLORS.violet, "#42216F"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.primary}
            >
              <Text style={styles.primaryText}>Create your treasury</Text>
              <Text style={styles.arrow}>↗</Text>
            </LinearGradient>
          </Pressable>

          <Pressable
            onPress={() => void go("signin")}
            accessibilityRole="button"
            accessibilityLabel="Connect an existing wallet"
            android_ripple={{ color: "rgba(153,69,255,0.14)" }}
            style={({ pressed }) => [
              styles.secondary,
              pressed && styles.actionPressed
            ]}
          >
            <Text style={styles.secondaryText}>I already have a wallet</Text>
            <Text style={styles.secondaryArrow}>→</Text>
          </Pressable>

          <Text style={styles.footnote}>
            NON-CUSTODIAL IDENTITY · ON-CHAIN POLICY · VERIFIED SETTLEMENT
          </Text>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Q_COLORS.background },
  content: { paddingHorizontal: 23, paddingTop: 13, paddingBottom: 34 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandName: {
    color: Q_COLORS.white,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 2.7
  },
  brandMeta: {
    color: Q_COLORS.muted,
    fontSize: 7,
    letterSpacing: 1.2,
    marginTop: 4
  },
  networkBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "#30284A",
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 20
  },
  dot: {
    height: 6,
    width: 6,
    borderRadius: 4,
    backgroundColor: Q_COLORS.green
  },
  networkText: {
    color: Q_COLORS.muted,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.8
  },
  hero: { marginTop: 45, gap: 17 },
  heroLabel: { flexDirection: "row", alignItems: "center", gap: 9 },
  numberBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: "#241747",
    alignItems: "center",
    justifyContent: "center"
  },
  numberText: { color: Q_COLORS.violetBright, fontSize: 9, fontWeight: "900" },
  eyebrow: {
    color: Q_COLORS.muted,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.1
  },
  headline: {
    color: Q_COLORS.white,
    fontSize: 47,
    lineHeight: 51,
    fontWeight: "900",
    letterSpacing: -2
  },
  violet: { color: Q_COLORS.violetBright },
  green: { color: Q_COLORS.green },
  description: {
    color: Q_COLORS.muted,
    fontSize: 13,
    lineHeight: 21,
    maxWidth: 325
  },
  orbitStage: {
    height: 298,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 5
  },
  floatCard: {
    position: "absolute",
    bottom: 5,
    left: 0,
    right: 0,
    backgroundColor: "rgba(19,17,35,0.96)",
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "rgba(153,69,255,0.36)",
    paddingHorizontal: 14,
    paddingVertical: 11
  },
  floatTop: { flexDirection: "row", alignItems: "center", gap: 7 },
  floatLabel: {
    color: Q_COLORS.muted,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 1.4,
    flex: 1
  },
  live: { color: Q_COLORS.green, fontSize: 7, fontWeight: "900" },
  floatTitle: {
    color: Q_COLORS.white,
    fontSize: 13,
    fontWeight: "800",
    marginTop: 8
  },
  floatSub: {
    color: Q_COLORS.muted,
    fontSize: 8,
    letterSpacing: 1,
    marginTop: 4
  },
  featureStrip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    backgroundColor: "rgba(17,19,33,0.84)",
    borderWidth: 1,
    borderColor: "#27223B",
    borderRadius: 15,
    paddingVertical: 15
  },
  feature: { flex: 1, alignItems: "center", gap: 5 },
  featureNumber: { color: Q_COLORS.violetBright, fontSize: 8, fontWeight: "900" },
  featureTitle: {
    color: Q_COLORS.white,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1
  },
  featureCaption: { color: Q_COLORS.muted, fontSize: 8 },
  featureDivider: { width: 1, height: 34, backgroundColor: "#363047" },
  actions: { gap: 12, marginTop: 24 },
  actionPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.98 }]
  },
  primaryOuter: { borderRadius: 14, overflow: "hidden" },
  primary: {
    minHeight: 56,
    borderRadius: 14,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  primaryText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  arrow: { color: "#FFFFFF", fontSize: 23 },
  secondary: {
    minHeight: 51,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#3B3154",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10
  },
  secondaryText: { color: Q_COLORS.white, fontSize: 11, fontWeight: "800" },
  secondaryArrow: { color: Q_COLORS.green, fontSize: 18 },
  footnote: {
    color: Q_COLORS.dim,
    fontSize: 7,
    letterSpacing: 0.7,
    textAlign: "center",
    marginTop: 5,
    lineHeight: 13
  }
});
