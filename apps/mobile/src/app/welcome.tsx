import React, { useRef, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import Animated, { FadeIn, FadeInDown, FadeInUp } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { QuorantaMark } from "../components/QuorantaVisuals";
import QuorantaTreasuryScene from "../components/QuorantaTreasuryScene";

const C = {
  bg: "#070B11",
  panel: "#0D141D",
  panel2: "#111C29",
  border: "#1C2A38",
  white: "#F3F7FC",
  muted: "#96A5B7",
  dim: "#647589",
  cyan: "#56D5E8",
  green: "#54D6A0",
  amber: "#E7B967",
  violet: "#9B72F2"
};

const productSections = [
  {
    number: "01",
    title: "Intelligence",
    subtitle: "Research before capital moves.",
    description:
      "Agents discover service providers, inspect source-backed evidence, compare offers and prepare procurement proposals.",
    icon: "search-outline" as const
  },
  {
    number: "02",
    title: "Authority",
    subtitle: "Permissions outside the model.",
    description:
      "A shared treasury is governed by explicit agent identities, spending limits, approved vendors and on-chain policy.",
    icon: "shield-checkmark-outline" as const
  },
  {
    number: "03",
    title: "Execution",
    subtitle: "Collateral-backed service access.",
    description:
      "Payment Channels reserve bounded collateral and support metered usage, vendor settlement and unused-fund recovery.",
    icon: "git-network-outline" as const
  },
  {
    number: "04",
    title: "Evidence",
    subtitle: "Every purchase has a trace.",
    description:
      "Procurement sources, policy decisions, channel activity, vouchers and settlement records belong to one inspectable history.",
    icon: "finger-print-outline" as const
  }
];

const workflow = [
  ["01", "Define the task", "An owner or autonomous agent describes the service required."],
  ["02", "Research providers", "The agent discovers providers and evaluates retrieved evidence."],
  ["03", "Check authority", "Quoranta validates the agent, vendor, requested amount and treasury constraints."],
  ["04", "Back the purchase", "An authorised request opens a collateral-backed payment channel."],
  ["05", "Reconcile usage", "The vendor verifies usage vouchers and settlement returns unused collateral."]
];

export default function WelcomeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const compact = width < 850;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [offsets, setOffsets] = useState<Record<string, number>>({});

  const jump = (id: string) => {
    scrollRef.current?.scrollTo({
      y: offsets[id] ?? 0,
      animated: true
    });
  };

  const sectionLayout = (id: string) => (event: any) => {
    setOffsets(current => ({ ...current, [id]: event.nativeEvent.layout.y }));
  };

  const goAccess = () => router.push("/access" as any);
  const goWallet = () => router.push("/auth" as any);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.page}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.shell}>
          <View style={styles.header}>
            <Pressable
              onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
              style={styles.brand}
              accessibilityRole="button"
              accessibilityLabel="Quoranta home"
            >
              <QuorantaMark size={39} animated />
              <View>
                <Text style={styles.brandName}>QUORANTA</Text>
                <Text style={styles.brandCaption}>AUTONOMOUS FINANCIAL INFRASTRUCTURE</Text>
              </View>
            </Pressable>

            {!compact ? (
              <View style={styles.nav}>
                <Pressable onPress={() => jump("platform")}><Text style={styles.navText}>Platform</Text></Pressable>
                <Pressable onPress={() => jump("workflow")}><Text style={styles.navText}>How it works</Text></Pressable>
                <Pressable onPress={() => jump("security")}><Text style={styles.navText}>Security</Text></Pressable>
                <Pressable onPress={() => jump("developers")}><Text style={styles.navText}>Developers</Text></Pressable>
              </View>
            ) : null}

            <Pressable onPress={goAccess} style={styles.signIn}>
              <Text style={styles.signInText}>Sign in</Text>
              <Ionicons name="arrow-forward" size={14} color={C.cyan} />
            </Pressable>
          </View>

          <View style={styles.environment}>
            <View style={styles.environmentDot} />
            <Text style={styles.environmentText}>
              {String(process.env.EXPO_PUBLIC_NETWORK_LABEL ?? "SOLANA DEVNET").toUpperCase()}
            </Text>
            <Text style={styles.environmentDivider}>/</Text>
            <Text style={styles.environmentMuted}>FINANCIAL CONTROL PLANE FOR AUTONOMOUS AGENTS</Text>
          </View>

          <View style={[styles.hero, compact && styles.heroCompact]}>
            <View style={styles.heroCopy}>
              <Animated.View entering={FadeInDown.duration(550)}>
                <Text style={styles.kicker}>AUTONOMOUS PROCUREMENT / OWNER-CONTROLLED MONEY</Text>
                <Text style={[styles.heroTitle, compact && styles.heroTitleCompact]}>
                  Give agents{"\n"}
                  <Text style={{ color: C.cyan }}>buying power.</Text>
                  {"\n"}Keep the treasury{"\n"}
                  <Text style={{ color: C.green }}>yours.</Text>
                </Text>
                <Text style={styles.heroDescription}>
                  Tell Quoranta what your organisation needs. Its AI agents research suppliers,
                  compare source-backed evidence and prepare purchases. Your spending rules decide
                  what can execute automatically and when you must approve.
                </Text>
              </Animated.View>

              <Animated.View entering={FadeInUp.delay(140).duration(650)} style={styles.heroActions}>
                <Pressable onPress={goAccess} style={styles.launchOuter}>
                  <LinearGradient
                    colors={["#8D75F0", "#6551C6", "#3C367F"]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.launchButton}
                  >
                    <Text style={styles.launchText}>Launch Quoranta</Text>
                    <Ionicons name="arrow-up-right-box" size={18} color="#FFFFFF" />
                  </LinearGradient>
                </Pressable>
                <Pressable onPress={() => jump("workflow")} style={styles.outlineButton}>
                  <Text style={styles.outlineText}>Explore how it works</Text>
                  <Ionicons name="arrow-down" size={15} color={C.white} />
                </Pressable>
              </Animated.View>

              <View style={styles.heroMeta}>
                <View style={styles.metaItem}>
                  <Ionicons name="lock-closed-outline" size={13} color={C.green} />
                  <Text style={styles.metaText}>Owner-controlled authority</Text>
                </View>
                <View style={styles.metaItem}>
                  <Ionicons name="git-branch-outline" size={13} color={C.cyan} />
                  <Text style={styles.metaText}>Solana-native architecture</Text>
                </View>
              </View>
            </View>

            <Animated.View entering={FadeIn.delay(250).duration(850)} style={styles.systemVisual}>
              <QuorantaTreasuryScene compact={compact} />
            </Animated.View>
          </View>

          <View style={styles.statement}>
            <Text style={styles.statementText}>
              Autonomous execution should not mean unrestricted access to company funds.
            </Text>
          </View>

          <View onLayout={sectionLayout("platform")} style={styles.section}>
            <SectionHeading
              eyebrow="THE QUORANTA MODEL"
              title="Four layers. One accountable purchase."
              description="Quoranta connects agent intelligence to financial authority, payment execution and verifiable evidence."
            />
            <View style={[styles.featureGrid, compact && styles.featureGridCompact]}>
              {productSections.map(item => (
                <View key={item.number} style={styles.featureCard}>
                  <View style={styles.featureTop}>
                    <Text style={styles.featureNumber}>{item.number}</Text>
                    <Ionicons name={item.icon} size={21} color={C.cyan} />
                  </View>
                  <Text style={styles.featureTitle}>{item.title}</Text>
                  <Text style={styles.featureSubtitle}>{item.subtitle}</Text>
                  <Text style={styles.featureDescription}>{item.description}</Text>
                </View>
              ))}
            </View>
          </View>

          <View onLayout={sectionLayout("workflow")} style={styles.workflowSection}>
            <SectionHeading
              eyebrow="FROM INTENT TO SETTLEMENT"
              title="A purchase is more than a transaction."
              description="The important story is not only what an agent spent. It is what the agent needed, what evidence supported the choice, what authority permitted it and what the vendor ultimately received."
            />
            <View style={styles.workflow}>
              {workflow.map((item, index) => (
                <View key={item[0]} style={styles.workflowItem}>
                  <View style={styles.workflowNumber}>
                    <Text style={styles.workflowNumberText}>{item[0]}</Text>
                  </View>
                  <View style={styles.workflowCopy}>
                    <Text style={styles.workflowTitle}>{item[1]}</Text>
                    <Text style={styles.workflowDescription}>{item[2]}</Text>
                  </View>
                  {index < workflow.length - 1 ? <View style={styles.workflowConnector} /> : null}
                </View>
              ))}
            </View>
            <View style={styles.passport}>
              <View style={styles.passportIcon}>
                <Ionicons name="finger-print-outline" size={24} color={C.cyan} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.passportEyebrow}>THE PURCHASE PASSPORT</Text>
                <Text style={styles.passportTitle}>One record. The complete purchase story.</Text>
                <Text style={styles.passportDescription}>
                  The intended record links task, research, policy, channel,
                  usage, vendor payout and returned collateral.
                </Text>
              </View>
            </View>
          </View>

          <View onLayout={sectionLayout("security")} style={styles.securitySection}>
            <SectionHeading
              eyebrow="AUTHORITY MUST BE EXPLICIT"
              title="The model proposes. Policy disposes."
              description="AI reasoning is not financial permission. Quoranta separates the reasoning layer from the authority that controls capital."
            />
            <View style={[styles.securityGrid, compact && styles.securityGridCompact]}>
              <SecurityItem title="Owner authority" text="The owner wallet administers treasury policy and privileged instructions." />
              <SecurityItem title="Agent identity" text="Agents operate with distinct identities and bounded permissions." />
              <SecurityItem title="Vendor verification" text="A vendor should verify its payment channel independently before delivering service." />
              <SecurityItem title="Chain evidence" text="Balances, policy and financial state must be distinguished from backend projections and AI outputs." />
            </View>
          </View>

          <View onLayout={sectionLayout("developers")} style={styles.developerSection}>
            <View style={[styles.developerPanel, compact && styles.developerPanelCompact]}>
              <View style={{ flex: 1, gap: 12 }}>
                <Text style={styles.kicker}>BUILT FOR AGENT DEVELOPERS</Text>
                <Text style={styles.developerTitle}>Integrate financial authority without rebuilding the payment rail.</Text>
                <Text style={styles.developerText}>
                  The Quoranta SDK and agent interfaces are designed to expose
                  bounded operations for authority inspection, vendor discovery,
                  payment requests and channel status.
                </Text>
                <Pressable
                  onPress={() => void Linking.openURL("https://github.com/Vicgrace01/quoranta-core")}
                  style={styles.docsButton}
                >
                  <Text style={styles.docsButtonText}>Explore the engineering repository</Text>
                  <Ionicons name="open-outline" size={15} color={C.cyan} />
                </Pressable>
              </View>
              <View style={styles.codePanel}>
                <Text style={styles.codeEyebrow}>AGENT TOOL SURFACE</Text>
                {["inspect_authority", "list_approved_vendors", "search_providers", "evaluate_provider", "prepare_payment", "execute_payment"].map(tool => (
                  <View key={tool} style={styles.codeRow}>
                    <Ionicons name="terminal-outline" size={13} color={C.cyan} />
                    <Text style={styles.codeText}>{tool}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>

          <View style={styles.finalCta}>
            <Text style={styles.kicker}>AUTONOMOUS WORKFORCES NEED FINANCIAL GOVERNANCE</Text>
            <Text style={styles.finalTitle}>Give agents buying power.{"\n"}Keep treasury authority.</Text>
            <Text style={styles.finalDescription}>
              Enter Quoranta with an email account or a Solana wallet.
              Connect an owner wallet only when an operation requires its authority.
            </Text>
            <View style={[styles.finalActions, compact && { flexDirection: "column" }]}>
              <Pressable onPress={goAccess} style={styles.launchOuter}>
                <LinearGradient colors={["#8D75F0", "#6551C6"]} style={styles.launchButton}>
                  <Text style={styles.launchText}>Launch Quoranta</Text>
                  <Ionicons name="arrow-up-right-box" size={18} color="#FFFFFF" />
                </LinearGradient>
              </Pressable>
              <Pressable onPress={goWallet} style={styles.outlineButton}>
                <Ionicons name="wallet-outline" size={16} color={C.white} />
                <Text style={styles.outlineText}>Connect a Solana wallet</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.footer}>
            <View style={styles.brand}>
              <QuorantaMark size={30} />
              <Text style={styles.brandName}>QUORANTA</Text>
            </View>
            <Text style={styles.footerText}>AUTONOMOUS FINANCIAL INFRASTRUCTURE</Text>
            <Text style={styles.footerText}>Solana ? Agent governance ? Collateral-backed payments</Text>
            <Text style={styles.footerFine}>
              Product architecture and capabilities are presented separately from features whose live integrations are still being completed.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.tag}>
      <Text style={styles.tagText}>{children}</Text>
    </View>
  );
}

