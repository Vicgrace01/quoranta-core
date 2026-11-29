import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Animated, Easing, KeyboardAvoidingView,
  Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  CosmicBackdrop,
  QuorantaMark,
  Q_COLORS
} from "../../components/QuorantaVisuals";
import { useQuorantaWallet } from "../../wallet/wallet-context";
import * as SecureStore from "expo-secure-store";
import { AnchorProvider, Program } from "@anchor-lang/core";
import BN from "bn.js";
import { Buffer } from "buffer";
import IDL from "../../idl/quoranta_controller.json";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  getAccount, getAssociatedTokenAddressSync, getMint
} from "@solana/spl-token";
import {
  PublicKey, SystemProgram, Transaction
} from "@solana/web3.js";

const COLORS = {
  bg: Q_COLORS.background,
  surface: Q_COLORS.surface,
  surface2: Q_COLORS.surface2,
  border: Q_COLORS.border,
  green: Q_COLORS.green,
  greenDark: Q_COLORS.greenDark,
  violet: Q_COLORS.violet,
  violetBright: Q_COLORS.violetBright,
  text: Q_COLORS.white,
  muted: Q_COLORS.muted,
  dim: Q_COLORS.dim,
  red: Q_COLORS.red,
  blue: "#78B9FF"
};

const PROGRAM_ID = new PublicKey(
  "FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aargK"
);

type Tab = "Home" | "Agents" | "Vendors" | "Activity";

type Treasury = {
  address: PublicKey;
  mint: PublicKey;
  tokenProgram: PublicKey;
  decimals: number;
  amount: bigint;
  paused: boolean;
};

type Agent = {
  address: string;
  cap: bigint;
  expiry: bigint;
  active: boolean;
};

type Vendor = { address: string; active: boolean };

type Receipt = {
  agent: string;
  channel: string;
  amount: bigint;
  slot: bigint;
};

const fmtAddress = (value: string, first = 7, last = 5) =>
  value.length > first + last + 3
    ? value.slice(0, first) + "…" + value.slice(-last)
    : value;

function deriveTreasury(owner: PublicKey, id: Uint8Array) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("treasury"), owner.toBuffer(), Buffer.from(id)],
    PROGRAM_ID
  )[0];
}

function deriveAgent(treasury: PublicKey, agent: PublicKey) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("agent"), treasury.toBuffer(), agent.toBuffer()],
    PROGRAM_ID
  )[0];
}

function deriveVendor(treasury: PublicKey, vendor: PublicKey) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vendor"), treasury.toBuffer(), vendor.toBuffer()],
    PROGRAM_ID
  )[0];
}

function toUnits(value: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(value.trim())) {
    throw new Error("Enter a valid token amount.");
  }
  const [whole, fraction = ""] = value.trim().split(".");
  if (fraction.length > decimals) {
    throw new Error("Too many decimal places for this token.");
  }
  return BigInt(whole) * 10n ** BigInt(decimals)
    + BigInt(fraction.padEnd(decimals, "0") || "0");
}

function displayAmount(amount: bigint, decimals: number) {
  return (Number(amount) / 10 ** decimals).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4
  });
}

function parseAccount(data: Buffer, offset: number, length: number) {
  return new PublicKey(data.subarray(offset, offset + length));
}

function Card({ children, style }: any) {
  const [entrance] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(entrance, {
      toValue: 1,
      damping: 17,
      stiffness: 120,
      mass: 0.8,
      useNativeDriver: true
    }).start();
  }, [entrance]);

  return (
    <Animated.View
      style={[
        styles.card,
        style,
        {
          opacity: entrance,
          transform: [{
            translateY: entrance.interpolate({
              inputRange: [0, 1],
              outputRange: [12, 0]
            })
          }]
        }
      ]}
    >
      {children}
    </Animated.View>
  );
}

function PrimaryButton({ title, onPress, loading, disabled, icon }: any) {
  const [scale] = useState(() => new Animated.Value(1));
  const isDisabled = disabled || loading;

  const animateScale = (value: number) => {
    Animated.spring(scale, {
      toValue: value,
      speed: 30,
      bounciness: 5,
      useNativeDriver: true
    }).start();
  };

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        onPress={onPress}
        disabled={isDisabled}
        onPressIn={() => {
          animateScale(0.975);
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }}
        onPressOut={() => animateScale(1)}
        accessibilityRole="button"
        accessibilityState={{ disabled: Boolean(isDisabled) }}
        style={[styles.primary, isDisabled && { opacity: 0.45 }]}
      >
        {loading ? (
          <ActivityIndicator color={COLORS.bg} />
        ) : icon ? (
          <Ionicons name={icon} size={18} color={COLORS.bg} />
        ) : null}
        <Text style={styles.primaryText}>
          {loading ? "Processing…" : title}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

function Input({ label, value, onChangeText, placeholder, keyboardType }: any) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={COLORS.dim}
        keyboardType={keyboardType ?? "default"}
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={COLORS.green}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.input, focused && styles.inputFocused]}
      />
    </View>
  );
}

function StatePill({ active }: { active: boolean }) {
  return (
    <View style={[
      styles.pill,
      { backgroundColor: active ? COLORS.greenDark : "#352025" }
    ]}>
      <View style={[
        styles.dot,
        { backgroundColor: active ? COLORS.green : COLORS.red }
      ]} />
      <Text style={{ color: active ? COLORS.green : COLORS.red, fontSize: 8, fontWeight: "900" }}>
        {active ? "ACTIVE" : "REVOKED"}
      </Text>
    </View>
  );
}


type FeedbackState = {
  type: "success" | "error";
  title: string;
  message: string;
  detail?: string;
};

type ConfirmationRequest = {
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
};

function ScreenTransition({ transitionKey, children }: any) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 230,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true
    }).start();
  }, [transitionKey, progress]);

  return (
    <Animated.View
      style={{
        flex: 1,
        opacity: progress,
        transform: [{
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [9, 0]
          })
        }]
      }}
    >
      {children}
    </Animated.View>
  );
}

const CELEBRATION_PARTICLES = [
  { x: -112, y: -64, rotation: 130, color: "#14F195", size: 7 },
  { x: -82, y: -104, rotation: 210, color: "#78B9FF", size: 6 },
  { x: -43, y: -122, rotation: 280, color: "#B99AFF", size: 8 },
  { x: 4, y: -133, rotation: 160, color: "#14F195", size: 6 },
  { x: 48, y: -116, rotation: 240, color: "#78B9FF", size: 7 },
  { x: 91, y: -82, rotation: 190, color: "#B99AFF", size: 6 },
  { x: 112, y: -37, rotation: 330, color: "#14F195", size: 8 },
  { x: -118, y: 7, rotation: 170, color: "#78B9FF", size: 6 },
  { x: 120, y: 21, rotation: 290, color: "#B99AFF", size: 7 },
  { x: -95, y: 69, rotation: 230, color: "#14F195", size: 8 },
  { x: -48, y: 94, rotation: 150, color: "#78B9FF", size: 6 },
  { x: 18, y: 108, rotation: 310, color: "#B99AFF", size: 7 },
  { x: 74, y: 82, rotation: 200, color: "#14F195", size: 6 }
];

