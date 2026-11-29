import React, { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

type Props = { compact?: boolean };

const palette = {
  bg: "#080B13",
  panel: "#0D1420",
  panel2: "#111B2A",
  edge: "rgba(141,164,198,0.19)",
  white: "#F3F7FC",
  muted: "#8FA0B5",
  faint: "#5C6B80",
  cyan: "#56D5E8",
  violet: "#9B72F2",
  green: "#54D6A0",
  blue: "#2775E8",
};

function SolanaMark({ size = 30 }: { size?: number }) {
  const barWidth = size;
  const barHeight = Math.max(3, size * 0.19);
  return (
    <View style={{ width: barWidth, height: barHeight * 3.15, justifyContent: "space-between" }}>
      {[0, 1, 2].map((item) => (
        <LinearGradient
          key={item}
          colors={item === 1 ? ["#8B5CF6", "#22D3EE"] : ["#22D3EE", "#8B5CF6"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ width: barWidth, height: barHeight, borderRadius: barHeight, transform: [{ skewX: "-18deg" }] }}
        />
      ))}
    </View>
  );
}

function SolCoin({ size = 58 }: { size?: number }) {
  return (
    <View style={[styles.coinOuter, { width: size, height: size, borderRadius: size / 2, padding: Math.max(3, size * 0.07) }]}>
      <LinearGradient
        colors={["#28354A", "#101725", "#202039"]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={[styles.coinFace, { borderRadius: size / 2 }]}
      >
        <SolanaMark size={size * 0.47} />
      </LinearGradient>
    </View>
  );
}

function UsdcCoin({ size = 48 }: { size?: number }) {
  return (
    <View style={[styles.usdcOuter, { width: size, height: size, borderRadius: size / 2, padding: 4 }]}>
      <View style={[styles.usdcFace, { borderRadius: size / 2 }]}>
        <Text style={{ color: "#FFFFFF", fontSize: size * 0.42, fontWeight: "900", lineHeight: size * 0.49 }}>$</Text>
        <Text style={{ color: "#FFFFFF", fontSize: size * 0.13, fontWeight: "900", letterSpacing: 0.6 }}>USDC</Text>
      </View>
    </View>
  );
}

function AgentTile({
  name,
  tool,
  action,
  icon,
  accent,
}: {
  name: string;
  tool: string;
  action: string;
  icon: string;
  accent: string;
}) {
  return (
    <View style={styles.agentTile}>
      <View style={[styles.agentIcon, { borderColor: `${accent}55`, backgroundColor: `${accent}13` }]}>
        <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={17} color={accent} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.agentName}>{name}</Text>
        <Text style={styles.agentTool}>{tool}</Text>
        <View style={styles.agentActionRow}>
          <View style={[styles.agentStatusDot, { backgroundColor: accent }]} />
          <Text style={styles.agentAction}>{action}</Text>
        </View>
      </View>
      <Ionicons name="ellipsis-horizontal" size={15} color={palette.faint} />
    </View>
  );
}

export default function QuorantaTreasuryScene({ compact = false }: Props) {
  const reduceMotion = useReducedMotion();
  const flow = useSharedValue(0);
  const float = useSharedValue(0);
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      flow.value = 0.5;
      float.value = 0.5;
      pulse.value = 0.5;
      return;
    }

    flow.value = withRepeat(withTiming(1, { duration: 2600 }), -1, false);
    float.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1900 }),
        withTiming(0, { duration: 1900 }),
      ),
      -1,
      false,
    );
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1500 }),
        withTiming(0.25, { duration: 1500 }),
      ),
      -1,
      false,
    );

    return () => {
      cancelAnimation(flow);
      cancelAnimation(float);
      cancelAnimation(pulse);
    };
  }, [reduceMotion, flow, float, pulse]);

  const packetStyle = useAnimatedStyle(() => ({
    opacity: interpolate(flow.value, [0, 0.08, 0.85, 1], [0, 1, 1, 0]),
    transform: [{ translateX: interpolate(flow.value, [0, 1], [-112, 112]) }],
  }));
  const coinFloatStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(float.value, [0, 1], [5, -8]) },
      { rotate: `${interpolate(float.value, [0, 1], [-7, 7])}deg` },
    ],
  }));
  const vaultPulseStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pulse.value, [0, 1], [0.25, 0.72]),
    transform: [{ scale: interpolate(pulse.value, [0, 1], [0.94, 1.08]) }],
  }));

  return (
    <View style={styles.sceneFrame}>
      <LinearGradient
        colors={["#111A2B", "#0B1220", "#090E18"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View pointerEvents="none" style={styles.ambientGlow} />

      <View style={styles.sceneHeader}>
        <View>
          <Text style={styles.sceneEyebrow}>QUORANTA / AUTONOMOUS TREASURY</Text>
          <Text style={styles.sceneTitle}>A purchase, governed end to end.</Text>
        </View>
        <View style={styles.modelBadge}>
          <View style={styles.modelDot} />
          <Text style={styles.modelBadgeText}>SYSTEM MODEL</Text>
        </View>
      </View>

      <View style={[styles.orbitStage, compact && styles.orbitStageCompact]}>
        <View style={styles.flowTrack} />
        <Animated.View style={[styles.flowPacket, packetStyle]} />
        <Animated.View style={[styles.floatCoin, styles.solCoinPosition, coinFloatStyle]}>
          <SolCoin size={compact ? 48 : 58} />
          <Text style={styles.coinCaption}>SOL</Text>
        </Animated.View>
        <Animated.View style={[styles.floatCoin, styles.usdcCoinPosition, coinFloatStyle]}>
          <UsdcCoin size={compact ? 43 : 49} />
          <Text style={styles.coinCaption}>USDC</Text>
        </Animated.View>

        <View style={styles.vaultHaloOuter} />
        <Animated.View style={[styles.vaultHaloInner, vaultPulseStyle]} />
        <LinearGradient
          colors={["#25344B", "#121C2B", "#0E1421"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.vaultCore}
        >
          <View style={styles.vaultTopLine}>
            <View style={styles.vaultStatusDot} />
            <Text style={styles.vaultStatus}>OWNER-CONTROLLED</Text>
          </View>
          <View style={styles.vaultCoinWrap}>
            <SolCoin size={compact ? 51 : 62} />
          </View>
          <Text style={styles.vaultTitle}>SHARED TREASURY</Text>
          <Text style={styles.vaultSubtitle}>One source of funds. Bounded agent authority.</Text>
          <View style={styles.vaultFooter}>
            <View style={styles.vaultFooterItem}><Ionicons name="shield-checkmark" size={12} color={palette.green} /><Text style={styles.vaultFooterText}>POLICY ENFORCED</Text></View>
            <View style={styles.vaultFooterItem}><Ionicons name="cash-outline" size={12} color={palette.cyan} /><Text style={styles.vaultFooterText}>SOLANA DEVNET</Text></View>
          </View>
        </LinearGradient>
      </View>

      <View style={styles.agentSectionHeader}>
        <Text style={styles.sectionLabel}>FOUR SPECIALISTS. ONE CONTROL PLANE.</Text>
        <Text style={styles.sectionHint}>Illustrative workflow</Text>
      </View>
      <View style={[styles.agentGrid, compact && styles.agentGridCompact]}>
        <AgentTile name="SCOUT" tool="FIRECRAWL" action="Discovering suppliers" icon="search" accent={palette.cyan} />
        <AgentTile name="ANALYST" tool="GEMINI" action="Comparing evidence" icon="analytics" accent={palette.violet} />
        <AgentTile name="GUARDIAN" tool="POLICY ENGINE" action="Checking authority" icon="shield-checkmark" accent={palette.green} />
        <AgentTile name="SETTLEMENT" tool="PAYMENT CHANNELS" action="Preparing execution" icon="git-network" accent="#8FA9FF" />
      </View>

      <View style={styles.flowFooter}>
        <View style={styles.flowStep}>
          <Ionicons name="document-text-outline" size={14} color={palette.cyan} />
          <Text style={styles.flowStepText}>SOURCE EVIDENCE</Text>
        </View>
        <Ionicons name="arrow-forward" size={12} color={palette.faint} />
        <View style={styles.flowStep}>
          <Ionicons name="shield-checkmark-outline" size={14} color={palette.green} />
          <Text style={styles.flowStepText}>POLICY CHECK</Text>
        </View>
        <Ionicons name="arrow-forward" size={12} color={palette.faint} />
        <View style={styles.flowStep}>
          <Ionicons name="receipt-outline" size={14} color={palette.violet} />
          <Text style={styles.flowStepText}>PURCHASE PASSPORT</Text>
        </View>
      </View>
      <Text style={styles.disclaimer}>Illustrative product flow · financial actions require verified authority and confirmed Devnet transactions.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sceneFrame: {
    width: "100%",
    overflow: "hidden",
    borderRadius: 25,
    borderWidth: 1,
    borderColor: "rgba(127,157,207,0.26)",
    padding: 17,
    backgroundColor: palette.bg,
    gap: 13,
  },
  ambientGlow: {
    position: "absolute",
    width: 250,
    height: 250,
    borderRadius: 125,
    backgroundColor: "rgba(105,74,190,0.12)",
    top: 80,
    left: "25%",
  },
  sceneHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  sceneEyebrow: { color: "#8EA1BE", fontSize: 8, fontWeight: "900", letterSpacing: 1.8 },
  sceneTitle: { color: palette.white, fontSize: 15, fontWeight: "800", marginTop: 5 },
  modelBadge: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderColor: palette.edge, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 5 },
  modelDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.cyan },
  modelBadgeText: { color: "#9EB0C7", fontSize: 7, fontWeight: "900", letterSpacing: 0.8 },
  orbitStage: { height: 232, justifyContent: "center", alignItems: "center", position: "relative" },
  orbitStageCompact: { height: 218 },
  flowTrack: { position: "absolute", top: "49%", left: "7%", right: "7%", height: 1, backgroundColor: "rgba(86,213,232,0.22)" },
  flowPacket: { position: "absolute", zIndex: 2, top: "49%", left: "50%", width: 7, height: 7, borderRadius: 4, marginTop: -3, marginLeft: -3, backgroundColor: palette.cyan, shadowColor: palette.cyan, shadowOpacity: 0.9, shadowRadius: 9, elevation: 5 },
  floatCoin: { position: "absolute", alignItems: "center", zIndex: 4, gap: 3 },
  solCoinPosition: { left: "10%", top: 25 },
  usdcCoinPosition: { right: "10%", bottom: 20 },
  coinOuter: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(155,174,209,0.8)", backgroundColor: "#101827", shadowColor: "#7C65D9", shadowOpacity: 0.45, shadowRadius: 12, elevation: 8 },
  coinFace: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.18)" },
  usdcOuter: { alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#82B4FF", backgroundColor: "#103C83", shadowColor: "#2775E8", shadowOpacity: 0.45, shadowRadius: 10, elevation: 7 },
  usdcFace: { flex: 1, width: "100%", alignItems: "center", justifyContent: "center", backgroundColor: "#2775E8", borderWidth: 1, borderColor: "rgba(255,255,255,0.3)" },
  coinCaption: { color: "#AFC2DF", fontSize: 8, fontWeight: "900", letterSpacing: 1.2 },
  vaultHaloOuter: { position: "absolute", width: 206, height: 206, borderRadius: 103, borderWidth: 1, borderColor: "rgba(86,213,232,0.15)" },
  vaultHaloInner: { position: "absolute", width: 174, height: 174, borderRadius: 87, borderWidth: 1, borderColor: "rgba(155,114,242,0.44)" },
  vaultCore: { width: 220, maxWidth: "72%", minHeight: 178, borderRadius: 20, borderWidth: 1, borderColor: "rgba(160,184,220,0.32)", alignItems: "center", justifyContent: "center", paddingHorizontal: 12, paddingVertical: 11, shadowColor: "#6C56D6", shadowOpacity: 0.28, shadowRadius: 20, elevation: 8 },
  vaultTopLine: { width: "100%", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6 },
  vaultStatusDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: palette.green },
  vaultStatus: { color: "#A2B5CD", fontSize: 7, fontWeight: "900", letterSpacing: 1.1 },
  vaultCoinWrap: { marginTop: 7, marginBottom: 5 },
  vaultTitle: { color: palette.white, fontSize: 10, fontWeight: "900", letterSpacing: 1.2 },
  vaultSubtitle: { color: "#A0B0C4", fontSize: 8, marginTop: 4, textAlign: "center" },
  vaultFooter: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 9 },
  vaultFooterItem: { flexDirection: "row", alignItems: "center", gap: 4 },
  vaultFooterText: { color: "#A9B8CD", fontSize: 6, fontWeight: "900", letterSpacing: 0.65 },
  agentSectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 1 },
  sectionLabel: { color: "#9BAEC8", fontSize: 8, fontWeight: "900", letterSpacing: 1.05 },
  sectionHint: { color: palette.faint, fontSize: 8 },
  agentGrid: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  agentGridCompact: { gap: 6 },
  agentTile: { width: "48.5%", flexGrow: 1, minWidth: 0, minHeight: 67, flexDirection: "row", alignItems: "center", gap: 8, padding: 9, borderRadius: 13, borderWidth: 1, borderColor: palette.edge, backgroundColor: "rgba(17,27,42,0.92)" },
  agentIcon: { width: 31, height: 31, borderWidth: 1, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  agentName: { color: palette.white, fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  agentTool: { color: "#8295AF", fontSize: 7, fontWeight: "800", letterSpacing: 0.7, marginTop: 2 },
  agentActionRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5 },
  agentStatusDot: { width: 5, height: 5, borderRadius: 3 },
  agentAction: { color: "#B5C2D3", fontSize: 7, flexShrink: 1 },
  flowFooter: { borderTopWidth: 1, borderTopColor: palette.edge, paddingTop: 11, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 },
  flowStep: { flexDirection: "row", alignItems: "center", gap: 4 },
  flowStepText: { color: "#AEBBD0", fontSize: 6.5, fontWeight: "900", letterSpacing: 0.35 },
  disclaimer: { color: "#65768D", fontSize: 7, lineHeight: 11, textAlign: "center" },
});