function SectionHeading({
  eyebrow,
  title,
  description
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.kicker}>{eyebrow}</Text>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionDescription}>{description}</Text>
    </View>
  );
}

function SecurityItem({ title, text }: { title: string; text: string }) {
  return (
    <View style={styles.securityItem}>
      <View style={styles.securityIcon}>
        <Ionicons name="shield-checkmark-outline" size={18} color={C.green} />
      </View>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={styles.securityTitle}>{title}</Text>
        <Text style={styles.securityText}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  page: { paddingHorizontal: 20, paddingBottom: 45 },
  shell: { width: "100%", maxWidth: 1240, alignSelf: "center" },
  header: { minHeight: 78, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14, borderBottomWidth: 1, borderBottomColor: C.border },
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandName: { color: C.white, fontSize: 13, fontWeight: "900", letterSpacing: 2.7 },
  brandCaption: { color: C.dim, fontSize: 7, letterSpacing: 1.1, marginTop: 4 },
  nav: { flexDirection: "row", alignItems: "center", gap: 27 },
  navText: { color: C.muted, fontSize: 11, fontWeight: "700" },
  signIn: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: C.border, borderRadius: 9, paddingHorizontal: 15, paddingVertical: 10 },
  signInText: { color: C.white, fontSize: 11, fontWeight: "800" },
  environment: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 15 },
  environmentDot: { width: 6, height: 6, borderRadius: 4, backgroundColor: C.green },
  environmentText: { color: C.cyan, fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  environmentDivider: { color: C.dim },
  environmentMuted: { color: C.dim, fontSize: 8, letterSpacing: 1 },
  hero: { flexDirection: "row", alignItems: "center", gap: 35, paddingTop: 52, paddingBottom: 55 },
  heroCompact: { flexDirection: "column", alignItems: "stretch", paddingTop: 34, gap: 28 },
  heroCopy: { flex: 1, gap: 22 },
  kicker: { color: C.cyan, fontSize: 9, fontWeight: "900", letterSpacing: 1.7 },
  heroTitle: { color: C.white, fontSize: 53, lineHeight: 60, fontWeight: "900", letterSpacing: -2.5, marginTop: 17 },
  heroTitleCompact: { fontSize: 39, lineHeight: 45, letterSpacing: -1.8 },
  heroDescription: { color: C.muted, fontSize: 14, lineHeight: 23, maxWidth: 550, marginTop: 17 },
  heroActions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 11 },
  launchOuter: { borderRadius: 10, overflow: "hidden" },
  launchButton: { minHeight: 48, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14 },
  launchText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  outlineButton: { minHeight: 48, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  outlineText: { color: C.white, fontSize: 10, fontWeight: "800" },
  heroMeta: { flexDirection: "row", flexWrap: "wrap", gap: 17 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 7 },
  metaText: { color: C.dim, fontSize: 9 },
  systemVisual: { flex: 1, minWidth: 280, maxWidth: 570, borderWidth: 1, borderColor: "#263948", borderRadius: 17, padding: 20, backgroundColor: "#0B131D" },
  visualTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22, gap: 8 },
  visualEyebrow: { color: C.dim, fontSize: 8, letterSpacing: 1.5, fontWeight: "900" },
  visualTitle: { color: C.white, fontSize: 15, fontWeight: "800", marginTop: 6 },
  visualStatus: { flexDirection: "row", alignItems: "center", gap: 6 },
  visualStatusDot: { width: 6, height: 6, borderRadius: 4, backgroundColor: C.amber },
  visualStatusText: { color: C.amber, fontSize: 7, fontWeight: "900", letterSpacing: 0.8 },
  treasuryNode: { minHeight: 69, borderWidth: 1, borderColor: "#2A6170", backgroundColor: "#102631", borderRadius: 11, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  nodeIcon: { width: 39, height: 39, borderRadius: 11, backgroundColor: "#173A46", alignItems: "center", justifyContent: "center" },
  nodeTitle: { color: C.white, fontSize: 9, fontWeight: "900", letterSpacing: 0.7 },
  nodeSubtitle: { color: C.muted, fontSize: 9, marginTop: 5 },
  tag: { borderWidth: 1, borderColor: "#387181", backgroundColor: "#102631", borderRadius: 5, paddingHorizontal: 7, paddingVertical: 5 },
  tagText: { color: C.cyan, fontSize: 7, fontWeight: "900", letterSpacing: 0.5 },
  connectionLines: { height: 27, alignItems: "center", justifyContent: "center" },
  connectionStem: { height: 25, width: 1, backgroundColor: "#396274" },
  connectionBranch: { position: "absolute", top: 13, width: "65%", height: 1, backgroundColor: "#396274" },
  agentNodes: { flexDirection: "row", gap: 8 },
  agentNode: { flex: 1, minWidth: 70, alignItems: "center", justifyContent: "center", gap: 7, paddingVertical: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.panel2, borderRadius: 9 },
  agentDot: { width: 8, height: 8, borderRadius: 5, backgroundColor: C.cyan },
  agentNodeTitle: { color: C.white, fontSize: 9, fontWeight: "800" },
  agentNodeSubtitle: { color: C.dim, fontSize: 6, fontWeight: "900", letterSpacing: 0.5 },
  vendorNode: { minHeight: 62, borderWidth: 1, borderColor: "#315A45", backgroundColor: "#10251D", borderRadius: 10, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  visualLegend: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 20 },
  legendText: { color: C.dim, fontSize: 7, fontWeight: "900", letterSpacing: 0.8 },
  legendDot: { color: C.cyan },
  visualFootnote: { color: C.dim, fontSize: 8, textAlign: "center", marginTop: 10 },
  statement: { borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border, paddingVertical: 25, alignItems: "center" },
  statementText: { color: C.white, fontSize: 16, fontWeight: "700", textAlign: "center", maxWidth: 760, lineHeight: 25 },
  section: { paddingTop: 76, paddingBottom: 74 },
  sectionHeading: { maxWidth: 750, gap: 12, marginBottom: 26 },
  sectionTitle: { color: C.white, fontSize: 33, lineHeight: 39, fontWeight: "900", letterSpacing: -1.1, marginTop: 2 },
  sectionDescription: { color: C.muted, fontSize: 12, lineHeight: 20, maxWidth: 700 },
  featureGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  featureGridCompact: { flexDirection: "column" },
  featureCard: { flexBasis: "48%", flexGrow: 1, minWidth: 230, borderWidth: 1, borderColor: C.border, backgroundColor: C.panel, borderRadius: 13, padding: 20, gap: 10 },
  featureTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 },
  featureNumber: { color: C.dim, fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  featureTitle: { color: C.white, fontSize: 18, fontWeight: "900" },
  featureSubtitle: { color: C.cyan, fontSize: 11, fontWeight: "700" },
  featureDescription: { color: C.muted, fontSize: 11, lineHeight: 19 },
  workflowSection: { paddingVertical: 65, borderTopWidth: 1, borderColor: C.border },
  workflow: { gap: 0, marginTop: 10 },
  workflowItem: { flexDirection: "row", alignItems: "flex-start", gap: 15, minHeight: 85 },
  workflowNumber: { width: 33, height: 33, borderWidth: 1, borderColor: "#326273", borderRadius: 10, backgroundColor: "#102631", alignItems: "center", justifyContent: "center" },
  workflowNumberText: { color: C.cyan, fontSize: 9, fontWeight: "900" },
  workflowCopy: { flex: 1, gap: 6, paddingTop: 2 },
  workflowTitle: { color: C.white, fontSize: 13, fontWeight: "900" },
  workflowDescription: { color: C.muted, fontSize: 11, lineHeight: 18 },
  workflowConnector: { position: "absolute", top: 34, left: 16, height: 48, width: 1, backgroundColor: "#294655" },
  passport: { flexDirection: "row", alignItems: "center", gap: 15, borderWidth: 1, borderColor: "#275465", backgroundColor: "#0D202A", borderRadius: 13, padding: 18, marginTop: 18 },
  passportIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: "#153642", alignItems: "center", justifyContent: "center" },
  passportEyebrow: { color: C.cyan, fontSize: 8, fontWeight: "900", letterSpacing: 1.3 },
  passportTitle: { color: C.white, fontSize: 15, fontWeight: "900", marginTop: 6 },
  passportDescription: { color: C.muted, fontSize: 10, lineHeight: 17, marginTop: 5 },
  securitySection: { paddingVertical: 70, borderTopWidth: 1, borderColor: C.border },
  securityGrid: { flexDirection: "row", flexWrap: "wrap", gap: 11 },
  securityGridCompact: { flexDirection: "column" },
  securityItem: { flexDirection: "row", flexGrow: 1, flexBasis: "48%", minWidth: 230, gap: 11, borderWidth: 1, borderColor: C.border, borderRadius: 11, padding: 15, backgroundColor: C.panel },
  securityIcon: { width: 33, height: 33, borderRadius: 10, backgroundColor: "#102920", alignItems: "center", justifyContent: "center" },
  securityTitle: { color: C.white, fontSize: 11, fontWeight: "900" },
  securityText: { color: C.muted, fontSize: 10, lineHeight: 17 },
  developerSection: { paddingVertical: 66, borderTopWidth: 1, borderColor: C.border },
  developerPanel: { flexDirection: "row", gap: 28, borderWidth: 1, borderColor: "#2C4654", borderRadius: 15, backgroundColor: "#0B151F", padding: 25 },
  developerPanelCompact: { flexDirection: "column" },
  developerTitle: { color: C.white, fontSize: 28, lineHeight: 34, fontWeight: "900", maxWidth: 520 },
  developerText: { color: C.muted, fontSize: 11, lineHeight: 19, maxWidth: 560 },
  docsButton: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 9, borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  docsButtonText: { color: C.white, fontSize: 9, fontWeight: "800" },
  codePanel: { flex: 1, minWidth: 240, borderWidth: 1, borderColor: C.border, backgroundColor: "#070E16", borderRadius: 11, padding: 15, gap: 12 },
  codeEyebrow: { color: C.dim, fontSize: 8, fontWeight: "900", letterSpacing: 1.4, marginBottom: 4 },
  codeRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  codeText: { color: C.white, fontFamily: "monospace", fontSize: 9 },
  finalCta: { alignItems: "center", borderWidth: 1, borderColor: "#2E4958", borderRadius: 17, backgroundColor: "#0B1721", padding: 28, gap: 15, marginBottom: 55 },
  finalTitle: { color: C.white, fontSize: 34, lineHeight: 41, fontWeight: "900", textAlign: "center", letterSpacing: -1 },
  finalDescription: { color: C.muted, fontSize: 11, lineHeight: 18, textAlign: "center", maxWidth: 550 },
  finalActions: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: 10, marginTop: 4 },
  footer: { alignItems: "center", gap: 9, paddingBottom: 25 },
  footerText: { color: C.dim, fontSize: 8, letterSpacing: 1.1, textAlign: "center" },
  footerFine: { color: "#506174", fontSize: 8, textAlign: "center", lineHeight: 14, maxWidth: 600, marginTop: 5 }
});
