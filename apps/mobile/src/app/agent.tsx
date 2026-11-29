import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Share
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { useQuorantaWallet } from "../wallet/wallet-context";
import { AnchorProvider, Program } from "@anchor-lang/core";
import BN from "bn.js";
import { Buffer } from "buffer";
import IDL from "../idl/quoranta_controller.json";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint
} from "@solana/spl-token";
import {
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction
} from "@solana/web3.js";

import {
  CosmicBackdrop,
  QuorantaMark,
  Q_COLORS
} from "../components/QuorantaVisuals";
import ProcurementIntelligence from "../components/ProcurementIntelligence";

const PROGRAM_ID = new PublicKey(
  "FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aargK"
);

const PAYMENT_CHANNELS_PROGRAM_ID = new PublicKey(
  "CHNLxYvVA28MJP9PrFuDXccuoGXAx7jBacfLEkahyGsX"
);

type VendorOption = {
  address: PublicKey;
  active: boolean;
};

type AgentTreasury = {
  address: PublicKey;
  owner: PublicKey;
  mint: PublicKey;
  tokenProgram: PublicKey;
  decimals: number;
  balance: bigint;
  maxChannelDeposit: bigint;
  expiresAt: bigint;
  active: boolean;
  paused: boolean;
  vendors: VendorOption[];
};

type OpenedChannel = {
  address: string;
  vendor: string;
  treasury: string;
  deposit: string;
  depositBaseUnits: string;
  mint: string;
  decimals: number;
  signature: string;
};

type SignedVoucher = {
  document: string;
  signatureBase64: string;
  cumulativeAmount: string;
  expiresAt: string;
};

function deriveAgentPolicy(treasury: PublicKey, agent: PublicKey) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("agent"), treasury.toBuffer(), agent.toBuffer()],
    PROGRAM_ID
  )[0];
}

function deriveVendorPolicy(treasury: PublicKey, vendor: PublicKey) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vendor"), treasury.toBuffer(), vendor.toBuffer()],
    PROGRAM_ID
  )[0];
}

function deriveRequestReceipt(
  treasury: PublicKey,
  agent: PublicKey,
  requestId: Uint8Array
) {
  return PublicKey.findProgramAddressSync(
    [
      Buffer.from("request"),
      treasury.toBuffer(),
      agent.toBuffer(),
      Buffer.from(requestId)
    ],
    PROGRAM_ID
  )[0];
}

function derivePaymentChannel(
  treasury: PublicKey,
  vendor: PublicKey,
  mint: PublicKey,
  agent: PublicKey,
  salt: bigint,
  openSlot: bigint
) {
  const saltBytes = Buffer.alloc(8);
  saltBytes.writeBigUInt64LE(salt);

  const slotBytes = Buffer.alloc(8);
  slotBytes.writeBigUInt64LE(openSlot);

  return PublicKey.findProgramAddressSync(
    [
      Buffer.from("channel"),
      treasury.toBuffer(),
      vendor.toBuffer(),
      mint.toBuffer(),
      agent.toBuffer(),
      saltBytes,
      slotBytes
    ],
    PAYMENT_CHANNELS_PROGRAM_ID
  )[0];
}

function deriveEventAuthority() {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("event_authority")],
    PAYMENT_CHANNELS_PROGRAM_ID
  )[0];
}

function parseUnits(value: string, decimals: number): bigint {
  const normalized = value.trim();

  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    throw new Error("Enter a valid positive token amount.");
  }

  const [whole, fraction = ""] = normalized.split(".");

  if (fraction.length > decimals) {
    throw new Error(`This token supports ${decimals} decimal places.`);
  }

  return BigInt(whole) * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, "0") || "0");
}

function formatUnits(amount: bigint, decimals: number): string {
  const divisor = 10n ** BigInt(decimals);
  const whole = amount / divisor;
  const fraction = (amount % divisor)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");

  return fraction ? `${whole.toLocaleString("en-US")}.${fraction}` :
    whole.toLocaleString("en-US");
}

function shortAddress(value: string, first = 7, last = 6) {
  return value.length > first + last + 3
    ? `${value.slice(0, first)}…${value.slice(-last)}`
    : value;
}

function DetailRow({
  label,
  value,
  valueColor
}: {
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, valueColor ? { color: valueColor } : null]}>
        {value}
      </Text>
    </View>
  );
}