function ProcessingOverlay({
  visible,
  label
}: {
  visible: boolean;
  label: string;
}) {
  const [rotation] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!visible) {
      rotation.stopAnimation();
      rotation.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 1250,
        easing: Easing.linear,
        useNativeDriver: true
      })
    );
    loop.start();

    return () => loop.stop();
  }, [visible, rotation]);

  const spin = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"]
  });

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {}}
    >
      <View style={styles.loadingBackdrop}>
        <View style={styles.loadingCard}>
          <View style={styles.loadingOrbit}>
            <Animated.View
              style={[styles.loadingRing, { transform: [{ rotate: spin }] }]}
            />
            <View style={styles.loadingCore}>
              <Text style={styles.loadingQ}>Q</Text>
            </View>
          </View>
          <Text style={styles.loadingEyebrow}>QUORANTA SECURE EXECUTION</Text>
          <Text style={styles.loadingTitle}>{label}</Text>
          <Text style={styles.loadingHint}>
            Waiting for on-chain confirmation. Keep the app open.
          </Text>
          <View style={styles.loadingTrack}>
            <View style={styles.loadingTrackFill} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function TransactionFeedbackModal({
  feedback,
  onDismiss
}: {
  feedback: FeedbackState | null;
  onDismiss: () => void;
}) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!feedback) return;

    progress.setValue(0);
    Animated.spring(progress, {
      toValue: 1,
      damping: 13,
      stiffness: 125,
      mass: 0.8,
      useNativeDriver: true
    }).start();
  }, [feedback, progress]);

  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.86, 1]
  });

  return (
    <Modal
      transparent
      visible={feedback !== null}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <View style={styles.feedbackBackdrop}>
        {feedback?.type === "success" && CELEBRATION_PARTICLES.map((particle, index) => {
          const translateX = progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, particle.x]
          });
          const translateY = progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, particle.y]
          });
          const rotate = progress.interpolate({
            inputRange: [0, 1],
            outputRange: ["0deg", `${particle.rotation}deg`]
          });

          return (
            <Animated.View
              key={index}
              pointerEvents="none"
              style={[
                styles.confettiParticle,
                {
                  width: particle.size,
                  height: particle.size * 1.8,
                  backgroundColor: particle.color,
                  opacity: progress,
                  transform: [
                    { translateX },
                    { translateY },
                    { rotate }
                  ]
                }
              ]}
            />
          );
        })}

        {feedback && (
          <Animated.View
            style={[
              styles.feedbackCard,
              { opacity: progress, transform: [{ scale }] }
            ]}
          >
            <LinearGradient
              colors={
                feedback.type === "success"
                  ? ["#183C35", "#14251F"]
                  : ["#3D202B", "#211722"]
              }
              style={styles.feedbackIconWrap}
            >
              <Ionicons
                name={feedback.type === "success" ? "checkmark" : "alert-outline"}
                size={32}
                color={feedback.type === "success" ? COLORS.green : COLORS.red}
              />
            </LinearGradient>

            <Text style={styles.feedbackEyebrow}>
              {feedback.type === "success" ? "ON-CHAIN CONFIRMATION" : "ACTION INTERRUPTED"}
            </Text>
            <Text style={styles.feedbackTitle}>{feedback.title}</Text>
            <Text style={styles.feedbackMessage}>{feedback.message}</Text>

            {feedback.detail ? (
              <View style={styles.feedbackDetailBox}>
                <Text style={styles.feedbackDetailLabel}>
                  {feedback.type === "success" ? "TRANSACTION REFERENCE" : "DETAIL"}
                </Text>
                <Text selectable style={styles.feedbackDetail}>
                  {feedback.detail}
                </Text>
              </View>
            ) : null}

            <Pressable
              onPress={onDismiss}
              style={({ pressed }) => [
                styles.feedbackButton,
                pressed && { opacity: 0.82, transform: [{ scale: 0.985 }] }
              ]}
            >
              <Text style={styles.feedbackButtonText}>
                {feedback.type === "success" ? "Continue" : "Return to control center"}
              </Text>
            </Pressable>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}


function ConfirmationModal({
  request,
  onCancel,
  onConfirm
}: {
  request: ConfirmationRequest | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      transparent
      visible={request !== null}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={styles.confirmBackdrop}>
        {request ? (
          <View style={styles.confirmCard}>
            <View style={[
              styles.confirmIcon,
              request.danger && styles.confirmIconDanger
            ]}>
              <Ionicons
                name={request.danger
                  ? "alert-circle-outline"
                  : "shield-checkmark-outline"}
                size={27}
                color={request.danger ? COLORS.red : COLORS.green}
              />
            </View>

            <Text style={styles.confirmEyebrow}>REVIEW AUTHORITY CHANGE</Text>
            <Text style={styles.confirmTitle}>{request.title}</Text>
            <Text style={styles.confirmMessage}>{request.message}</Text>

            {request.detail ? (
              <View style={styles.confirmDetailBox}>
                <Text style={styles.confirmDetailLabel}>ACTION DETAILS</Text>
                <Text selectable style={styles.confirmDetail}>
                  {request.detail}
                </Text>
              </View>
            ) : null}

            <View style={styles.confirmActions}>
              <Pressable
                onPress={onCancel}
                style={({ pressed }) => [
                  styles.confirmCancel,
                  pressed && { opacity: 0.75 }
                ]}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </Pressable>

              <Pressable
                onPress={onConfirm}
                style={({ pressed }) => [
                  styles.confirmProceed,
                  request.danger && styles.confirmProceedDanger,
                  pressed && {
                    opacity: 0.82,
                    transform: [{ scale: 0.98 }]
                  }
                ]}
              >
                <Text style={styles.confirmProceedText}>
                  {request.confirmLabel}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export default function QuorantaHome() {
  const router = useRouter();
  const {
    account, connect, disconnect, connection,
    signTransaction, signTransactions
  } = useQuorantaWallet();

  const insets = useSafeAreaInsets();
  const owner = account?.publicKey ?? null;
  const ownerAddress = owner?.toBase58() ?? "";

  const rpcLabel = process.env.EXPO_PUBLIC_NETWORK_LABEL ?? "SURFPOOL";

  const [tab, setTab] = useState<Tab>("Home");
  const [solBalance, setSolBalance] = useState<number | null>(null);
  const [programReady, setProgramReady] = useState(false);
  const [treasury, setTreasury] = useState<Treasury | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [mintAddress, setMintAddress] = useState("");
  const [agentAddress, setAgentAddress] = useState("");
  const [agentCap, setAgentCap] = useState("10");
  const [vendorAddress, setVendorAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [errorText, setErrorText] = useState("");
  const [busyLabel, setBusyLabel] = useState("Processing securely");
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [confirmation, setConfirmation] =
    useState<ConfirmationRequest | null>(null);

  const createProgram = useCallback(() => {
    if (!owner) throw new Error("Connect the treasury owner wallet first.");

    const wallet: any = {
      publicKey: owner,
      signTransaction,
      signAllTransactions: async (transactions: any[]) =>
        await signTransactions(transactions)
    };

    const provider = new AnchorProvider(
      connection,
      wallet,
      { commitment: "confirmed", preflightCommitment: "confirmed" }
    );

    return new Program(IDL as any, provider) as any;
  }, [owner, connection, signTransaction]);

  const sendInstructions = useCallback(async (instructions: any[]) => {
    if (!owner) throw new Error("Owner wallet is disconnected.");

    const blockhash = await connection.getLatestBlockhash("confirmed");
    const transaction = new Transaction({
      feePayer: owner,
      recentBlockhash: blockhash.blockhash
    }).add(...instructions);

    const signed = await signTransaction(transaction);
    const signature = await connection.sendRawTransaction(
      (signed as Transaction).serialize(),
      { preflightCommitment: "confirmed", maxRetries: 3 }
    );

    const confirmation = await connection.confirmTransaction(
      { signature, ...blockhash },
      "confirmed"
    );

    if (confirmation.value.err) {
      throw new Error(JSON.stringify(confirmation.value.err));
    }
    return signature;
  }, [owner, connection, signTransaction]);

  const refresh = useCallback(async () => {
    if (!owner) {
      setSolBalance(null);
      setProgramReady(false);
      setTreasury(null);
      setAgents([]);
      setVendors([]);
      setReceipts([]);
      return;
    }

    setRefreshing(true);
    setErrorText("");

    try {
      const [lamports, programInfo] = await Promise.all([
        connection.getBalance(owner, "confirmed"),
        connection.getAccountInfo(PROGRAM_ID, "confirmed")
      ]);

      setSolBalance(lamports / 1e9);
      setProgramReady(Boolean(programInfo?.executable));

      if (!programInfo?.executable) {
        setTreasury(null);
        setAgents([]);
        setVendors([]);
        setReceipts([]);
        setErrorText("Quoranta controller is not deployed on this network.");
        return;
      }

      const [storedId, storedMint] = await Promise.all([
        SecureStore.getItemAsync("quoranta.treasury." + ownerAddress + ".id"),
        SecureStore.getItemAsync("quoranta.treasury." + ownerAddress + ".mint")
      ]);

      if (!storedId || !storedMint) {
        setTreasury(null);
        setAgents([]);
        setVendors([]);
        setReceipts([]);
        return;
      }

      const id = Uint8Array.from(
        storedId.match(/.{2}/g)!.map((x) => parseInt(x, 16))
      );
      if (id.length !== 32) throw new Error("Saved treasury identifier is invalid.");

      const mint = new PublicKey(storedMint);
      const treasuryAddress = deriveTreasury(owner, id);
      const mintInfo = await connection.getAccountInfo(mint, "confirmed");

      if (!mintInfo) throw new Error("Saved token mint was not found.");

      const tokenProgram = mintInfo.owner;
      if (
        !tokenProgram.equals(TOKEN_PROGRAM_ID) &&
        !tokenProgram.equals(TOKEN_2022_PROGRAM_ID)
      ) throw new Error("Unsupported token program.");

      const mintData = await getMint(connection, mint, "confirmed", tokenProgram);
      const treasuryAta = getAssociatedTokenAddressSync(
        mint, treasuryAddress, true, tokenProgram, ASSOCIATED_TOKEN_PROGRAM_ID
      );

      let amount = 0n;
      try {
        amount = (await getAccount(
          connection, treasuryAta, "confirmed", tokenProgram
        )).amount;
      } catch {
        amount = 0n;
      }

      const treasuryData = await connection.getAccountInfo(
        treasuryAddress, "confirmed"
      );
      if (!treasuryData) throw new Error("Treasury PDA does not exist.");

      setTreasury({
        address: treasuryAddress,
        mint,
        tokenProgram,
        decimals: mintData.decimals,
        amount,
        paused: treasuryData.data[136] === 1
      });

      const treasuryFilter = {
        memcmp: { offset: 8, bytes: treasuryAddress.toBase58() }
      };

      const [agentAccounts, vendorAccounts, receiptAccounts] =
        await Promise.all([
          connection.getProgramAccounts(PROGRAM_ID, {
            filters: [{ dataSize: 90 }, treasuryFilter]
          }),
          connection.getProgramAccounts(PROGRAM_ID, {
            filters: [{ dataSize: 74 }, treasuryFilter]
          }),
          connection.getProgramAccounts(PROGRAM_ID, {
            filters: [{ dataSize: 153 }, treasuryFilter]
          })
        ]);

      setAgents(agentAccounts.map(({ account: a }) => {
        const d = Buffer.from(a.data);
        return {
          address: parseAccount(d, 40, 32).toBase58(),
          cap: d.readBigUInt64LE(72),
          expiry: d.readBigInt64LE(80),
          active: d[88] === 1
        };
      }));

      setVendors(vendorAccounts.map(({ account: a }) => {
        const d = Buffer.from(a.data);
        return {
          address: parseAccount(d, 40, 32).toBase58(),
          active: d[72] === 1
        };
      }));

      setReceipts(receiptAccounts.map(({ account: a }) => {
        const d = Buffer.from(a.data);
        return {
          agent: parseAccount(d, 40, 32).toBase58(),
          channel: parseAccount(d, 104, 32).toBase58(),
          amount: d.readBigUInt64LE(136),
          slot: d.readBigUInt64LE(144)
        };
      }).reverse().slice(0, 40));
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      setRefreshing(false);
    }
  }, [owner, ownerAddress, connection]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refresh();
    }, 0);

    return () => clearTimeout(timer);
  }, [refresh]);

  const perform = async (
    label: string,
    action: () => Promise<string>
  ): Promise<boolean> => {
    setBusyLabel(label);
    setBusy(true);
    setNotice("");
    setErrorText("");
    setFeedback(null);

    let result: FeedbackState | null = null;
    let succeeded = false;

    try {
      await Haptics.impactAsync(
        Haptics.ImpactFeedbackStyle.Medium
      ).catch(() => {});

      const signature = await action();

      setNotice(label + " confirmed · " + fmtAddress(signature, 9, 6));

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});

      try {
        await refresh();
      } catch {
        setErrorText(
          "Transaction confirmed. Data refresh failed; use refresh to retry."
        );
      }

      result = {
        type: "success",
        title: label,
        message: "The transaction was confirmed on Solana.",
        detail: signature
      };
      succeeded = true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      setErrorText(message);

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});

      result = {
        type: "error",
        title: label + " failed",
        message,
        detail: "No successful confirmation was recorded."
      };
    } finally {
      setBusy(false);
    }

    // The loading modal is dismissed before this result modal is opened.
    if (result) setFeedback(result);

    return succeeded;
  };

  const createTreasury = async () => {
    if (!owner || !mintAddress.trim()) return;

    const succeeded = await perform("Treasury created", async () => {
      const mint = new PublicKey(mintAddress.trim());
      const mintInfo = await connection.getAccountInfo(mint, "confirmed");
      if (!mintInfo) throw new Error("Token mint was not found.");

      const tokenProgram = mintInfo.owner;
      if (
        !tokenProgram.equals(TOKEN_PROGRAM_ID) &&
        !tokenProgram.equals(TOKEN_2022_PROGRAM_ID)
      ) throw new Error("Unsupported SPL token program.");

      const id = new Uint8Array(32);
      globalThis.crypto.getRandomValues(id);

      const treasuryAddress = deriveTreasury(owner, id);
      const treasuryAta = getAssociatedTokenAddressSync(
        mint, treasuryAddress, true, tokenProgram, ASSOCIATED_TOKEN_PROGRAM_ID
      );

      const program = createProgram();

      const initialize = await program.methods
        .initializeTreasury(Array.from(id))
        .accounts({
          owner,
          treasury: treasuryAddress,
          mint,
          tokenProgram,
          systemProgram: SystemProgram.programId
        })
        .instruction();

      const createAta = createAssociatedTokenAccountIdempotentInstruction(
        owner, treasuryAta, treasuryAddress, mint, tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

      const signature = await sendInstructions([initialize, createAta]);

      await Promise.all([
        SecureStore.setItemAsync(
          "quoranta.treasury." + ownerAddress + ".id",
          Buffer.from(id).toString("hex")
        ),
        SecureStore.setItemAsync(
          "quoranta.treasury." + ownerAddress + ".mint",
          mint.toBase58()
        )
      ]);

      return signature;
    });

    if (succeeded) setMintAddress("");
  };

  const registerAgent = async () => {
    if (!owner || !treasury) return;

    const succeeded = await perform("Agent authorized", async () => {
      const agent = new PublicKey(agentAddress.trim());
      const cap = toUnits(agentCap, treasury.decimals);
      if (cap <= 0n) throw new Error("Deposit cap must be positive.");

      const expiry = BigInt(Math.floor(Date.now() / 1000) + 7 * 86400);
      const program = createProgram();

      const ix = await program.methods
        .registerAgent(new BN(cap.toString()), new BN(expiry.toString()))
        .accounts({
          owner,
          treasury: treasury.address,
          agent,
          agentPolicy: deriveAgent(treasury.address, agent),
          systemProgram: SystemProgram.programId
        })
        .instruction();

      return sendInstructions([ix]);
    });

    if (succeeded) setAgentAddress("");
  };

  const revokeAgent = async (agent: Agent) => {
    if (!owner || !treasury) return;

    await perform("Agent revoked", async () => {
      const key = new PublicKey(agent.address);
      const ix = await createProgram().methods
        .setAgentPolicy(
          false,
          new BN(agent.cap.toString()),
          new BN(agent.expiry.toString())
        )
        .accounts({
          owner,
          treasury: treasury.address,
          agent: key,
          agentPolicy: deriveAgent(treasury.address, key)
        })
        .instruction();

      return sendInstructions([ix]);
    });
  };

  const allowVendor = async () => {
    if (!owner || !treasury) return;

    const succeeded = await perform("Vendor authorized", async () => {
      const vendor = new PublicKey(vendorAddress.trim());
      const ix = await createProgram().methods
        .allowVendor()
        .accounts({
          owner,
          treasury: treasury.address,
          vendor,
          vendorPolicy: deriveVendor(treasury.address, vendor),
          systemProgram: SystemProgram.programId
        })
        .instruction();

      return sendInstructions([ix]);
    });

    if (succeeded) setVendorAddress("");
  };

  const changeVendor = async (vendor: Vendor) => {
    if (!owner || !treasury) return;

    await perform("Vendor policy updated", async () => {
      const key = new PublicKey(vendor.address);
      const ix = await createProgram().methods
        .setVendorStatus(!vendor.active)
        .accounts({
          owner,
          treasury: treasury.address,
          vendor: key,
          vendorPolicy: deriveVendor(treasury.address, key)
        })
        .instruction();

      return sendInstructions([ix]);
    });
  };

  const togglePause = async () => {
    if (!owner || !treasury) return;

    await perform("Treasury policy updated", async () => {
      const ix = await createProgram().methods
        .setTreasuryPaused(!treasury.paused)
        .accounts({ owner, treasury: treasury.address })
        .instruction();

      return sendInstructions([ix]);
    });
  };

  const reviewAgentAuthorization = () => {
    if (!treasury) return;

    try {
      const key = new PublicKey(agentAddress.trim());
      const cap = toUnits(agentCap, treasury.decimals);

      if (cap <= 0n) {
        throw new Error("Enter a spending cap greater than zero.");
      }

      setErrorText("");
      setConfirmation({
        title: "Authorize this agent?",
        message:
          "This gives the selected public key permission to request payment channels under this treasury's policy.",
        detail:
          "Agent: " + key.toBase58() +
          "\nPer-channel cap: " + displayAmount(cap, treasury.decimals) +
          "\nPolicy duration: 7 days",
        confirmLabel: "Authorize agent",
        onConfirm: registerAgent
      });
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error));
    }
  };

  const reviewVendorAuthorization = () => {
    if (!treasury) return;

    try {
      const key = new PublicKey(vendorAddress.trim());

      setErrorText("");
      setConfirmation({
        title: "Allow this vendor?",
        message:
          "This adds the selected public key to the treasury's vendor allowlist.",
        detail: "Vendor: " + key.toBase58(),
        confirmLabel: "Add vendor",
        onConfirm: allowVendor
      });
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error));
    }
  };

  const reviewAgentRevocation = (agent: Agent) => {
    setConfirmation({
      title: "Revoke agent authorization?",
      message:
        "This deactivates the agent's policy for future authorization. It does not automatically close payment channels that were already opened.",
      detail: "Agent: " + agent.address,
      confirmLabel: "Revoke agent",
      danger: true,
      onConfirm: () => revokeAgent(agent)
    });
  };

  const reviewVendorStatus = (vendor: Vendor) => {
    const restoring = !vendor.active;

    setConfirmation({
      title: restoring ? "Restore vendor access?" : "Revoke vendor access?",
      message: restoring
        ? "This makes the vendor eligible for future policy-authorized channel requests."
        : "This removes the vendor's active allowlist status for future channel requests. Existing channels are not automatically closed.",
      detail: "Vendor: " + vendor.address,
      confirmLabel: restoring ? "Restore access" : "Revoke vendor",
      danger: !restoring,
      onConfirm: () => changeVendor(vendor)
    });
  };

  const reviewTreasuryPause = () => {
    if (!treasury) return;

    const pausing = !treasury.paused;

    setConfirmation({
      title: pausing ? "Pause this treasury?" : "Resume this treasury?",
      message: pausing
        ? "This blocks new Quoranta-authorized channel openings. It does not reverse or automatically close existing channels."
        : "This re-enables new operations that satisfy the treasury's other spending policies.",
      detail: "Treasury: " + treasury.address.toBase58(),
      confirmLabel: pausing ? "Pause treasury" : "Resume treasury",
      danger: pausing,
      onConfirm: togglePause
    });
  };

  const reviewWalletDisconnect = () => {
    setConfirmation({
      title: "Disconnect wallet?",
      message:
        "This ends the wallet session on this device. It does not change on-chain treasury settings or revoke agent permissions.",
      confirmLabel: "Disconnect",
      onConfirm: async () => {
        await disconnect();
      }
    });
  };

  const stats = useMemo(() => ({
    agents: agents.filter(a => a.active).length,
    totalAgents: agents.length,
    vendors: vendors.filter(v => v.active).length,
    totalVendors: vendors.length
  }), [agents, vendors]);

  const connectWallet = async () => {
    if (busy) return;

    if (Platform.OS === "ios") {
      setErrorText(
        "Native wallet connection for iOS is not enabled in this build. Use Android or desktop Chrome with Phantom or Solflare."
      );
      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      return;
    }

    setBusyLabel("Connecting owner wallet");
    setBusy(true);
    setErrorText("");
    setNotice("");

    try {
      await Haptics.impactAsync(
        Haptics.ImpactFeedbackStyle.Medium
      ).catch(() => {});

      await connect();

      setNotice("Wallet connected. Loading treasury authority…");
      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);

      setErrorText("Wallet connection failed: " + message);
      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const renderHome = () => (
    <>
      <View style={{ gap: 9 }}>
        <Text style={styles.eyebrow}>AUTONOMOUS FINANCIAL AUTHORITY</Text>
        <Text style={styles.headline}>
          Capital, under{"\n"}<Text style={{ color: COLORS.green }}>your control.</Text>
        </Text>
        <Text style={styles.subtitle}>
          Govern agent spending with shared collateral and programmable policy.
        </Text>
      </View>

      <View style={styles.hero}>
        <View style={styles.row}>
          <View style={styles.heroStatus}>
            <View style={[
              styles.dot,
              {
                backgroundColor: !treasury
                  ? COLORS.dim
                  : treasury.paused ? COLORS.red : COLORS.green
              }
            ]} />
            <Text style={styles.heroStatusText}>
              {treasury ? treasury.paused ? "TREASURY PAUSED" : "TREASURY ACTIVE" : "NO TREASURY"}
            </Text>
          </View>
          <Ionicons name="shield-checkmark-outline" size={24} color={COLORS.green} />
        </View>

        <Text style={styles.heroCaption}>TREASURY TOKEN BALANCE</Text>
        <View style={styles.balanceRow}>
          <Text style={styles.balance}>
            {treasury ? displayAmount(treasury.amount, treasury.decimals) : "—"}
          </Text>
          <Text style={styles.balanceUnit}>
            {treasury ? fmtAddress(treasury.mint.toBase58(), 4, 4) : "TOKEN"}
          </Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.smallLabel}>OWNER WALLET</Text>
            <Text style={styles.smallValue}>
              {owner ? fmtAddress(ownerAddress) : "Disconnected"}
            </Text>
          </View>
          <View>
            <Text style={styles.smallLabel}>SOL BALANCE</Text>
            <Text style={styles.smallValue}>
              {solBalance === null ? "—" : solBalance.toFixed(3) + " SOL"}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.stats}>
        {[
          ["ACTIVE AGENTS", String(stats.agents), `${stats.totalAgents} registered`, "hardware-chip-outline"],
          ["ACTIVE VENDORS", String(stats.vendors), `${stats.totalVendors} listed`, "storefront-outline"],
          ["REQUESTS", String(receipts.length), "Channel receipts", "receipt-outline"]
        ].map(([label, value, detail, icon]) => (
          <View key={label} style={styles.stat}>
            <Ionicons name={icon as any} size={19} color={COLORS.green} />
            <Text style={styles.statValue}>{value}</Text>
            <Text style={styles.statLabel}>{label}</Text>
            <Text style={styles.statDetail}>{detail}</Text>
          </View>
        ))}
      </View>

      {!owner && (
        <Card style={{ gap: 13 }}>
          <Text style={styles.sectionTitle}>Connect your owner wallet</Text>
          <Text style={styles.muted}>
            Connect the wallet that controls the treasury and its spending policies.
          </Text>
          <PrimaryButton title="Connect wallet" icon="wallet-outline" loading={busy} onPress={connectWallet} />
        </Card>
      )}

      {owner && !treasury && (
        <Card style={{ gap: 13 }}>
          <Text style={styles.sectionTitle}>Create your treasury</Text>
          <Text style={styles.muted}>
            Select an existing SPL Token or Token-2022 mint.
          </Text>
          <Input
            label="TOKEN MINT ADDRESS"
            value={mintAddress}
            onChangeText={setMintAddress}
            placeholder="Paste token mint public key"
          />
          {errorText ? <Text style={styles.error}>{errorText}</Text> : null}
          <PrimaryButton
            title="Initialize treasury"
            icon="add-circle-outline"
            loading={busy}
            disabled={!programReady || !mintAddress.trim()}
            onPress={createTreasury}
          />
        </Card>
      )}

      {treasury && (
        <Card style={{ gap: 13 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>Treasury controls</Text>
            <StatePill active={!treasury.paused} />
          </View>
          <Text selectable style={styles.address}>{treasury.address.toBase58()}</Text>
          <Text style={styles.muted}>
            {treasury.paused
              ? "The treasury pause policy is active. Completed transfers are not reversed."
              : "Agents remain subject to their individual caps, expiry and vendor policies."}
          </Text>
          <PrimaryButton
            title={treasury.paused ? "Resume spending" : "Pause all new spending"}
            icon={treasury.paused ? "play-outline" : "pause-outline"}
            disabled={busy}
            onPress={reviewTreasuryPause}
          />
        </Card>
      )}

      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Control center</Text>
        <Text style={styles.meta}>ON-CHAIN</Text>
      </View>

      <View style={styles.actionGrid}>
        {[
          ["Agents", "hardware-chip-outline", "Policies and limits"],
          ["Vendors", "storefront-outline", "Service permissions"],
          ["Activity", "pulse-outline", "Payment receipts"]
        ].map(([name, icon, caption]) => (
          <Pressable
            key={name}
            style={({ pressed }) => [
              styles.actionCard,
              pressed && styles.actionCardPressed
            ]}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setTab(name as Tab);
            }}
          >
            <Ionicons name={icon as any} size={23} color={COLORS.green} />
            <Text style={styles.actionTitle}>{name}</Text>
            <Text style={styles.mutedSmall}>{caption}</Text>
          </Pressable>
        ))}
      </View>

      <Pressable
        style={({ pressed }) => [
          {
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            padding: 17,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: COLORS.border,
            backgroundColor: COLORS.surface2
          },
          pressed && {
            opacity: 0.86,
            transform: [{ scale: 0.99 }]
          }
        ]}
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {});
          router.push("/agent" as any);
        }}
        accessibilityRole="button"
        accessibilityLabel="Open Agent Workspace"
      >
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: COLORS.surface
          }}
        >
          <Ionicons name="flash-outline" size={23} color={COLORS.green} />
        </View>

        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.actionTitle}>Agent Workspace</Text>
          <Text style={styles.mutedSmall}>
            Open authorized channels and manage agent spending
          </Text>
        </View>

        <Ionicons name="chevron-forward" size={19} color={COLORS.muted} />
      </Pressable>

      <Pressable
        style={({ pressed }) => [
          {
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            padding: 17,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: COLORS.border,
            backgroundColor: COLORS.surface2,
            marginTop: 10
          },
          pressed && {
            opacity: 0.86,
            transform: [{ scale: 0.99 }]
          }
        ]}
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {});
          router.push("/vendor" as any);
        }}
        accessibilityRole="button"
        accessibilityLabel="Open Vendor Workspace"
      >
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: COLORS.surface
          }}
        >
          <Ionicons name="storefront-outline" size={23} color={COLORS.green} />
        </View>

        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.actionTitle}>Vendor Workspace</Text>
          <Text style={styles.mutedSmall}>
            Verify vouchers and receive channel settlements
          </Text>
        </View>

        <Ionicons name="chevron-forward" size={19} color={COLORS.muted} />
      </Pressable>
    </>
  );

  const renderAgents = () => (
    <>
      <Text style={styles.eyebrow}>TREASURY GOVERNANCE</Text>
      <Text style={styles.headline}>Agent{"\n"}permissions.</Text>
      <Text style={styles.subtitle}>
        Independent agents. Explicit authorization. Shared spending controls.
      </Text>

      {treasury && (
        <Card style={{ gap: 13 }}>
          <Text style={styles.sectionTitle}>Register an agent</Text>
          <Input
            label="AGENT PUBLIC KEY"
            value={agentAddress}
            onChangeText={setAgentAddress}
            placeholder="Agent public key"
          />
          <Input
            label="MAXIMUM CHANNEL DEPOSIT"
            value={agentCap}
            onChangeText={setAgentCap}
            placeholder="10"
            keyboardType="decimal-pad"
          />
          <Text style={styles.mutedSmall}>
            New policy expires in seven days. The owner can revoke it at any time.
          </Text>
          <PrimaryButton
            title="Authorize agent"
            icon="person-add-outline"
            loading={busy}
            onPress={reviewAgentAuthorization}
          />
        </Card>
      )}

      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Registered agents</Text>
        <Text style={styles.meta}>
          {agents.length} TOTAL · {stats.agents} ACTIVE
        </Text>
      </View>

      {agents.map(agent => (
        <Card key={agent.address} style={{ gap: 11 }}>
          <View style={styles.rowBetween}>
            <Text style={styles.address}>{fmtAddress(agent.address, 9, 8)}</Text>
            <StatePill active={agent.active} />
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.muted}>Per-channel cap</Text>
            <Text style={styles.value}>
              {treasury ? displayAmount(agent.cap, treasury.decimals) : String(agent.cap)}
            </Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.muted}>Expires</Text>
            <Text style={styles.value}>
              {new Date(Number(agent.expiry) * 1000).toLocaleDateString()}
            </Text>
          </View>
          {agent.active && (
            <Pressable style={styles.danger} onPress={() => reviewAgentRevocation(agent)} disabled={busy}>
              <Text style={styles.dangerText}>Revoke authorization</Text>
            </Pressable>
          )}
        </Card>
      ))}

      {agents.length === 0 && (
        <Card style={styles.empty}>
          <Ionicons name="hardware-chip-outline" size={28} color={COLORS.dim} />
          <Text style={styles.sectionTitle}>No registered agents</Text>
          <Text style={styles.muted}>Authorized agents will appear here.</Text>
        </Card>
      )}
    </>
  );

  const renderVendors = () => (
    <>
      <Text style={styles.eyebrow}>SERVICE AUTHORIZATION</Text>
      <Text style={styles.headline}>Trusted{"\n"}vendors.</Text>
      <Text style={styles.subtitle}>
        Only allowlisted service providers can receive funded channels.
      </Text>

      {treasury && (
        <Card style={{ gap: 13 }}>
          <Text style={styles.sectionTitle}>Authorize a vendor</Text>
          <Input
            label="VENDOR PUBLIC KEY"
            value={vendorAddress}
            onChangeText={setVendorAddress}
            placeholder="Vendor public key"
          />
          <PrimaryButton
            title="Add to allowlist"
            icon="add-circle-outline"
            loading={busy}
            onPress={reviewVendorAuthorization}
          />
        </Card>
      )}

      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Vendor directory</Text>
        <Text style={styles.meta}>
          {vendors.length} TOTAL · {stats.vendors} ACTIVE
        </Text>
      </View>

      {vendors.map(vendor => (
        <Card key={vendor.address} style={{ gap: 13 }}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.address}>{fmtAddress(vendor.address, 9, 8)}</Text>
              <Text style={styles.mutedSmall}>Payment recipient</Text>
            </View>
            <StatePill active={vendor.active} />
          </View>
          <Pressable
            style={vendor.active ? styles.danger : styles.secondary}
            onPress={() => reviewVendorStatus(vendor)}
            disabled={busy}
          >
            <Text style={vendor.active ? styles.dangerText : styles.secondaryText}>
              {vendor.active ? "Revoke vendor" : "Restore access"}
            </Text>
          </Pressable>
        </Card>
      ))}

      {vendors.length === 0 && (
        <Card style={styles.empty}>
          <Ionicons name="storefront-outline" size={28} color={COLORS.dim} />
          <Text style={styles.sectionTitle}>No vendors allowlisted</Text>
          <Text style={styles.muted}>Authorized recipients will appear here.</Text>
        </Card>
      )}
    </>
  );

  const renderActivity = () => (
    <>
      <Text style={styles.eyebrow}>ON-CHAIN HISTORY</Text>
      <Text style={styles.headline}>Channel{"\n"}activity.</Text>
      <Text style={styles.subtitle}>
        On-chain records of agent channel requests. These are not proof of vendor settlement.
      </Text>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Request receipts</Text>
        <Text style={styles.meta}>{receipts.length} FOUND</Text>
      </View>

      {receipts.map((item, index) => (
        <Card key={item.channel + index} style={{ gap: 12 }}>
          <Text style={styles.meta}>CHANNEL REQUEST RECEIPT</Text>
          <Text style={styles.actionTitle}>
            {treasury ? displayAmount(item.amount, treasury.decimals) : String(item.amount)}
            <Text style={styles.muted}>
              {treasury
                ? " " + fmtAddress(treasury.mint.toBase58(), 4, 4)
                : " token units"}
            </Text>
          </Text>
          <View style={styles.rowBetween}>
            <Text style={styles.muted}>Agent</Text>
            <Text style={styles.address}>{fmtAddress(item.agent)}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.muted}>Channel</Text>
            <Text style={styles.address}>{fmtAddress(item.channel)}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.muted}>Solana slot</Text>
            <Text style={styles.value}>{String(item.slot)}</Text>
          </View>
        </Card>
      ))}

      {receipts.length === 0 && (
        <Card style={styles.empty}>
          <Ionicons name="receipt-outline" size={30} color={COLORS.dim} />
          <Text style={styles.sectionTitle}>No channel requests yet</Text>
          <Text style={styles.muted}>Channel request receipts will appear here.</Text>
        </Card>
      )}
    </>
  );

  const tabs: { key: Tab; icon: any }[] = [
    { key: "Home", icon: "grid-outline" },
    { key: "Agents", icon: "hardware-chip-outline" },
    { key: "Vendors", icon: "storefront-outline" },
    { key: "Activity", icon: "receipt-outline" }
  ];

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <CosmicBackdrop />
      <View style={styles.header}>
        <View style={styles.brand}>
          <QuorantaMark size={39} animated />
          <View>
            <Text style={styles.brandName}>QUORANTA</Text>
            <Text style={styles.brandSub}>CONTROL CENTER</Text>
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.walletButton,
            pressed && styles.walletButtonPressed
          ]}
          onPress={owner ? reviewWalletDisconnect : connectWallet}
          accessibilityRole="button"
          accessibilityLabel={owner ? "Disconnect wallet" : "Connect wallet"}
        >
          <View style={[styles.walletDot, { backgroundColor: owner ? COLORS.green : COLORS.dim }]} />
          <Text style={styles.walletText}>
            {owner ? fmtAddress(ownerAddress, 4, 3) : "CONNECT"}
          </Text>
          <Ionicons name={owner ? "log-out-outline" : "wallet-outline"} size={15} color={COLORS.text} />
        </Pressable>
      </View>

      <View style={styles.networkBar}>
        <View style={styles.networkLeft}>
          <View style={[styles.dot, { backgroundColor: programReady ? COLORS.green : COLORS.dim }]} />
          <Text style={styles.networkText}>{rpcLabel}</Text>
          <Text style={styles.meta}>·</Text>
          <Text style={styles.networkText}>{programReady ? "CONTROLLER ONLINE" : "CHECKING"}</Text>
        </View>
        <Pressable onPress={() => void refresh()}>
          {refreshing
            ? <ActivityIndicator color={COLORS.green} size="small" />
            : <Ionicons name="refresh-outline" color={COLORS.muted} size={17} />}
        </Pressable>
      </View>

      {notice ? (
        <Pressable style={styles.notice} onPress={() => setNotice("")}>
          <Ionicons name="checkmark-circle-outline" color={COLORS.green} size={16} />
          <Text style={styles.noticeText}>{notice}</Text>
          <Ionicons name="close" color={COLORS.muted} size={14} />
        </Pressable>
      ) : null}

      {errorText ? (
        <View style={styles.errorBox}>
          <Text style={styles.error}>{errorText}</Text>
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <ScreenTransition transitionKey={tab}>
            {tab === "Home" && renderHome()}
            {tab === "Agents" && renderAgents()}
            {tab === "Vendors" && renderVendors()}
            {tab === "Activity" && renderActivity()}
          </ScreenTransition>
          <View style={{ height: 25 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      <View
        style={[
          styles.bottomBar,
          {
            paddingBottom: Math.max(
              insets.bottom,
              Platform.OS === "ios" ? 8 : 12
            )
          }
        ]}
      >
        {tabs.map(item => (
          <Pressable
            key={item.key}
            onPress={() => setTab(item.key)}
            onPressIn={() => void Haptics.selectionAsync().catch(() => {})}
            style={({ pressed }) => [
              styles.navItem,
              pressed && styles.navItemPressed
            ]}
          >
            <View style={[
              styles.navIcon,
              tab === item.key && styles.navIconActive
            ]}>
              <Ionicons
                name={item.icon}
                size={20}
                color={tab === item.key ? COLORS.green : COLORS.muted}
              />
            </View>
            <Text style={[
              styles.navText,
              tab === item.key && { color: COLORS.green }
            ]}>
              {item.key}
            </Text>
          </Pressable>
        ))}
      </View>

      <ProcessingOverlay visible={busy} label={busyLabel} />
      <ConfirmationModal
        request={confirmation}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => {
          const pending = confirmation;
          setConfirmation(null);
          if (pending) void pending.onConfirm();
        }}
      />
      <TransactionFeedbackModal
        feedback={feedback}
        onDismiss={() => {
          if (feedback?.type === "error") setErrorText("");
          setFeedback(null);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    paddingHorizontal: 20, paddingTop: 7, paddingBottom: 13,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between"
  },
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  brandMark: {
    width: 39, height: 39, borderRadius: 13, backgroundColor: COLORS.green,
    justifyContent: "center", alignItems: "center"
  },
  brandQ: { color: COLORS.bg, fontSize: 25, fontWeight: "900" },
  brandName: { color: COLORS.text, fontSize: 14, fontWeight: "900", letterSpacing: 2 },
  brandSub: { color: COLORS.muted, fontSize: 8, letterSpacing: 2, marginTop: 3 },
  walletButton: {
    flexDirection: "row", alignItems: "center", gap: 7,
    borderWidth: 1, borderColor: COLORS.border, borderRadius: 24,
    paddingVertical: 9, paddingHorizontal: 11
  },
  walletDot: { width: 7, height: 7, borderRadius: 4 },
  walletText: { color: COLORS.text, fontSize: 9, fontWeight: "800" },
  networkBar: {
    marginHorizontal: 20, minHeight: 37, borderTopWidth: 1,
    borderBottomWidth: 1, borderColor: COLORS.border,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between"
  },
  networkLeft: { flexDirection: "row", alignItems: "center", gap: 7 },
  networkText: { color: COLORS.muted, fontSize: 8, fontWeight: "800", letterSpacing: 0.7 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.green },
  meta: { color: COLORS.dim, fontSize: 8, fontWeight: "800", letterSpacing: 1 },
  notice: {
    marginHorizontal: 20, marginTop: 9, padding: 11,
    borderRadius: 11, backgroundColor: COLORS.greenDark,
    flexDirection: "row", alignItems: "center", gap: 8
  },
  noticeText: { color: COLORS.green, fontSize: 10, flex: 1 },
  errorBox: { marginHorizontal: 20, marginTop: 9, padding: 10, backgroundColor: "#321F23", borderRadius: 10 },
  error: { color: COLORS.red, fontSize: 10, lineHeight: 16 },
  content: { paddingHorizontal: 20, paddingTop: 22, gap: 18 },
  eyebrow: { color: COLORS.green, fontSize: 9, fontWeight: "900", letterSpacing: 2 },
  headline: { color: COLORS.text, fontSize: 36, lineHeight: 41, fontWeight: "900", letterSpacing: -1.3 },
  subtitle: { color: COLORS.muted, fontSize: 12, lineHeight: 19 },
  hero: {
    padding: 19, borderRadius: 22, backgroundColor: COLORS.surface2,
    borderWidth: 1, borderColor: "#493263", gap: 16
  },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroStatus: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: "#203423", paddingHorizontal: 10, paddingVertical: 7, borderRadius: 20
  },
  heroStatusText: { color: COLORS.green, fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  heroCaption: { color: "#A6B8AC", fontSize: 9, letterSpacing: 1.5, fontWeight: "800" },
  balanceRow: { flexDirection: "row", alignItems: "baseline", gap: 9 },
  balance: { color: COLORS.text, fontSize: 39, fontWeight: "900", letterSpacing: -1.5 },
  balanceUnit: { color: COLORS.green, fontSize: 9, fontWeight: "800" },
  divider: { height: 1, backgroundColor: "#394B3A" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  smallLabel: { color: "#93A79A", fontSize: 8, letterSpacing: 1, marginBottom: 5 },
  smallValue: { color: COLORS.text, fontSize: 10, fontWeight: "700" },
  stats: { flexDirection: "row", gap: 8 },
  stat: {
    flex: 1, padding: 12, gap: 8, borderRadius: 15,
    backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border
  },
  statValue: { color: COLORS.text, fontSize: 22, fontWeight: "900" },
  statLabel: { color: COLORS.muted, fontSize: 7, fontWeight: "900", letterSpacing: 0.6 },
  card: {
    padding: 16, borderRadius: 17, backgroundColor: COLORS.surface,
    borderWidth: 1, borderColor: COLORS.border
  },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: "800" },
  muted: { color: COLORS.muted, fontSize: 11, lineHeight: 17 },
  mutedSmall: { color: COLORS.muted, fontSize: 9, lineHeight: 14 },
  inputLabel: { color: COLORS.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  input: {
    color: COLORS.text, fontSize: 12, paddingHorizontal: 13,
    paddingVertical: 13, borderRadius: 11, borderWidth: 1,
    borderColor: COLORS.border, backgroundColor: "#0A141A"
  },
  primary: {
    minHeight: 48, borderRadius: 12, backgroundColor: COLORS.violet,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8
  },
  primaryText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900" },
  pill: { borderRadius: 20, paddingVertical: 6, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 6 },
  status: {},
  address: { color: COLORS.text, fontSize: 10, fontWeight: "700" },
  value: { color: COLORS.text, fontSize: 11, fontWeight: "800" },
  danger: {
    backgroundColor: "#321F23", borderColor: "#57333A", borderWidth: 1,
    minHeight: 39, borderRadius: 10, alignItems: "center", justifyContent: "center"
  },
  dangerText: { color: COLORS.red, fontSize: 10, fontWeight: "800" },
  secondary: {
    minHeight: 39, borderRadius: 10, backgroundColor: COLORS.greenDark,
    alignItems: "center", justifyContent: "center"
  },
  secondaryText: { color: COLORS.green, fontSize: 10, fontWeight: "800" },
  empty: { minHeight: 145, alignItems: "center", justifyContent: "center", gap: 10 },
  actionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  actionCard: {
    width: "48%", minHeight: 108, padding: 14, borderRadius: 15,
    borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, gap: 9
  },
  actionTitle: { color: COLORS.text, fontSize: 14, fontWeight: "800" },
  bottomBar: {
    minHeight: 68, paddingTop: 8, paddingBottom: Platform.OS === "ios" ? 8 : 12,
    borderTopWidth: 1, borderColor: COLORS.border, backgroundColor: "#0B141A",
    flexDirection: "row", justifyContent: "space-around"
  },
  navItem: { minWidth: 60, alignItems: "center", gap: 3 },
  navIcon: { width: 34, height: 31, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  navIconActive: { backgroundColor: "#291847" },
  navText: { color: COLORS.muted, fontSize: 8, fontWeight: "800" },

  inputFocused: {
    borderColor: COLORS.green,
    shadowColor: COLORS.green,
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 2
  },
  navItemPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.96 }]
  },
  loadingBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(5, 6, 18, 0.84)"
  },
  loadingCard: {
    width: "100%",
    maxWidth: 360,
    alignItems: "center",
    paddingHorizontal: 26,
    paddingVertical: 30,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface
  },
  loadingOrbit: {
    width: 76,
    height: 76,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 22
  },
  loadingRing: {
    position: "absolute",
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 3,
    borderColor: COLORS.green,
    borderTopColor: "transparent",
    borderRightColor: COLORS.blue
  },
  loadingCore: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.greenDark
  },
  loadingQ: {
    color: COLORS.green,
    fontSize: 22,
    fontWeight: "900"
  },
  loadingEyebrow: {
    color: COLORS.green,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 2,
    marginBottom: 10
  },
  loadingTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: "800",
    textAlign: "center"
  },
  loadingHint: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 9
  },
  loadingTrack: {
    width: "100%",
    height: 3,
    borderRadius: 3,
    backgroundColor: COLORS.border,
    overflow: "hidden",
    marginTop: 23
  },
  loadingTrackFill: {
    width: "42%",
    height: 3,
    borderRadius: 3,
    backgroundColor: COLORS.green
  },
  feedbackBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
    backgroundColor: "rgba(5, 6, 18, 0.88)"
  },
  feedbackCard: {
    width: "100%",
    maxWidth: 390,
    alignItems: "center",
    paddingHorizontal: 23,
    paddingTop: 29,
    paddingBottom: 22,
    borderRadius: 27,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface
  },
  confettiParticle: {
    position: "absolute",
    top: "50%",
    left: "50%",
    borderRadius: 3
  },
  feedbackIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  feedbackEyebrow: {
    color: COLORS.green,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.8,
    marginBottom: 9
  },
  feedbackTitle: {
    color: COLORS.text,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "900",
    textAlign: "center"
  },
  feedbackMessage: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 10
  },
  feedbackDetailBox: {
    width: "100%",
    padding: 13,
    marginTop: 20,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg
  },
  feedbackDetailLabel: {
    color: COLORS.dim,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginBottom: 7
  },
  feedbackDetail: {
    color: COLORS.text,
    fontSize: 11,
    lineHeight: 17
  },
  feedbackButton: {
    width: "100%",
    minHeight: 49,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 22,
    borderRadius: 14,
    backgroundColor: COLORS.green
  },
  feedbackButtonText: {
    color: COLORS.bg,
    fontSize: 13,
    fontWeight: "900"
  },
  statDetail: {
    color: COLORS.dim,
    fontSize: 8,
    lineHeight: 12
  },
  actionCardPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.975 }]
  },
  walletButtonPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.97 }]
  },
  confirmBackdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
    backgroundColor: "rgba(5,6,18,0.88)"
  },
  confirmCard: {
    width: "100%",
    maxWidth: 390,
    padding: 22,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface
  },
  confirmIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.greenDark,
    marginBottom: 17
  },
  confirmIconDanger: {
    backgroundColor: "#321F23"
  },
  confirmEyebrow: {
    color: COLORS.green,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 8
  },
  confirmTitle: {
    color: COLORS.text,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: "900"
  },
  confirmMessage: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 9
  },
  confirmDetailBox: {
    marginTop: 17,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg
  },
  confirmDetailLabel: {
    color: COLORS.dim,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.2,
    marginBottom: 7
  },
  confirmDetail: {
    color: COLORS.text,
    fontSize: 10,
    lineHeight: 17
  },
  confirmActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 21
  },
  confirmCancel: {
    flex: 1,
    minHeight: 47,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  confirmCancelText: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: "800"
  },
  confirmProceed: {
    flex: 1.25,
    minHeight: 47,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: COLORS.green
  },
  confirmProceedDanger: {
    backgroundColor: COLORS.red
  },
  confirmProceedText: {
    color: COLORS.bg,
    fontSize: 11,
    fontWeight: "900"
  },
});
