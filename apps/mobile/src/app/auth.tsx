import React, { useEffect, useState } from "react";
import {
  ActivityIndicator, Modal, Platform, Pressable,
  StyleSheet, Text, View
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuorantaWallet } from "../wallet/wallet-context";

import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import * as Haptics from "expo-haptics";

import {
  CosmicBackdrop,
  OrbitalEmblem,
  Q_COLORS
} from "../components/QuorantaVisuals";

export default function WalletAuthScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ intent?: string }>();
  const { account, connect } = useQuorantaWallet();

  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const intent = params.intent === "signin" ? "signin" : "create";

  useEffect(() => {
    if (account) router.replace("/(app)" as any);
  }, [account, router]);

  const connectWallet = async () => {
    setErrorMessage("");

    if (Platform.OS === "ios") {
      setErrorMessage(
        "Native wallet connection for iOS is not enabled in this build. Use Android or desktop Chrome with the Phantom or Solflare extension."
      );
      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      return;
    }

    setBusy(true);
    try {
      await Haptics.impactAsync(
        Haptics.ImpactFeedbackStyle.Medium
      ).catch(() => {});
      await connect();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      setErrorMessage(
        message || "The wallet did not complete the connection. Please try again."
      );

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <CosmicBackdrop />

      <View style={styles.top}>
        <Pressable
          style={({ pressed }) => [
            styles.back,
            pressed && styles.pressed
          ]}
          onPress={() => {
            void Haptics.selectionAsync().catch(() => {});
            router.back();
          }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.topLabel}>SECURE ACCESS</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.content}>
        <Animated.View entering={FadeIn.duration(750)}>
          <OrbitalEmblem size={205} />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(160).duration(800)} style={styles.copy}>
          <Text style={styles.eyebrow}>
            {intent === "create" ? "CREATE YOUR WORKSPACE" : "WELCOME BACK"}
          </Text>

          <Text style={styles.title}>
            {intent === "create" ? "Your wallet." : "Back in"}{"\n"}
            <Text style={styles.violet}>
              {intent === "create" ? "Your authority." : "control."}
            </Text>
          </Text>

          <Text style={styles.description}>
            Your Solana wallet is your identity and authorization key.
            Connect to establish access to your Quoranta workspace.
          </Text>
        </Animated.View>

        <Animated.View
          entering={FadeInDown.delay(300).duration(850)}
          style={styles.actions}
        >
          <LinearGradient
            colors={["#21153B", "#151725"]}
            style={styles.securityCard}
          >
            <View style={styles.securityIcon}>
              <Text style={styles.securityGlyph}>◇</Text>
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.securityTitle}>Your keys stay yours</Text>
              <Text style={styles.securitySub}>
                Quoranta never receives or stores your wallet&apos;s private key.
              </Text>
            </View>
          </LinearGradient>

          <Pressable
            disabled={busy}
            onPress={() => void connectWallet()}
            accessibilityRole="button"
            accessibilityLabel="Connect Solana wallet"
            accessibilityState={{ disabled: busy }}
            style={({ pressed }) => [
              styles.connectOuter,
              pressed && !busy && styles.pressed
            ]}
          >
            <LinearGradient
              colors={["#B16DFF", "#9945FF", "#6427BC"]}
              style={styles.connect}
            >
              <Text style={styles.connectText}>
                {busy ? "Waiting for wallet…" : "Connect Solana wallet"}
              </Text>
              <Text style={styles.connectArrow}>↗</Text>
            </LinearGradient>
          </Pressable>

          <Text style={styles.helper}>
            {Platform.OS === "android"
              ? "Your wallet app opens to approve the connection."
              : Platform.OS === "web"
              ? "Approve the connection request in your Phantom or Solflare browser extension."
              : "Native wallet connection for iOS is not enabled yet."}
          </Text>

          {errorMessage ? (
            <Animated.View
              entering={FadeInDown.duration(260)}
              style={styles.errorCard}
            >
              <View style={styles.errorHeading}>
                <Text style={styles.errorTitle}>
                  {Platform.OS === "android"
                    ? "Connection unsuccessful"
                    : Platform.OS === "web"
                    ? "Browser wallet connection unavailable"
                    : "iOS connection unavailable"}
                </Text>
                <Text style={styles.errorSymbol}>!</Text>
              </View>
              <Text style={styles.errorMessage}>{errorMessage}</Text>
              {Platform.OS !== "ios" ? (
                <Pressable
                  onPress={() => void connectWallet()}
                  style={({ pressed }) => [
                    styles.retryButton,
                    pressed && styles.pressed
                  ]}
                >
                  <Text style={styles.retryText}>Try connecting again</Text>
                </Pressable>
              ) : null}
            </Animated.View>
          ) : null}

          <Text style={styles.footnote}>
            Creating a Quoranta workspace does not create a new wallet.
            Connect a wallet you control.
          </Text>
        </Animated.View>
      </View>

      <Modal
        visible={busy}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <View style={styles.busyBackdrop}>
          <LinearGradient
            colors={["#20183A", "#111321"]}
            style={styles.busyCard}
          >
            <View style={styles.busyIcon}>
              <ActivityIndicator size="large" color={Q_COLORS.green} />
            </View>
            <Text style={styles.busyEyebrow}>SECURE WALLET HANDSHAKE</Text>
            <Text style={styles.busyTitle}>Waiting for your wallet</Text>
            <Text style={styles.busyMessage}>
              Approve the connection request in your wallet app. Quoranta
              never asks for your recovery phrase or private key.
            </Text>
          </LinearGradient>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Q_COLORS.background },
  top: {
    paddingHorizontal: 21,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  back: {
    width: 40, height: 40, borderRadius: 13,
    alignItems: "center", justifyContent: "center",
    borderWidth: 1, borderColor: Q_COLORS.border
  },
  backText: { fontSize: 29, color: Q_COLORS.white, marginTop: -4 },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }]
  },
  connectOuter: {
    borderRadius: 14,
    overflow: "hidden"
  },
  errorCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,102,133,0.38)",
    backgroundColor: "rgba(75,29,46,0.38)",
    gap: 9
  },
  errorHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  errorTitle: {
    color: "#FF9AAD",
    fontSize: 11,
    fontWeight: "900"
  },
  errorSymbol: {
    width: 21,
    height: 21,
    borderRadius: 11,
    overflow: "hidden",
    textAlign: "center",
    textAlignVertical: "center",
    color: "#FF9AAD",
    backgroundColor: "rgba(255,102,133,0.14)",
    fontWeight: "900"
  },
  errorMessage: {
    color: Q_COLORS.muted,
    fontSize: 10,
    lineHeight: 16
  },
  retryButton: {
    alignSelf: "flex-start",
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#67405C",
    marginTop: 2
  },
  retryText: {
    color: Q_COLORS.white,
    fontSize: 10,
    fontWeight: "800"
  },
  busyBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 25,
    backgroundColor: "rgba(5,6,18,0.86)"
  },
  busyCard: {
    width: "100%",
    maxWidth: 360,
    padding: 26,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "#443364",
    alignItems: "center"
  },
  busyIcon: {
    width: 66,
    height: 66,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#30204C",
    marginBottom: 20
  },
  busyEyebrow: {
    color: Q_COLORS.green,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.7
  },
  busyTitle: {
    color: Q_COLORS.white,
    fontSize: 19,
    fontWeight: "900",
    marginTop: 10,
    textAlign: "center"
  },
  busyMessage: {
    color: Q_COLORS.muted,
    fontSize: 11,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 9
  },
  topLabel: { color: Q_COLORS.muted, fontSize: 9, fontWeight: "900", letterSpacing: 2 },
  content: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 25,
    gap: 23
  },
  copy: { alignItems: "center", gap: 13 },
  eyebrow: { color: Q_COLORS.green, fontSize: 9, fontWeight: "900", letterSpacing: 2 },
  title: {
    color: Q_COLORS.white,
    fontSize: 37,
    lineHeight: 42,
    fontWeight: "900",
    textAlign: "center",
    letterSpacing: -1.3
  },
  violet: { color: Q_COLORS.violetBright },
  description: {
    color: Q_COLORS.muted,
    fontSize: 12,
    lineHeight: 20,
    textAlign: "center",
    maxWidth: 320
  },
  actions: { width: "100%", gap: 14 },
  securityCard: {
    padding: 14, borderRadius: 15, borderWidth: 1,
    borderColor: "#443364", flexDirection: "row",
    alignItems: "center", gap: 12
  },
  securityIcon: {
    width: 37, height: 37, borderRadius: 12,
    backgroundColor: "#30204C", justifyContent: "center",
    alignItems: "center"
  },
  securityGlyph: { color: Q_COLORS.green, fontSize: 23 },
  securityTitle: { color: Q_COLORS.white, fontSize: 11, fontWeight: "900" },
  securitySub: { color: Q_COLORS.muted, fontSize: 9, lineHeight: 15 },
  connect: {
    minHeight: 55, borderRadius: 14, paddingHorizontal: 18,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between"
  },
  connectText: { color: "#FFFFFF", fontWeight: "900", fontSize: 12 },
  connectArrow: { color: "#FFFFFF", fontSize: 22 },
  helper: { color: Q_COLORS.muted, fontSize: 9, textAlign: "center", lineHeight: 15 },
  footnote: { color: Q_COLORS.dim, fontSize: 9, lineHeight: 15, textAlign: "center" }
});