export default function AgentWorkspace() {
  const router = useRouter();

  const {
    account,
    connect,
    disconnect,
    connection,
    signTransaction,
    signTransactions,
    signMessages
  } = useQuorantaWallet();

  const agent = account?.publicKey ?? null;

  const [policies, setPolicies] = useState<AgentTreasury[]>([]);
  const [selectedTreasury, setSelectedTreasury] = useState("");
  const [selectedVendor, setSelectedVendor] = useState("");
  const [deposit, setDeposit] = useState("1");
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState(false);
  const [opened, setOpened] = useState<OpenedChannel | null>(null);
  const [settlementAmount, setSettlementAmount] = useState("");
  const [voucherExpiryMinutes, setVoucherExpiryMinutes] = useState("60");
  const [signingVoucher, setSigningVoucher] = useState(false);
  const [signedVoucher, setSignedVoucher] = useState<SignedVoucher | null>(null);

  const selectedPolicy = useMemo(
    () => policies.find(p => p.address.toBase58() === selectedTreasury) ?? null,
    [policies, selectedTreasury]
  );

  const activeVendors = useMemo(
    () => selectedPolicy?.vendors.filter(v => v.active) ?? [],
    [selectedPolicy]
  );

  const selectedVendorOption = useMemo(
    () => activeVendors.find(v => v.address.toBase58() === selectedVendor) ?? null,
    [activeVendors, selectedVendor]
  );

  // Initialize time asynchronously; until then, policy checks fail closed.
  const [nowSeconds, setNowSeconds] = useState<bigint | null>(null);

  useEffect(() => {
    const updateClock = () => {
      setNowSeconds(BigInt(Math.floor(Date.now() / 1000)));
    };

    const initialTimer = setTimeout(updateClock, 0);
    const interval = setInterval(updateClock, 30_000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, []);

  const policyExpired = (policy: AgentTreasury) =>
    nowSeconds === null || policy.expiresAt <= nowSeconds;

  const loadPolicies = useCallback(async () => {
    if (!agent) {
      setPolicies([]);
      setSelectedTreasury("");
      setSelectedVendor("");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const agentAccounts = await connection.getProgramAccounts(
        PROGRAM_ID,
        {
          commitment: "confirmed",
          filters: [
            { dataSize: 90 },
            {
              memcmp: {
                offset: 40,
                bytes: agent.toBase58()
              }
            }
          ]
        }
      );

      const results = await Promise.all(
        agentAccounts.map(async accountInfo => {
          const policyData = Buffer.from(accountInfo.account.data);

          if (policyData.length !== 90) {
            throw new Error("Unexpected agent policy account size.");
          }

          const treasuryAddress = new PublicKey(
            policyData.subarray(8, 40)
          );

          const treasuryInfo = await connection.getAccountInfo(
            treasuryAddress,
            "confirmed"
          );

          if (
            !treasuryInfo ||
            !treasuryInfo.owner.equals(PROGRAM_ID) ||
            treasuryInfo.data.length < 138
          ) {
            throw new Error(
              `Treasury ${shortAddress(treasuryAddress.toBase58())} could not be verified.`
            );
          }

          const treasuryData = Buffer.from(treasuryInfo.data);
          const treasuryOwner = new PublicKey(
            treasuryData.subarray(8, 40)
          );
          const mint = new PublicKey(
            treasuryData.subarray(72, 104)
          );
          const tokenProgram = new PublicKey(
            treasuryData.subarray(104, 136)
          );
          const paused = treasuryData[136] === 1;

          if (
            !tokenProgram.equals(TOKEN_PROGRAM_ID) &&
            !tokenProgram.equals(TOKEN_2022_PROGRAM_ID)
          ) {
            throw new Error("Treasury uses an unsupported token program.");
          }

          const mintInfo = await connection.getAccountInfo(
            mint,
            "confirmed"
          );

          if (!mintInfo || !mintInfo.owner.equals(tokenProgram)) {
            throw new Error("Treasury mint/token program validation failed.");
          }

          const mintData = await getMint(
            connection,
            mint,
            "confirmed",
            tokenProgram
          );

          const treasuryAta = getAssociatedTokenAddressSync(
            mint,
            treasuryAddress,
            true,
            tokenProgram,
            ASSOCIATED_TOKEN_PROGRAM_ID
          );

          let balance = 0n;

          try {
            balance = (
              await getAccount(
                connection,
                treasuryAta,
                "confirmed",
                tokenProgram
              )
            ).amount;
          } catch {
            balance = 0n;
          }

          const vendorAccounts = await connection.getProgramAccounts(
            PROGRAM_ID,
            {
              commitment: "confirmed",
              filters: [
                { dataSize: 74 },
                {
                  memcmp: {
                    offset: 8,
                    bytes: treasuryAddress.toBase58()
                  }
                }
              ]
            }
          );

          const vendors: VendorOption[] = vendorAccounts.map(item => {
            const data = Buffer.from(item.account.data);

            return {
              address: new PublicKey(data.subarray(40, 72)),
              active: data[72] === 1
            };
          });

          vendors.sort((a, b) =>
            a.address.toBase58().localeCompare(b.address.toBase58())
          );

          return {
            address: treasuryAddress,
            owner: treasuryOwner,
            mint,
            tokenProgram,
            decimals: mintData.decimals,
            balance,
            maxChannelDeposit: policyData.readBigUInt64LE(72),
            expiresAt: policyData.readBigInt64LE(80),
            active: policyData[88] === 1,
            paused,
            vendors
          };
        })
      );

      results.sort((a, b) =>
        a.address.toBase58().localeCompare(b.address.toBase58())
      );

      setPolicies(results);

      if (
        !results.some(p => p.address.toBase58() === selectedTreasury)
      ) {
        setSelectedTreasury(results[0]?.address.toBase58() ?? "");
        setSelectedVendor("");
      }

      if (results.length === 0) {
        setNotice(
          "No treasury policy has been found for this wallet. Ask a treasury owner to authorize your public key."
        );
      } else {
        setNotice("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [agent, connection, selectedTreasury]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPolicies();
    }, 0);

    return () => clearTimeout(timer);
  }, [loadPolicies]);

  const createSettlementVoucher = async () => {
    if (!agent || !opened) return;

    setSigningVoucher(true);
    setError("");
    setNotice("");

    try {
      const cumulativeAmount = parseUnits(
        settlementAmount,
        opened.decimals
      );
      const channelDeposit = BigInt(opened.depositBaseUnits);

      if (cumulativeAmount <= 0n) {
        throw new Error("Settlement amount must be greater than zero.");
      }
      if (cumulativeAmount > channelDeposit) {
        throw new Error("Settlement cannot exceed the channel deposit.");
      }

      const expiryMinutes = Number(voucherExpiryMinutes.trim());
      if (
        !Number.isSafeInteger(expiryMinutes) ||
        expiryMinutes < 1 ||
        expiryMinutes > 10_080
      ) {
        throw new Error("Voucher expiry must be between 1 minute and 7 days.");
      }

      // Payment Channels V1:
      // magic(2) || channel(32) || cumulative amount(u64 LE) ||
      // expires_at(i64 LE).
      const message = Buffer.alloc(50);
      message[0] = 0x56;
      message[1] = 0x01;
      new PublicKey(opened.address).toBuffer().copy(message, 2);
      message.writeBigUInt64LE(cumulativeAmount, 34);

      const expiresAt = BigInt(
        Math.floor(Date.now() / 1000) + expiryMinutes * 60
      );
      message.writeBigInt64LE(expiresAt, 42);

      await Haptics.impactAsync(
        Haptics.ImpactFeedbackStyle.Medium
      ).catch(() => {});

      // MWA returns the original 50-byte message followed by
      // its 64-byte Ed25519 signature.
      const walletResult = await signMessages(new Uint8Array(message));
      const signedBytes = Buffer.from(walletResult as Uint8Array);

      if (signedBytes.length !== 114) {
        throw new Error(
          `Wallet returned ${signedBytes.length} bytes; expected 114.`
        );
      }
      if (!signedBytes.subarray(0, 50).equals(message)) {
        throw new Error(
          "Wallet response did not preserve the original voucher message."
        );
      }

      const signature = signedBytes.subarray(50, 114);
      if (signature.every(byte => byte === 0)) {
        throw new Error("Wallet returned an empty signature.");
      }

      const document = {
        protocol: "quoranta.payment-channel.v1",
        channel: opened.address,
        treasury: opened.treasury,
        agent: agent.toBase58(),
        vendor: opened.vendor,
        mint: opened.mint,
        decimals: opened.decimals,
        cumulativeAmount: cumulativeAmount.toString(),
        displayAmount: formatUnits(cumulativeAmount, opened.decimals),
        expiresAt: expiresAt.toString(),
        voucherMessage: message.toString("base64"),
        signature: signature.toString("base64"),
        signedPayload: signedBytes.toString("base64")
      };

      const exportText = JSON.stringify(document, null, 2);

      setSignedVoucher({
        document: exportText,
        signatureBase64: signature.toString("base64"),
        cumulativeAmount: formatUnits(
          cumulativeAmount,
          opened.decimals
        ),
        expiresAt: expiresAt.toString()
      });

      // Only public transaction data and the signature are exported.
      await Share.share({
        title: "Quoranta settlement voucher",
        message: exportText
      });

      setNotice(
        "Voucher signed. The vendor can import the shared JSON to verify and settle this channel."
      );

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
    } finally {
      setSigningVoucher(false);
    }
  };

  const openChannel = async () => {
    if (!agent || !selectedPolicy || !selectedVendorOption) return;

    setOpening(true);
    setError("");
    setReview(false);
    setOpened(null);
    setSignedVoucher(null);

    try {
      const amount = parseUnits(deposit, selectedPolicy.decimals);

      if (amount <= 0n) {
        throw new Error("Channel deposit must be greater than zero.");
      }

      if (amount > selectedPolicy.maxChannelDeposit) {
        throw new Error("Requested deposit exceeds your agent policy cap.");
      }

      if (amount > selectedPolicy.balance) {
        throw new Error("Treasury has insufficient available token balance.");
      }

      if (!selectedPolicy.active || policyExpired(selectedPolicy)) {
        throw new Error("Your agent policy is inactive or expired.");
      }

      if (selectedPolicy.paused) {
        throw new Error("This treasury is paused and cannot open new channels.");
      }

      const vendor = selectedVendorOption.address;
      const treasury = selectedPolicy.address;
      const mint = selectedPolicy.mint;

      // The same agent wallet signs both agent and rent_payer accounts.
      // The treasury PDA remains the source of token collateral.
      const requestId = new Uint8Array(32);
      const saltBytes = new Uint8Array(8);

      if (!globalThis.crypto?.getRandomValues) {
        throw new Error("Secure random number generation is unavailable.");
      }

      globalThis.crypto.getRandomValues(requestId);
      globalThis.crypto.getRandomValues(saltBytes);

      if (requestId.every(byte => byte === 0)) {
        throw new Error("Failed to generate a valid request identifier.");
      }

      const salt = Buffer.from(saltBytes).readBigUInt64LE(0);
      const openSlot = BigInt(
        await connection.getSlot("confirmed")
      );

      const channel = derivePaymentChannel(
        treasury,
        vendor,
        mint,
        agent,
        salt,
        openSlot
      );

      const channelAta = getAssociatedTokenAddressSync(
        mint,
        channel,
        true,
        selectedPolicy.tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

      const treasuryAta = getAssociatedTokenAddressSync(
        mint,
        treasury,
        true,
        selectedPolicy.tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

      const requestReceipt = deriveRequestReceipt(
        treasury,
        agent,
        requestId
      );

      const wallet: any = {
        publicKey: agent,
        signTransaction,
        signAllTransactions: async (transactions: any[]) =>
          await signTransactions(transactions as any) as any[]
      };

      const provider = new AnchorProvider(
        connection,
        wallet,
        {
          commitment: "confirmed",
          preflightCommitment: "confirmed"
        }
      );

      const program = new Program(IDL as any, provider) as any;

      const instruction = await program.methods
        .openAgentChannel(
          Array.from(requestId),
          new BN(amount.toString()),
          3_600,
          new BN(salt.toString()),
          new BN(openSlot.toString())
        )
        .accounts({
          agent,
          treasury,
          agentPolicy: deriveAgentPolicy(treasury, agent),
          vendor,
          vendorPolicy: deriveVendorPolicy(treasury, vendor),
          rentPayer: agent,
          requestReceipt,
          mint,
          treasuryTokenAccount: treasuryAta,
          channel,
          channelTokenAccount: channelAta,
          tokenProgram: selectedPolicy.tokenProgram,
          systemProgram: SystemProgram.programId,
          rent: SYSVAR_RENT_PUBKEY,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          eventAuthority: deriveEventAuthority(),
          paymentChannelsProgram: PAYMENT_CHANNELS_PROGRAM_ID
        })
        .instruction();

      const blockhash = await connection.getLatestBlockhash("confirmed");

      const transaction = new Transaction({
        feePayer: agent,
        recentBlockhash: blockhash.blockhash
      }).add(instruction);

      await Haptics.impactAsync(
        Haptics.ImpactFeedbackStyle.Medium
      ).catch(() => {});

      const signed = await signTransaction(transaction);

      const signature = await connection.sendRawTransaction(
        (signed as Transaction).serialize(),
        {
          preflightCommitment: "confirmed",
          maxRetries: 3
        }
      );

      const confirmation = await connection.confirmTransaction(
        { signature, ...blockhash },
        "confirmed"
      );

      if (confirmation.value.err) {
        throw new Error(JSON.stringify(confirmation.value.err));
      }

      setOpened({
        address: channel.toBase58(),
        vendor: vendor.toBase58(),
        treasury: treasury.toBase58(),
        deposit: formatUnits(amount, selectedPolicy.decimals),
        depositBaseUnits: amount.toString(),
        mint: mint.toBase58(),
        decimals: selectedPolicy.decimals,
        signature
      });
      setSettlementAmount(formatUnits(amount, selectedPolicy.decimals));
      setVoucherExpiryMinutes("60");
      setSignedVoucher(null);

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});

      await loadPolicies();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
    } finally {
      setOpening(false);
    }
  };

  const eligible = policies.filter(
    p => p.active && !policyExpired(p) && !p.paused
  ).length;

  return (
    <SafeAreaView style={styles.screen}>
      <CosmicBackdrop />

      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={19} color={Q_COLORS.white} />
        </Pressable>

        <View style={styles.brand}>
          <QuorantaMark size={35} animated />
          <View>
            <Text style={styles.brandName}>QUORANTA</Text>
            <Text style={styles.brandSub}>AGENT WORKSPACE</Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            onPress={() => void loadPolicies()}
            style={styles.refreshButton}
            disabled={loading || opening}
            accessibilityRole="button"
            accessibilityLabel="Refresh treasury mandates"
          >
            {loading
              ? <ActivityIndicator size="small" color={Q_COLORS.green} />
              : <Ionicons name="refresh" size={18} color={Q_COLORS.green} />}
          </Pressable>
          <Pressable
            onPress={() => {
              void disconnect().catch(err =>
                setError(err instanceof Error ? err.message : String(err))
              );
            }}
            style={[
              styles.refreshButton,
              { width: "auto", paddingHorizontal: 10, flexDirection: "row", gap: 6 }
            ]}
            accessibilityRole="button"
            accessibilityLabel="Log out of agent wallet"
          >
            <Ionicons name="log-out-outline" size={16} color={Q_COLORS.white} />
            <Text style={{ color: Q_COLORS.white, fontSize: 10, fontWeight: "800" }}>
              LOG OUT
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.networkBar}>
        <View style={styles.networkDot} />
        <Text style={styles.networkText}>SOLANA · POLICY DISCOVERY</Text>
        <Text style={styles.networkMeta}>
          {agent ? shortAddress(agent.toBase58(), 5, 4) : "WALLET OFFLINE"}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.heroCopy}>
          <Text style={styles.eyebrow}>AUTONOMOUS SPENDING AUTHORITY</Text>
          <Text style={styles.headline}>
            Operate within{"\n"}
            <Text style={styles.violet}>your mandate.</Text>
          </Text>
          <Text style={styles.description}>
            Discover your treasury permissions, choose an approved vendor,
            and open a collateral-backed payment channel.
          </Text>
        </View>

        {!agent ? (
          <View style={styles.card}>
            <Ionicons name="wallet-outline" size={30} color={Q_COLORS.green} />
            <Text style={styles.cardTitle}>Connect your agent wallet</Text>
            <Text style={styles.body}>
              Connect the wallet that a treasury owner has authorized as an agent.
            </Text>
            <ActionButton
              title="Connect agent wallet"
              onPress={async () => {
                try {
                  await connect();
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            />
          </View>
        ) : (
          <>
            <View style={styles.summaryCard}>
              <LinearGradient
                colors={["rgba(153,69,255,0.2)", "rgba(20,241,149,0.07)"]}
                style={styles.summaryGlow}
              />
              <View style={styles.summaryTop}>
                <View>
                  <Text style={styles.summaryLabel}>YOUR ACTIVE MANDATES</Text>
                  <Text style={styles.summaryValue}>{eligible}</Text>
                </View>
                <View style={styles.summaryIcon}>
                  <Ionicons name="shield-checkmark-outline" size={25} color={Q_COLORS.green} />
                </View>
              </View>
              <Text style={styles.summaryFoot}>
                {policies.length} treasury polic{policies.length === 1 ? "y" : "ies"} discovered on-chain
              </Text>
            </View>

            {notice ? (
              <View style={styles.notice}>
                <Ionicons name="information-circle-outline" size={18} color={Q_COLORS.violetBright} />
                <Text style={styles.noticeText}>{notice}</Text>
              </View>
            ) : null}

            {policies.length > 0 && (
              <>
                <View style={styles.sectionHeading}>
                  <Text style={styles.sectionTitle}>Treasury mandates</Text>
                  <Text style={styles.sectionMeta}>{policies.length} FOUND</Text>
                </View>

                {policies.map(policy => {
                  const isSelected =
                    policy.address.toBase58() === selectedTreasury;
                  const expired = policyExpired(policy);
                  const usable = policy.active && !expired && !policy.paused;

                  return (
                    <Pressable
                      key={policy.address.toBase58()}
                      onPress={() => {
                        setSelectedTreasury(policy.address.toBase58());
                        setSelectedVendor("");
                        setReview(false);
                        setOpened(null);
                      }}
                      style={[
                        styles.policyCard,
                        isSelected && styles.policySelected
                      ]}
                    >
                      <View style={styles.policyHeader}>
                        <Text style={styles.policyAddress}>
                          {shortAddress(policy.address.toBase58(), 10, 8)}
                        </Text>
                        <View style={[
                          styles.statusPill,
                          { backgroundColor: usable ? "#15372F" : "#352025" }
                        ]}>
                          <View style={[
                            styles.statusDot,
                            { backgroundColor: usable ? Q_COLORS.green : Q_COLORS.red }
                          ]} />
                          <Text style={[
                            styles.statusText,
                            { color: usable ? Q_COLORS.green : Q_COLORS.red }
                          ]}>
                            {policy.paused ? "PAUSED" : expired ? "EXPIRED" : policy.active ? "ACTIVE" : "REVOKED"}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.policyOwner}>
                        OWNER · {shortAddress(policy.owner.toBase58())}
                      </Text>

                      <View style={styles.policyDetails}>
                        <View style={styles.policyMetric}>
                          <Text style={styles.metricLabel}>CHANNEL CAP</Text>
                          <Text style={styles.metricValue}>
                            {formatUnits(policy.maxChannelDeposit, policy.decimals)}
                          </Text>
                        </View>
                        <View style={styles.policyMetric}>
                          <Text style={styles.metricLabel}>TREASURY BALANCE</Text>
                          <Text style={styles.metricValue}>
                            {formatUnits(policy.balance, policy.decimals)}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.policyExpiry}>
                        Expires {new Date(Number(policy.expiresAt) * 1000).toLocaleString()}
                      </Text>
                      <Text style={styles.policyMint}>
                        MINT · {shortAddress(policy.mint.toBase58(), 7, 5)}
                      </Text>
                    </Pressable>
                  );
                })}
              </>
            )}

            {selectedPolicy ? (
              <>
                <View style={styles.sectionHeading}>
                  <Text style={styles.sectionTitle}>Open a payment channel</Text>
                  <Text style={styles.sectionMeta}>AGENT SIGNED</Text>
                </View>

                <View style={styles.card}>
                  <Text style={styles.fieldLabel}>APPROVED VENDOR</Text>

                  {activeVendors.length === 0 ? (
                    <View style={styles.emptyVendors}>
                      <Ionicons name="storefront-outline" size={23} color={Q_COLORS.dim} />
                      <Text style={styles.body}>
                        No active vendors are allowlisted for this treasury.
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.vendorList}>
                      {activeVendors.map(vendor => {
                        const address = vendor.address.toBase58();
                        const selected = address === selectedVendor;

                        return (
                          <Pressable
                            key={address}
                            onPress={() => {
                              setSelectedVendor(address);
                              setReview(false);
                            }}
                            style={[
                              styles.vendorOption,
                              selected && styles.vendorSelected
                            ]}
                          >
                            <Ionicons
                              name={selected ? "radio-button-on" : "radio-button-off"}
                              size={18}
                              color={selected ? Q_COLORS.green : Q_COLORS.dim}
                            />
                            <Text style={styles.vendorAddress}>
                              {shortAddress(address, 9, 8)}
                            </Text>
                            {selected ? (
                              <Text style={styles.selectedLabel}>SELECTED</Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  <Text style={styles.fieldLabel}>CHANNEL DEPOSIT</Text>
                  <View style={styles.amountInputWrap}>
                    <TextInput
                      value={deposit}
                      onChangeText={value => {
                        setDeposit(value);
                        setReview(false);
                      }}
                      placeholder="1.00"
                      placeholderTextColor={Q_COLORS.dim}
                      keyboardType="decimal-pad"
                      accessibilityLabel="Channel deposit amount"
                      style={styles.amountInput}
                    />
                    <Text style={styles.amountUnit}>
                      {shortAddress(selectedPolicy.mint.toBase58(), 4, 4)}
                    </Text>
                  </View>

                  <View style={styles.limitBox}>
                    <DetailRow
                      label="MAXIMUM AUTHORIZED DEPOSIT"
                      value={formatUnits(
                        selectedPolicy.maxChannelDeposit,
                        selectedPolicy.decimals
                      )}
                    />
                    <DetailRow
                      label="TREASURY AVAILABLE BALANCE"
                      value={formatUnits(
                        selectedPolicy.balance,
                        selectedPolicy.decimals
                      )}
                    />
                    <DetailRow
                      label="CHANNEL GRACE PERIOD"
                      value="1 hour"
                    />
                  </View>

                  <Text style={styles.rentNote}>
                    Your agent wallet pays the SOL transaction fee and account-creation rent.
                    The treasury PDA supplies the token collateral.
                  </Text>

                  {selectedPolicy.paused || !selectedPolicy.active ||
                    policyExpired(selectedPolicy) ? (
                    <Text style={styles.blockedText}>
                      This mandate cannot currently open new channels.
                    </Text>
                  ) : null}

                  {!review ? (
                    <ActionButton
                      title="Review channel request"
                      disabled={
                        opening ||
                        !selectedVendorOption ||
                        !selectedPolicy.active ||
                        selectedPolicy.paused ||
                        policyExpired(selectedPolicy)
                      }
                      onPress={() => {
                        try {
                          const amount = parseUnits(
                            deposit,
                            selectedPolicy.decimals
                          );

                          if (amount <= 0n) {
                            throw new Error("Deposit must be greater than zero.");
                          }
                          if (amount > selectedPolicy.maxChannelDeposit) {
                            throw new Error("Deposit exceeds your agent policy cap.");
                          }
                          if (amount > selectedPolicy.balance) {
                            throw new Error("Treasury balance is insufficient.");
                          }
                          if (!selectedVendorOption) {
                            throw new Error("Select an approved vendor.");
                          }

                          setError("");
                          setReview(true);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : String(err));
                        }
                      }}
                    />
                  ) : (
                    <View style={styles.reviewBox}>
                      <Text style={styles.reviewEyebrow}>CONFIRM CHANNEL REQUEST</Text>
                      <Text style={styles.reviewTitle}>
                        {deposit} token units to{" "}
                        {shortAddress(selectedVendor, 7, 5)}
                      </Text>
                      <Text style={styles.body}>
                        The treasury will move the requested collateral into a
                        Payment Channels escrow account. Your wallet will be asked
                        to sign the transaction.
                      </Text>

                      <ActionButton
                        title={opening ? "Opening channel…" : "Sign and open channel"}
                        loading={opening}
                        onPress={() => void openChannel()}
                      />

                      <Pressable
                        onPress={() => setReview(false)}
                        style={styles.cancelButton}
                      >
                        <Text style={styles.cancelText}>Cancel review</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              </>
            ) : null}
          </>
        )}

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" color={Q_COLORS.red} size={18} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {opened ? (
          <View style={styles.successCard}>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark" size={26} color={Q_COLORS.green} />
            </View>
            <Text style={styles.successEyebrow}>CHANNEL OPENED ON SOLANA</Text>
            <Text style={styles.successTitle}>Collateral secured</Text>
            <Text style={styles.body}>
              Your payment channel has been created and the requested collateral
              has been deposited into escrow.
            </Text>

            <DetailRow label="DEPOSIT" value={opened.deposit} />
            <DetailRow label="VENDOR" value={shortAddress(opened.vendor)} />

            <Text style={styles.fieldLabel}>CHANNEL ADDRESS</Text>
            <Text selectable style={styles.selectableAddress}>
              {opened.address}
            </Text>

            <Text style={styles.fieldLabel}>TRANSACTION SIGNATURE</Text>
            <Text selectable style={styles.selectableAddress}>
              {opened.signature}
            </Text>

            <View
              style={{
                marginTop: 18,
                padding: 16,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: Q_COLORS.border,
                backgroundColor: Q_COLORS.surface
              }}
            >
              <Text style={styles.fieldLabel}>
                AGENT-SIGNED SETTLEMENT VOUCHER
              </Text>
              <Text style={styles.body}>
                Authorize the cumulative amount the vendor may settle against
                this channel. Your connected agent wallet must approve the
                signature.
              </Text>

              <Text style={[styles.fieldLabel, { marginTop: 14 }]}>
                CUMULATIVE SETTLEMENT AMOUNT
              </Text>
              <View style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  marginTop: 7,
                  paddingHorizontal: 14,
                  paddingVertical: 5,
                  borderWidth: 1,
                  borderColor: Q_COLORS.border,
                  borderRadius: 14,
                  backgroundColor: Q_COLORS.surface
                }}>
                <TextInput
                  value={settlementAmount}
                  onChangeText={value => {
                    setSettlementAmount(value);
                    setSignedVoucher(null);
                  }}
                  placeholder="0.00"
                  placeholderTextColor={Q_COLORS.dim}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Cumulative settlement amount"
                  style={styles.amountInput}
                />
                <Text style={styles.amountUnit}>
                  {shortAddress(opened.mint, 4, 4)}
                </Text>
              </View>

              <Text style={[styles.fieldLabel, { marginTop: 12 }]}>
                VOUCHER VALIDITY (MINUTES)
              </Text>
              <TextInput
                value={voucherExpiryMinutes}
                onChangeText={value => {
                  setVoucherExpiryMinutes(value);
                  setSignedVoucher(null);
                }}
                placeholder="60"
                placeholderTextColor={Q_COLORS.dim}
                keyboardType="number-pad"
                accessibilityLabel="Voucher validity in minutes"
                style={[styles.amountInput, { marginTop: 7 }]}
              />

              <Text style={[styles.rentNote, { marginTop: 10 }]}>
                Maximum: {opened.deposit}. The voucher expires automatically
                and can only settle this channel.
              </Text>

              <Pressable
                disabled={signingVoucher}
                onPress={() => void createSettlementVoucher()}
                style={[
                  styles.newRequestButton,
                  signingVoucher && { opacity: 0.6 }
                ]}
              >
                {signingVoucher ? (
                  <ActivityIndicator color={Q_COLORS.green} />
                ) : (
                  <Text style={styles.newRequestText}>
                    Sign and share settlement voucher
                  </Text>
                )}
              </Pressable>

              {signedVoucher ? (
                <View style={{ marginTop: 14, gap: 8 }}>
                  <Text style={styles.successEyebrow}>
                    VOUCHER SIGNED BY AGENT
                  </Text>
                  <DetailRow
                    label="AUTHORIZED SETTLEMENT"
                    value={signedVoucher.cumulativeAmount}
                  />
                  <Text style={styles.fieldLabel}>
                    ED25519 SIGNATURE (BASE64)
                  </Text>
                  <Text selectable style={styles.selectableAddress}>
                    {signedVoucher.signatureBase64}
                  </Text>
                  <Pressable
                    onPress={() => void Share.share({
                      title: "Quoranta settlement voucher",
                      message: signedVoucher.document
                    })}
                    style={styles.newRequestButton}
                  >
                    <Text style={styles.newRequestText}>
                      Share voucher again
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            <Pressable
              onPress={() => {
                setOpened(null);
                setSignedVoucher(null);
                setReview(false);
                setDeposit("1");
                void loadPolicies();
              }}
              style={styles.newRequestButton}
            >
              <Text style={styles.newRequestText}>Open another channel</Text>
            </Pressable>
          </View>
        ) : null}

        <ProcurementIntelligence />

        <View style={styles.securityFooter}>
          <Ionicons name="lock-closed-outline" size={15} color={Q_COLORS.green} />
          <Text style={styles.securityText}>
            Wallet-signed authorization · On-chain policy enforcement · Shared collateral
          </Text>
        </View>
      </ScrollView>

      {opening ? (
        <View style={styles.processingOverlay}>
          <View style={styles.processingCard}>
            <ActivityIndicator size="large" color={Q_COLORS.green} />
            <Text style={styles.processingTitle}>Opening payment channel</Text>
            <Text style={styles.processingText}>
              Waiting for wallet approval and Solana confirmation.
            </Text>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function ActionButton({
  title,
  onPress,
  disabled = false,
  loading = false
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionOuter,
        (disabled || loading) && { opacity: 0.45 },
        pressed && !disabled && { transform: [{ scale: 0.985 }] }
      ]}
    >
      <LinearGradient
        colors={[Q_COLORS.violetBright, Q_COLORS.violet, "#54258B"]}
        style={styles.actionButton}
      >
        {loading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Text style={styles.actionText}>{title}</Text>
        )}
        {!loading ? (
          <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        ) : null}
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Q_COLORS.background
  },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  backButton: {
    width: 39,
    height: 39,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    alignItems: "center",
    justifyContent: "center"
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9
  },
  brandName: {
    color: Q_COLORS.white,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 2
  },
  brandSub: {
    color: Q_COLORS.muted,
    fontSize: 7,
    letterSpacing: 1.3,
    marginTop: 3
  },
  refreshButton: {
    width: 39,
    height: 39,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    alignItems: "center",
    justifyContent: "center"
  },
  networkBar: {
    marginHorizontal: 20,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: Q_COLORS.border,
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  networkDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Q_COLORS.green
  },
  networkText: {
    color: Q_COLORS.muted,
    fontSize: 8,
    letterSpacing: 1,
    fontWeight: "800",
    flex: 1
  },
  networkMeta: {
    color: Q_COLORS.green,
    fontSize: 8,
    fontWeight: "800"
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 42,
    gap: 17
  },
  heroCopy: {
    gap: 12
  },
  eyebrow: {
    color: Q_COLORS.green,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.7
  },
  headline: {
    color: Q_COLORS.white,
    fontSize: 36,
    lineHeight: 41,
    fontWeight: "900",
    letterSpacing: -1.3
  },
  violet: {
    color: Q_COLORS.violetBright
  },
  description: {
    color: Q_COLORS.muted,
    fontSize: 12,
    lineHeight: 19,
    maxWidth: 340
  },
  summaryCard: {
    position: "relative",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#493263",
    borderRadius: 19,
    backgroundColor: Q_COLORS.surface,
    padding: 18
  },
  summaryGlow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 100
  },
  summaryTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  summaryLabel: {
    color: Q_COLORS.muted,
    fontSize: 8,
    letterSpacing: 1.3,
    fontWeight: "900"
  },
  summaryValue: {
    color: Q_COLORS.white,
    fontSize: 34,
    fontWeight: "900",
    marginTop: 7
  },
  summaryIcon: {
    width: 47,
    height: 47,
    borderRadius: 15,
    backgroundColor: Q_COLORS.greenDark,
    alignItems: "center",
    justifyContent: "center"
  },
  summaryFoot: {
    color: Q_COLORS.muted,
    fontSize: 9,
    marginTop: 11
  },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    padding: 13,
    backgroundColor: "#211936",
    borderWidth: 1,
    borderColor: "#493263",
    borderRadius: 13
  },
  noticeText: {
    flex: 1,
    color: Q_COLORS.muted,
    fontSize: 10,
    lineHeight: 16
  },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 3
  },
  sectionTitle: {
    color: Q_COLORS.white,
    fontSize: 14,
    fontWeight: "900"
  },
  sectionMeta: {
    color: Q_COLORS.dim,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1
  },
  policyCard: {
    padding: 15,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.surface,
    gap: 12
  },
  policySelected: {
    borderColor: Q_COLORS.violetBright,
    backgroundColor: "#171326"
  },
  policyHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8
  },
  policyAddress: {
    color: Q_COLORS.white,
    fontSize: 11,
    fontWeight: "900"
  },
  statusPill: {
    borderRadius: 20,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5
  },
  statusDot: {
    height: 6,
    width: 6,
    borderRadius: 4
  },
  statusText: {
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.7
  },
  policyOwner: {
    color: Q_COLORS.dim,
    fontSize: 8,
    letterSpacing: 0.7
  },
  policyDetails: {
    flexDirection: "row",
    gap: 12
  },
  policyMetric: {
    flex: 1,
    padding: 10,
    borderRadius: 11,
    backgroundColor: Q_COLORS.background
  },
  metricLabel: {
    color: Q_COLORS.dim,
    fontSize: 7,
    fontWeight: "900",
    letterSpacing: 0.7
  },
  metricValue: {
    color: Q_COLORS.white,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 7
  },
  policyExpiry: {
    color: Q_COLORS.muted,
    fontSize: 9
  },
  policyMint: {
    color: Q_COLORS.dim,
    fontSize: 8,
    letterSpacing: 0.6
  },
  card: {
    padding: 17,
    borderRadius: 18,
    backgroundColor: Q_COLORS.surface,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    gap: 13
  },
  cardTitle: {
    color: Q_COLORS.white,
    fontSize: 16,
    fontWeight: "900"
  },
  body: {
    color: Q_COLORS.muted,
    fontSize: 10,
    lineHeight: 17
  },
  fieldLabel: {
    color: Q_COLORS.muted,
    fontSize: 8,
    letterSpacing: 1,
    fontWeight: "900",
    marginTop: 5
  },
  vendorList: {
    gap: 7
  },
  vendorOption: {
    minHeight: 46,
    borderRadius: 11,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.background,
    flexDirection: "row",
    alignItems: "center",
    gap: 9
  },
  vendorSelected: {
    borderColor: Q_COLORS.green,
    backgroundColor: "#10261F"
  },
  vendorAddress: {
    flex: 1,
    color: Q_COLORS.white,
    fontSize: 10,
    fontWeight: "700"
  },
  selectedLabel: {
    color: Q_COLORS.green,
    fontSize: 7,
    fontWeight: "900"
  },
  emptyVendors: {
    minHeight: 90,
    padding: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    borderRadius: 12,
    backgroundColor: Q_COLORS.background
  },
  amountInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.background,
    paddingHorizontal: 13
  },
  amountInput: {
    flex: 1,
    minHeight: 48,
    color: Q_COLORS.white,
    fontSize: 17,
    fontWeight: "800"
  },
  amountUnit: {
    color: Q_COLORS.green,
    fontSize: 9,
    fontWeight: "900"
  },
  limitBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: Q_COLORS.background,
    gap: 11
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  detailLabel: {
    color: Q_COLORS.dim,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 0.7
  },
  detailValue: {
    color: Q_COLORS.white,
    fontSize: 10,
    fontWeight: "800",
    textAlign: "right"
  },
  rentNote: {
    color: Q_COLORS.muted,
    fontSize: 9,
    lineHeight: 15
  },
  blockedText: {
    color: Q_COLORS.red,
    fontSize: 10,
    lineHeight: 16
  },
  actionOuter: {
    borderRadius: 13,
    overflow: "hidden"
  },
  actionButton: {
    minHeight: 49,
    borderRadius: 13,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  actionText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "900"
  },
  reviewBox: {
    padding: 13,
    borderRadius: 13,
    backgroundColor: "#211936",
    borderWidth: 1,
    borderColor: "#493263",
    gap: 11
  },
  reviewEyebrow: {
    color: Q_COLORS.violetBright,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1
  },
  reviewTitle: {
    color: Q_COLORS.white,
    fontSize: 13,
    fontWeight: "900",
    lineHeight: 20
  },
  cancelButton: {
    alignItems: "center",
    paddingVertical: 9
  },
  cancelText: {
    color: Q_COLORS.muted,
    fontSize: 10,
    fontWeight: "800"
  },
  errorBox: {
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#633544",
    backgroundColor: "#321F23",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9
  },
  errorText: {
    flex: 1,
    color: "#FF9AAD",
    fontSize: 10,
    lineHeight: 16
  },
  successCard: {
    padding: 18,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: "#28674E",
    backgroundColor: "#10241D",
    gap: 13
  },
  successIcon: {
    width: 47,
    height: 47,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#15372F"
  },
  successEyebrow: {
    color: Q_COLORS.green,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.2
  },
  successTitle: {
    color: Q_COLORS.white,
    fontSize: 20,
    fontWeight: "900"
  },
  selectableAddress: {
    color: Q_COLORS.white,
    fontSize: 9,
    lineHeight: 15
  },
  newRequestButton: {
    minHeight: 43,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Q_COLORS.greenDark
  },
  newRequestText: {
    color: Q_COLORS.green,
    fontSize: 10,
    fontWeight: "900"
  },
  securityFooter: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    marginTop: 8
  },
  securityText: {
    color: Q_COLORS.dim,
    fontSize: 8,
    flex: 1,
    lineHeight: 13
  },
  processingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: 25,
    backgroundColor: "rgba(5,6,18,0.88)"
  },
  processingCard: {
    width: "100%",
    maxWidth: 340,
    padding: 25,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.surface,
    alignItems: "center",
    gap: 15
  },
  processingTitle: {
    color: Q_COLORS.white,
    fontSize: 16,
    fontWeight: "900"
  },
  processingText: {
    color: Q_COLORS.muted,
    fontSize: 10,
    lineHeight: 16,
    textAlign: "center"
  }
});
