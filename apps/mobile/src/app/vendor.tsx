import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useQuorantaWallet } from "../wallet/wallet-context";
import { Buffer } from "buffer";

import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint
} from "@solana/spl-token";

import {
  Ed25519Program,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  Transaction,
  TransactionInstruction
} from "@solana/web3.js";

import {
  CosmicBackdrop,
  QuorantaMark,
  Q_COLORS
} from "../components/QuorantaVisuals";

const PAYMENT_CHANNELS_PROGRAM_ID = new PublicKey(
  "CHNLxYvVA28MJP9PrFuDXccuoGXAx7jBacfLEkahyGsX"
);

const QUORANTA_PROGRAM_ID = new PublicKey(
  "FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aarg"
);

const TREASURY_ACCOUNT_SIZE = 138;
const TREASURY_ACCOUNT_DISCRIMINATOR = Buffer.from([238, 239, 123, 238, 89, 1, 168, 253]);

const PROTOCOL_TREASURY_OWNER = new PublicKey(
  "Cs2zdfUNonRdRGsiZUQQLdTxzxVvJZmgiX2mpLYKuEqP"
);

const CHANNEL_SIZE = 256;
const CHANNEL_VERSION = 1;
const CHANNEL_DISCRIMINATOR = 1;

const OFFSET = {
  status: 3,
  salt: 4,
  deposit: 12,
  settled: 20,
  payoutWatermark: 28,
  closureStartedAt: 36,
  payerWithdrawnAt: 44,
  gracePeriod: 52,
  payer: 88,
  payee: 120,
  authorizedSigner: 152,
  mint: 184,
  rentPayer: 216,
  openSlot: 248
} as const;

type ChannelStatus = 0 | 1 | 2 | 3;

type Channel = {
  address: PublicKey;
  status: ChannelStatus;
  salt: bigint;
  openSlot: bigint;
  deposit: bigint;
  settled: bigint;
  payoutWatermark: bigint;
  closureStartedAt: bigint;
  payerWithdrawnAt: bigint;
  gracePeriod: number;
  payer: PublicKey;
  payee: PublicKey;
  authorizedSigner: PublicKey;
  mint: PublicKey;
  rentPayer: PublicKey;
  decimals: number;
  tokenProgram: PublicKey;
};

type ParsedVoucher = {
  agent: PublicKey;
  amount: bigint;
  expiresAt: bigint;
  message: Buffer;
  signature: Buffer;
};

type PaymentReceipt = {
  signature: string;
  channel: string;
  paid: string;
  refunded: string;
  vendorBalance: string;
  treasuryBalance: string;
};

function readKey(data: Buffer, offset: number): PublicKey {
  return new PublicKey(data.subarray(offset, offset + 32));
}

function formatUnits(amount: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = amount / base;
  const fraction = (amount % base)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");

  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function shortAddress(value: PublicKey | string): string {
  const text = typeof value === "string" ? value : value.toBase58();
  return `${text.slice(0, 6)}...${text.slice(-5)}`;
}

function statusLabel(status: ChannelStatus): string {
  switch (status) {
    case 0: return "OPEN";
    case 1: return "SEALED";
    case 2: return "CLOSING";
    case 3: return "DISTRIBUTED";
  }
}

function deriveEventAuthority(): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("event_authority")],
    PAYMENT_CHANNELS_PROGRAM_ID
  )[0];
}

function parseChannel(address: PublicKey, raw: Buffer): Omit<
  Channel,
  "decimals" | "tokenProgram"
> | null {
  try {
    if (raw.length !== CHANNEL_SIZE) return null;
    if (raw[0] !== CHANNEL_DISCRIMINATOR) return null;
    if (raw[1] !== CHANNEL_VERSION) return null;

    const status = raw[OFFSET.status];
    if (status > 3) return null;

    const payer = readKey(raw, OFFSET.payer);
    const payee = readKey(raw, OFFSET.payee);
    const mint = readKey(raw, OFFSET.mint);
    const authorizedSigner = readKey(raw, OFFSET.authorizedSigner);

    const salt = raw.readBigUInt64LE(OFFSET.salt);
    const openSlot = raw.readBigUInt64LE(OFFSET.openSlot);

    // Independently re-derive the Payment Channels PDA.
    const [expectedAddress, expectedBump] =
      PublicKey.findProgramAddressSync(
        [
          Buffer.from("channel"),
          payer.toBuffer(),
          payee.toBuffer(),
          mint.toBuffer(),
          authorizedSigner.toBuffer(),
          raw.subarray(OFFSET.salt, OFFSET.salt + 8),
          raw.subarray(OFFSET.openSlot, OFFSET.openSlot + 8)
        ],
        PAYMENT_CHANNELS_PROGRAM_ID
      );

    if (
      !expectedAddress.equals(address) ||
      raw[2] !== expectedBump
    ) return null;

    return {
      address,
      status: status as ChannelStatus,
      salt,
      openSlot,
      deposit: raw.readBigUInt64LE(OFFSET.deposit),
      settled: raw.readBigUInt64LE(OFFSET.settled),
      payoutWatermark: raw.readBigUInt64LE(OFFSET.payoutWatermark),
      closureStartedAt: raw.readBigInt64LE(OFFSET.closureStartedAt),
      payerWithdrawnAt: raw.readBigInt64LE(OFFSET.payerWithdrawnAt),
      gracePeriod: raw.readUInt32LE(OFFSET.gracePeriod),
      payer,
      payee,
      authorizedSigner,
      mint,
      rentPayer: readKey(raw, OFFSET.rentPayer)
    };
  } catch {
    return null;
  }
}

function decodeBase64(value: unknown, expectedLength: number, field: string): Buffer {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  ) {
    throw new Error(`${field} is not valid base64.`);
  }

  const decoded = Buffer.from(value, "base64");

  if (
    decoded.length !== expectedLength ||
    decoded.toString("base64") !== value
  ) {
    throw new Error(`${field} has an invalid encoded length.`);
  }

  return decoded;
}

function validateVoucher(
  text: string,
  channel: Channel,
  vendor: PublicKey
): ParsedVoucher {
  let document: any;

  try {
    document = JSON.parse(text);
  } catch {
    throw new Error("The imported voucher is not valid JSON.");
  }

  if (
    !document ||
    document.protocol !== "quoranta.payment-channel.v1"
  ) {
    throw new Error("Unsupported Quoranta voucher format.");
  }

  const message = decodeBase64(
    document.voucherMessage,
    50,
    "Voucher message"
  );

  const signature = decodeBase64(
    document.signature,
    64,
    "Voucher signature"
  );

  const signedPayload = decodeBase64(
    document.signedPayload,
    114,
    "Signed payload"
  );

  if (!signedPayload.subarray(0, 50).equals(message)) {
    throw new Error("Signed payload does not contain the supplied voucher message.");
  }

  if (!signedPayload.subarray(50, 114).equals(signature)) {
    throw new Error("Signed payload does not contain the supplied signature.");
  }

  if (message[0] !== 0x56 || message[1] !== 0x01) {
    throw new Error("Invalid Payment Channels voucher version.");
  }

  if (!message.subarray(2, 34).equals(channel.address.toBuffer())) {
    throw new Error("Voucher belongs to a different payment channel.");
  }

  const agent = new PublicKey(document.agent);
  const documentVendor = new PublicKey(document.vendor);
  const documentTreasury = new PublicKey(document.treasury);
  const documentMint = new PublicKey(document.mint);

  if (!agent.equals(channel.authorizedSigner)) {
    throw new Error("Voucher agent does not match the channel's authorized signer.");
  }

  if (!documentVendor.equals(vendor) || !channel.payee.equals(vendor)) {
    throw new Error("This payment channel is not addressed to your wallet.");
  }

  if (!documentTreasury.equals(channel.payer)) {
    throw new Error("Voucher treasury does not match the channel payer.");
  }

  if (!documentMint.equals(channel.mint)) {
    throw new Error("Voucher mint does not match the channel mint.");
  }

  if (Number(document.decimals) !== channel.decimals) {
    throw new Error("Voucher token decimals do not match the on-chain mint.");
  }

  const amount = message.readBigUInt64LE(34);
  const expiresAt = message.readBigInt64LE(42);

  if (String(document.cumulativeAmount) !== amount.toString()) {
    throw new Error("Voucher amount metadata does not match its signed message.");
  }

  if (String(document.expiresAt) !== expiresAt.toString()) {
    throw new Error("Voucher expiry metadata does not match its signed message.");
  }

  if (amount <= channel.settled) {
    throw new Error("Voucher amount must exceed the channel's existing settlement watermark.");
  }

  if (amount > channel.deposit) {
    throw new Error("Voucher amount exceeds the original channel deposit.");
  }

  if (channel.payoutWatermark > channel.settled) {
    throw new Error("Channel settlement accounting is inconsistent.");
  }

  const now = BigInt(Math.floor(Date.now() / 1000));

  if (expiresAt !== 0n && now >= expiresAt) {
    throw new Error("This settlement voucher has expired.");
  }

  if (expiresAt < 0n) {
    throw new Error("Voucher expiry is invalid.");
  }

  if (channel.status !== 0 && channel.status !== 2) {
    throw new Error("This channel is not eligible for a new voucher settlement.");
  }

  if (channel.status === 2) {
    const closeDeadline =
      channel.closureStartedAt + BigInt(channel.gracePeriod);

    if (now >= closeDeadline) {
      throw new Error("The channel's cooperative settlement window has ended.");
    }
  }

  return { agent, amount, expiresAt, message, signature };
}

async function getTokenProgram(
  connection: any,
  mint: PublicKey
): Promise<{ tokenProgram: PublicKey; decimals: number }> {
  const info = await connection.getAccountInfo(mint, "confirmed");

  if (!info) {
    throw new Error(`Mint account ${shortAddress(mint)} does not exist.`);
  }

  let tokenProgram: PublicKey;

  if (info.owner.equals(TOKEN_PROGRAM_ID)) {
    tokenProgram = TOKEN_PROGRAM_ID;
  } else if (info.owner.equals(TOKEN_2022_PROGRAM_ID)) {
    tokenProgram = TOKEN_2022_PROGRAM_ID;
  } else {
    throw new Error("Channel mint is not owned by a supported SPL Token program.");
  }

  const mintInfo = await getMint(
    connection,
    mint,
    "confirmed",
    tokenProgram
  );

  return { tokenProgram, decimals: mintInfo.decimals };
}

async function isVerifiedQuorantaTreasury(
  connection: any,
  treasuryAddress: PublicKey,
  channelMint: PublicKey,
  expectedTokenProgram: PublicKey
): Promise<boolean> {
  const info = await connection.getAccountInfo(
    treasuryAddress,
    "confirmed"
  );

  if (
    !info ||
    !info.owner.equals(QUORANTA_PROGRAM_ID)
  ) {
    return false;
  }

  const data = Buffer.from(info.data);

  if (
    data.length !== TREASURY_ACCOUNT_SIZE ||
    !data.subarray(0, 8).equals(TREASURY_ACCOUNT_DISCRIMINATOR)
  ) {
    return false;
  }

  // Anchor Treasury account data:
  // discriminator[0..8]
  // owner[8..40]
  // treasury_id[40..72]
  // mint[72..104]
  // token_program[104..136]
  // paused[136]
  // bump[137]
  const treasuryOwner = new PublicKey(data.subarray(8, 40));
  const treasuryId = data.subarray(40, 72);
  const treasuryMint = new PublicKey(data.subarray(72, 104));
  const treasuryTokenProgram = new PublicKey(data.subarray(104, 136));
  const paused = data[136];
  const storedBump = data[137];

  if (paused > 1) return false;

  const [expectedAddress, expectedBump] =
    PublicKey.findProgramAddressSync(
      [
        Buffer.from("treasury"),
        treasuryOwner.toBuffer(),
        treasuryId
      ],
      QUORANTA_PROGRAM_ID
    );

  return (
    expectedAddress.equals(treasuryAddress) &&
    storedBump === expectedBump &&
    treasuryMint.equals(channelMint) &&
    treasuryTokenProgram.equals(expectedTokenProgram)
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
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        (disabled || loading) && styles.buttonDisabled,
        pressed && !disabled && !loading && { opacity: 0.82 }
      ]}
    >
      {loading ? (
        <ActivityIndicator color="#07110D" />
      ) : (
        <Text style={styles.buttonText}>{title}</Text>
      )}
    </Pressable>
  );
}

export default function VendorWorkspace() {
  const router = useRouter();

  const {
    account,
    connect,
    disconnect,
    connection,
    signTransaction
  } = useQuorantaWallet();

  const vendor = account?.publicKey ?? null;

  const [channels, setChannels] = useState<Channel[]>([]);
  const [selectedAddress, setSelectedAddress] = useState("");
  const [voucherText, setVoucherText] = useState("");
  const [validatedVoucher, setValidatedVoucher] = useState<ParsedVoucher | null>(null);

  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);

  const selectedChannel = useMemo(
    () => channels.find(c => c.address.toBase58() === selectedAddress) ?? null,
    [channels, selectedAddress]
  );

  const refreshChannels = useCallback(async () => {
    if (!vendor) {
      setChannels([]);
      return;
    }

    setLoading(true);
    setError("");
    setNotice("");

    try {
      const results = await connection.getProgramAccounts(
        PAYMENT_CHANNELS_PROGRAM_ID,
        {
          commitment: "confirmed",
          filters: [
            { dataSize: CHANNEL_SIZE },
            {
              memcmp: {
                offset: OFFSET.payee,
                bytes: vendor.toBase58()
              }
            }
          ]
        }
      );

      const discovered: Channel[] = [];

      for (const result of results) {
        if (!result.account.owner.equals(PAYMENT_CHANNELS_PROGRAM_ID)) {
          continue;
        }

        const parsed = parseChannel(result.pubkey, result.account.data);

        if (!parsed || !parsed.payee.equals(vendor)) {
          continue;
        }

        try {
          const mintInfo = await getTokenProgram(connection, parsed.mint);

          const verifiedTreasury = await isVerifiedQuorantaTreasury(
            connection,
            parsed.payer,
            parsed.mint,
            mintInfo.tokenProgram
          );

          if (!verifiedTreasury) continue;

          discovered.push({
            ...parsed,
            decimals: mintInfo.decimals,
            tokenProgram: mintInfo.tokenProgram
          });
        } catch {
          // Ignore unsupported or malformed mint accounts.
        }
      }

      discovered.sort((a, b) => {
        const rank = (status: ChannelStatus) =>
          status === 0 ? 0 : status === 2 ? 1 : status === 1 ? 2 : 3;

        return rank(a.status) - rank(b.status);
      });

      setChannels(discovered);

      setSelectedAddress(current => {
        if (discovered.some(c => c.address.toBase58() === current)) {
          return current;
        }
        return discovered[0]?.address.toBase58() ?? "";
      });

      if (discovered.length === 0) {
        setNotice("No payment channels have been opened for this vendor wallet yet.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connection, vendor]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshChannels();
    }, 0);

    return () => clearTimeout(timer);
  }, [refreshChannels]);

  const handleConnect = async () => {
    setConnecting(true);
    setError("");

    try {
      await connect();
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  };

  const validateImportedVoucher = () => {
    setError("");
    setNotice("");
    setReceipt(null);
    setValidatedVoucher(null);

    if (!vendor || !selectedChannel) {
      setError("Connect a vendor wallet and select a payment channel.");
      return;
    }

    try {
      const parsed = validateVoucher(
        voucherText,
        selectedChannel,
        vendor
      );

      setValidatedVoucher(parsed);
      setNotice(
        `Voucher verified against the channel. Authorized cumulative settlement: ${formatUnits(
          parsed.amount,
          selectedChannel.decimals
        )}.`
      );

      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const completePayment = async () => {
    if (!vendor || !selectedChannel) return;

    setProcessing(true);
    setError("");
    setNotice("");
    setReceipt(null);

    try {
      // Re-read the channel immediately before transaction construction.
      const liveAccount = await connection.getAccountInfo(
        selectedChannel.address,
        "confirmed"
      );

      if (
        !liveAccount ||
        !liveAccount.owner.equals(PAYMENT_CHANNELS_PROGRAM_ID)
      ) {
        throw new Error("Payment channel no longer exists or is not owned by Payment Channels.");
      }

      const parsed = parseChannel(
        selectedChannel.address,
        Buffer.from(liveAccount.data)
      );

      if (!parsed) {
        throw new Error("Live payment channel failed account and PDA validation.");
      }

      if (!parsed.payee.equals(vendor)) {
        throw new Error("Connected wallet is not the channel payee.");
      }

      if (!parsed.mint.equals(selectedChannel.mint)) {
        throw new Error("Channel mint changed after discovery.");
      }

      const fresh: Channel = {
        ...parsed,
        decimals: selectedChannel.decimals,
        tokenProgram: selectedChannel.tokenProgram
      };

      const treasuryStillValid = await isVerifiedQuorantaTreasury(
        connection,
        fresh.payer,
        fresh.mint,
        fresh.tokenProgram
      );

      if (!treasuryStillValid) {
        throw new Error(
          "The channel payer is not a valid Quoranta treasury for this mint."
        );
      }

      if (fresh.payoutWatermark > fresh.settled) {
        throw new Error("Channel payout watermark exceeds the settled amount.");
      }

      let voucher: ParsedVoucher | null = null;
      let targetSettled: bigint;

      const instructionList: TransactionInstruction[] = [];

      if (fresh.status === 0 || fresh.status === 2) {
        voucher = validateVoucher(voucherText, fresh, vendor);
        targetSettled = voucher.amount;
      } else if (fresh.status === 1) {
        // A previously sealed channel can still be distributed.
        targetSettled = fresh.settled;
      } else {
        throw new Error("Channel has already been distributed or is no longer active.");
      }

      const amountToDistribute = targetSettled - fresh.payoutWatermark;

      if (amountToDistribute <= 0n) {
        throw new Error("There are no newly settled funds to distribute.");
      }

      const mintInfo = await getTokenProgram(connection, fresh.mint);

      if (
        !mintInfo.tokenProgram.equals(fresh.tokenProgram) ||
        mintInfo.decimals !== fresh.decimals
      ) {
        throw new Error("Mint program or decimal information changed.");
      }

      const tokenProgram = fresh.tokenProgram;

      const channelTokenAccount = getAssociatedTokenAddressSync(
        fresh.mint,
        fresh.address,
        true,
        tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

      const payerTokenAccount = getAssociatedTokenAddressSync(
        fresh.mint,
        fresh.payer,
        true,
        tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

      const vendorTokenAccount = getAssociatedTokenAddressSync(
        fresh.mint,
        vendor,
        true,
        tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

      const protocolTreasuryTokenAccount = getAssociatedTokenAddressSync(
        fresh.mint,
        PROTOCOL_TREASURY_OWNER,
        true,
        tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

      // Validate the actual escrow before requesting wallet approval.
      const escrow = await getAccount(
        connection,
        channelTokenAccount,
        "confirmed",
        tokenProgram
      );

      if (
        !escrow.owner.equals(fresh.address) ||
        !escrow.mint.equals(fresh.mint)
      ) {
        throw new Error("Channel escrow token account failed owner or mint validation.");
      }

      if (escrow.amount < amountToDistribute) {
        throw new Error("Escrow balance is lower than the amount to distribute.");
      }

      // The vendor funds any missing destination ATAs.
      // They are inserted BEFORE Ed25519 verification so that the
      // Ed25519 instruction remains immediately before settleAndSeal.
      instructionList.push(
        createAssociatedTokenAccountIdempotentInstruction(
          vendor,
          payerTokenAccount,
          fresh.payer,
          fresh.mint,
          tokenProgram,
          ASSOCIATED_TOKEN_PROGRAM_ID
        ),
        createAssociatedTokenAccountIdempotentInstruction(
          vendor,
          vendorTokenAccount,
          vendor,
          fresh.mint,
          tokenProgram,
          ASSOCIATED_TOKEN_PROGRAM_ID
        ),
        createAssociatedTokenAccountIdempotentInstruction(
          vendor,
          protocolTreasuryTokenAccount,
          PROTOCOL_TREASURY_OWNER,
          fresh.mint,
          tokenProgram,
          ASSOCIATED_TOKEN_PROGRAM_ID
        )
      );

      if (voucher) {
        // Native Ed25519 verification must be immediately before
        // Payment Channels settleAndSeal.
        instructionList.push(
          Ed25519Program.createInstructionWithPublicKey({
            publicKey: fresh.authorizedSigner.toBuffer(),
            message: voucher.message,
            signature: voucher.signature
          })
        );

        instructionList.push(
          new TransactionInstruction({
            programId: PAYMENT_CHANNELS_PROGRAM_ID,
            keys: [
              {
                pubkey: vendor,
                isSigner: true,
                isWritable: false
              },
              {
                pubkey: fresh.address,
                isSigner: false,
                isWritable: true
              },
              {
                pubkey: SYSVAR_INSTRUCTIONS_PUBKEY,
                isSigner: false,
                isWritable: false
              }
            ],
            data: Buffer.from([4, 1])
          })
        );
      }

      // Payment Channels distribute:
      // discriminator 7 || recipient count 0 (u32 LE).
      // Quoranta commits to an empty distribution recipient list,
      // so the vendor receives the implicit 100% remainder.
      const distributeInstruction = new TransactionInstruction({
        programId: PAYMENT_CHANNELS_PROGRAM_ID,
        keys: [
          { pubkey: fresh.address, isSigner: false, isWritable: true },
          { pubkey: fresh.payer, isSigner: false, isWritable: true },
          { pubkey: fresh.rentPayer, isSigner: false, isWritable: true },
          { pubkey: channelTokenAccount, isSigner: false, isWritable: true },
          { pubkey: payerTokenAccount, isSigner: false, isWritable: true },
          { pubkey: vendorTokenAccount, isSigner: false, isWritable: true },
          { pubkey: protocolTreasuryTokenAccount, isSigner: false, isWritable: true },
          { pubkey: fresh.mint, isSigner: false, isWritable: false },
          { pubkey: tokenProgram, isSigner: false, isWritable: false },
          { pubkey: deriveEventAuthority(), isSigner: false, isWritable: false },
          { pubkey: PAYMENT_CHANNELS_PROGRAM_ID, isSigner: false, isWritable: false }
        ],
        data: Buffer.from([7, 0, 0, 0, 0])
      });

      instructionList.push(distributeInstruction);

      const latestBlockhash = await connection.getLatestBlockhash("confirmed");

      const transaction = new Transaction({
        feePayer: vendor,
        recentBlockhash: latestBlockhash.blockhash
      }).add(...instructionList);

      await Haptics.impactAsync(
        Haptics.ImpactFeedbackStyle.Medium
      ).catch(() => {});

      // The connected vendor wallet signs the complete transaction.
      const signed = await signTransaction(transaction);

      const signature = await connection.sendRawTransaction(
        (signed as Transaction).serialize(),
        {
          preflightCommitment: "confirmed",
          maxRetries: 3
        }
      );

      const confirmation = await connection.confirmTransaction(
        { signature, ...latestBlockhash },
        "confirmed"
      );

      if (confirmation.value.err) {
        throw new Error(JSON.stringify(confirmation.value.err));
      }

      const [vendorBalance, treasuryBalance] = await Promise.all([
        getAccount(connection, vendorTokenAccount, "confirmed", tokenProgram),
        getAccount(connection, payerTokenAccount, "confirmed", tokenProgram)
      ]);

      const refund = fresh.payerWithdrawnAt === 0n
        ? fresh.deposit - targetSettled
        : 0n;

      setReceipt({
        signature,
        channel: fresh.address.toBase58(),
        paid: formatUnits(amountToDistribute, fresh.decimals),
        refunded: formatUnits(refund, fresh.decimals),
        vendorBalance: formatUnits(vendorBalance.amount, fresh.decimals),
        treasuryBalance: formatUnits(treasuryBalance.amount, fresh.decimals)
      });

      setVoucherText("");
      setValidatedVoucher(null);
      setNotice("Payment distribution confirmed on Solana.");

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success
      ).catch(() => {});

      await refreshChannels();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));

      await Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Error
      ).catch(() => {});
    } finally {
      setProcessing(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <CosmicBackdrop />

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.brand}>
            <QuorantaMark size={39} animated />
            <View>
              <Text style={styles.brandName}>QUORANTA</Text>
              <Text style={styles.brandSub}>VENDOR WORKSPACE</Text>
            </View>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pressable
              onPress={() => router.back()}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={20} color={Q_COLORS.white} />
            </Pressable>
            <Pressable
              onPress={() => {
                void disconnect().catch(err =>
                  setError(err instanceof Error ? err.message : String(err))
                );
              }}
              style={[
                styles.backButton,
                { width: "auto", paddingHorizontal: 10, flexDirection: "row", gap: 6 }
              ]}
              accessibilityRole="button"
              accessibilityLabel="Log out of vendor wallet"
            >
              <Ionicons name="log-out-outline" size={16} color={Q_COLORS.white} />
              <Text style={{ color: Q_COLORS.white, fontSize: 10, fontWeight: "800" }}>
                LOG OUT
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.hero}>
          <Text style={styles.eyebrow}>MERCHANT SETTLEMENT</Text>
          <Text style={styles.headline}>
            Receive with{"\n"}
            <Text style={styles.headlineAccent}>proof.</Text>
          </Text>
          <Text style={styles.subtitle}>
            Discover channels addressed to your wallet, validate agent
            authorization and settle directly to your token account.
          </Text>
        </View>

        <View style={styles.walletCard}>
          <View style={styles.walletCardTop}>
            <View>
              <Text style={styles.fieldLabel}>CONNECTED VENDOR</Text>
              <Text style={styles.walletAddress}>
                {vendor ? shortAddress(vendor) : "Wallet not connected"}
              </Text>
            </View>

            <View
              style={[
                styles.walletIndicator,
                { backgroundColor: vendor ? Q_COLORS.green : Q_COLORS.dim }
              ]}
            />
          </View>

          {vendor ? (
            <ActionButton
              title="Refresh incoming channels"
              onPress={() => void refreshChannels()}
              loading={loading}
              disabled={processing}
            />
          ) : (
            <ActionButton
              title="Connect vendor wallet"
              onPress={() => void handleConnect()}
              loading={connecting}
            />
          )}
        </View>

        {vendor ? (
          <>
            <View style={styles.sectionHeading}>
              <View>
                <Text style={styles.eyebrow}>INCOMING PAYMENTS</Text>
                <Text style={styles.sectionTitle}>
                  Your channels
                </Text>
              </View>
              <Text style={styles.count}>
                {channels.length.toString().padStart(2, "0")}
              </Text>
            </View>

            {loading && channels.length === 0 ? (
              <View style={styles.emptyCard}>
                <ActivityIndicator color={Q_COLORS.green} size="large" />
                <Text style={styles.muted}>Discovering your channels…</Text>
              </View>
            ) : channels.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="file-tray-outline"
                  size={32}
                  color={Q_COLORS.dim}
                />
                <Text style={styles.cardTitle}>No incoming channels</Text>
                <Text style={styles.muted}>
                  When an authorized agent opens a payment channel addressed
                  to this wallet, it will appear here.
                </Text>
              </View>
            ) : (
              <View style={styles.channelList}>
                {channels.map(channel => {
                  const selected =
                    channel.address.toBase58() === selectedAddress;

                  return (
                    <Pressable
                      key={channel.address.toBase58()}
                      onPress={() => {
                        setSelectedAddress(channel.address.toBase58());
                        setVoucherText("");
                        setValidatedVoucher(null);
                        setReceipt(null);
                        setError("");
                        setNotice("");
                      }}
                      accessibilityRole="button"
                      style={[
                        styles.channelCard,
                        selected && styles.channelSelected
                      ]}
                    >
                      <View style={styles.channelCardTop}>
                        <View style={styles.channelIcon}>
                          <Ionicons
                            name="git-network-outline"
                            size={21}
                            color={Q_COLORS.green}
                          />
                        </View>

                        <View style={{ flex: 1 }}>
                          <Text style={styles.channelAddress}>
                            {shortAddress(channel.address)}
                          </Text>
                          <Text style={styles.channelMeta}>
                            {shortAddress(channel.mint)} ·{" "}
                            {formatUnits(channel.deposit, channel.decimals)}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.statusDot,
                            {
                              backgroundColor:
                                channel.status === 3
                                  ? Q_COLORS.dim
                                  : channel.status === 1
                                    ? Q_COLORS.violet
                                    : Q_COLORS.green
                            }
                          ]}
                        />
                      </View>

                      <View style={styles.channelCardBottom}>
                        <Text style={styles.channelMeta}>
                          Settled {formatUnits(channel.settled, channel.decimals)}
                        </Text>
                        <Text style={styles.channelStatus}>
                          {statusLabel(channel.status)}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>
        ) : null}

        {selectedChannel && vendor ? (
          <View style={styles.detailCard}>
            <Text style={styles.eyebrow}>CHANNEL VERIFICATION</Text>
            <Text style={styles.cardTitle}>Payment details</Text>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>CHANNEL</Text>
              <Text selectable style={styles.detailValue}>
                {shortAddress(selectedChannel.address)}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>TREASURY PAYER</Text>
              <Text selectable style={styles.detailValue}>
                {shortAddress(selectedChannel.payer)}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>AUTHORIZED AGENT</Text>
              <Text selectable style={styles.detailValue}>
                {shortAddress(selectedChannel.authorizedSigner)}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>TOKEN DEPOSIT</Text>
              <Text style={styles.detailValue}>
                {formatUnits(selectedChannel.deposit, selectedChannel.decimals)}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>SETTLED WATERMARK</Text>
              <Text style={styles.detailValue}>
                {formatUnits(selectedChannel.settled, selectedChannel.decimals)}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>ALREADY DISTRIBUTED</Text>
              <Text style={styles.detailValue}>
                {formatUnits(
                  selectedChannel.payoutWatermark,
                  selectedChannel.decimals
                )}
              </Text>
            </View>

            {selectedChannel.status === 0 ||
            selectedChannel.status === 2 ? (
              <>
                <Text style={[styles.fieldLabel, { marginTop: 20 }]}>
                  IMPORT AGENT VOUCHER (JSON)
                </Text>
                <Text style={styles.muted}>
                  Paste the complete JSON shared by the authorized agent.
                  The message and signature are checked against the live channel.
                </Text>

                <TextInput
                  value={voucherText}
                  onChangeText={value => {
                    setVoucherText(value);
                    setValidatedVoucher(null);
                    setReceipt(null);
                  }}
                  multiline
                  textAlignVertical="top"
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  placeholder="Paste the Quoranta signed voucher JSON here…"
                  placeholderTextColor={Q_COLORS.dim}
                  style={styles.voucherInput}
                  accessibilityLabel="Import agent-signed voucher JSON"
                />

                <ActionButton
                  title="Verify agent voucher"
                  onPress={validateImportedVoucher}
                  disabled={!voucherText.trim() || processing}
                />

                {validatedVoucher ? (
                  <View style={styles.verifiedCard}>
                    <View style={styles.verifiedHeading}>
                      <Ionicons
                        name="shield-checkmark"
                        size={20}
                        color={Q_COLORS.green}
                      />
                      <Text style={styles.verifiedTitle}>
                        VOUCHER STRUCTURE VERIFIED
                      </Text>
                    </View>

                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>
                        CUMULATIVE SETTLEMENT
                      </Text>
                      <Text style={styles.detailValue}>
                        {formatUnits(
                          validatedVoucher.amount,
                          selectedChannel.decimals
                        )}
                      </Text>
                    </View>

                    <Text style={styles.muted}>
                      Cryptographic authorization is enforced by the Solana
                      Ed25519 verification precompile during settlement.
                    </Text>

                    <ActionButton
                      title="Approve, seal and pay"
                      onPress={() => void completePayment()}
                      loading={processing}
                      disabled={processing}
                    />
                  </View>
                ) : null}
              </>
            ) : selectedChannel.status === 1 ? (
              <View style={styles.verifiedCard}>
                <Text style={styles.verifiedTitle}>
                  CHANNEL ALREADY SEALED
                </Text>
                <Text style={styles.muted}>
                  No new voucher is required. Any newly settled amount can
                  now be distributed.
                </Text>

                <ActionButton
                  title="Distribute sealed payment"
                  onPress={() => void completePayment()}
                  loading={processing}
                  disabled={
                    processing ||
                    selectedChannel.settled <= selectedChannel.payoutWatermark
                  }
                />
              </View>
            ) : (
              <View style={styles.emptyCard}>
                <Text style={styles.cardTitle}>Already distributed</Text>
                <Text style={styles.muted}>
                  This channel has reached its distributed terminal state.
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {notice ? (
          <View style={styles.noticeCard}>
            <Ionicons
              name="information-circle-outline"
              size={19}
              color={Q_COLORS.green}
            />
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorCard}>
            <Ionicons
              name="alert-circle-outline"
              size={20}
              color={Q_COLORS.red}
            />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {receipt ? (
          <View style={styles.receiptCard}>
            <View style={styles.receiptIcon}>
              <Ionicons
                name="checkmark"
                color={Q_COLORS.green}
                size={27}
              />
            </View>

            <Text style={styles.eyebrow}>SOLANA TRANSACTION CONFIRMED</Text>
            <Text style={styles.receiptTitle}>Payment distributed.</Text>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>VENDOR PAYOUT</Text>
              <Text style={styles.receiptAmount}>{receipt.paid}</Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>TREASURY REFUND</Text>
              <Text style={styles.detailValue}>{receipt.refunded}</Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>VENDOR TOKEN BALANCE</Text>
              <Text style={styles.detailValue}>{receipt.vendorBalance}</Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>TREASURY TOKEN BALANCE</Text>
              <Text style={styles.detailValue}>{receipt.treasuryBalance}</Text>
            </View>

            <Text style={styles.fieldLabel}>TRANSACTION SIGNATURE</Text>
            <Text selectable style={styles.signature}>
              {receipt.signature}
            </Text>

            <Text style={styles.fieldLabel}>CHANNEL</Text>
            <Text selectable style={styles.signature}>
              {receipt.channel}
            </Text>
          </View>
        ) : null}

        <View style={styles.footer}>
          <Ionicons
            name="lock-closed-outline"
            size={15}
            color={Q_COLORS.green}
          />
          <Text style={styles.footerText}>
            Vendor wallet authorization · Agent-signed vouchers · On-chain settlement
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Q_COLORS.background
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 48,
    gap: 19
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  brand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11
  },
  brandName: {
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 2.5,
    color: Q_COLORS.white
  },
  brandSub: {
    color: Q_COLORS.muted,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginTop: 3
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Q_COLORS.surface,
    borderWidth: 1,
    borderColor: Q_COLORS.border
  },
  hero: {
    paddingTop: 10,
    gap: 8
  },
  eyebrow: {
    color: Q_COLORS.green,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 2
  },
  headline: {
    fontSize: 43,
    lineHeight: 48,
    letterSpacing: -2,
    fontWeight: "900",
    color: Q_COLORS.white
  },
  headlineAccent: {
    color: Q_COLORS.green
  },
  subtitle: {
    color: Q_COLORS.muted,
    fontSize: 13,
    lineHeight: 21,
    maxWidth: 430
  },
  walletCard: {
    padding: 17,
    borderRadius: 21,
    gap: 16,
    backgroundColor: Q_COLORS.surface,
    borderWidth: 1,
    borderColor: Q_COLORS.border
  },
  walletCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between"
  },
  fieldLabel: {
    color: Q_COLORS.dim,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5
  },
  walletAddress: {
    marginTop: 6,
    color: Q_COLORS.white,
    fontSize: 16,
    fontWeight: "800"
  },
  walletIndicator: {
    width: 10,
    height: 10,
    borderRadius: 8
  },
  button: {
    minHeight: 49,
    borderRadius: 14,
    paddingHorizontal: 17,
    paddingVertical: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Q_COLORS.green
  },
  buttonDisabled: {
    opacity: 0.45
  },
  buttonText: {
    color: "#07110D",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.3
  },
  sectionHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  sectionTitle: {
    color: Q_COLORS.white,
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.6,
    marginTop: 4
  },
  count: {
    color: Q_COLORS.green,
    fontSize: 20,
    fontWeight: "900"
  },
  channelList: {
    gap: 10
  },
  channelCard: {
    borderRadius: 18,
    padding: 15,
    gap: 13,
    backgroundColor: Q_COLORS.surface,
    borderWidth: 1,
    borderColor: Q_COLORS.border
  },
  channelSelected: {
    borderColor: Q_COLORS.green
  },
  channelCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12
  },
  channelIcon: {
    width: 41,
    height: 41,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Q_COLORS.surface2
  },
  channelAddress: {
    color: Q_COLORS.white,
    fontWeight: "900",
    fontSize: 13
  },
  channelMeta: {
    color: Q_COLORS.muted,
    fontSize: 10,
    marginTop: 5
  },
  statusDot: {
    width: 9,
    height: 9,
    borderRadius: 8
  },
  channelCardBottom: {
    borderTopWidth: 1,
    borderTopColor: Q_COLORS.border,
    paddingTop: 11,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center"
  },
  channelStatus: {
    color: Q_COLORS.green,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1
  },
  detailCard: {
    padding: 18,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.surface,
    gap: 13
  },
  cardTitle: {
    color: Q_COLORS.white,
    fontSize: 19,
    fontWeight: "900"
  },
  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12
  },
  detailLabel: {
    color: Q_COLORS.muted,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.9,
    flexShrink: 1
  },
  detailValue: {
    color: Q_COLORS.white,
    fontSize: 11,
    fontWeight: "800",
    textAlign: "right",
    flexShrink: 1
  },
  muted: {
    color: Q_COLORS.muted,
    fontSize: 12,
    lineHeight: 19
  },
  voucherInput: {
    minHeight: 160,
    maxHeight: 270,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.background,
    color: Q_COLORS.white,
    padding: 13,
    fontSize: 11,
    lineHeight: 17
  },
  verifiedCard: {
    marginTop: 5,
    padding: 14,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.surface2,
    borderRadius: 16,
    gap: 13
  },
  verifiedHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9
  },
  verifiedTitle: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.2,
    color: Q_COLORS.green
  },
  emptyCard: {
    padding: 25,
    borderRadius: 19,
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: Q_COLORS.border,
    backgroundColor: Q_COLORS.surface
  },
  noticeCard: {
    flexDirection: "row",
    gap: 10,
    padding: 14,
    borderRadius: 15,
    backgroundColor: Q_COLORS.surface2,
    borderWidth: 1,
    borderColor: Q_COLORS.border
  },
  noticeText: {
    flex: 1,
    color: Q_COLORS.white,
    fontSize: 11,
    lineHeight: 18
  },
  errorCard: {
    flexDirection: "row",
    gap: 10,
    padding: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Q_COLORS.red,
    backgroundColor: Q_COLORS.surface
  },
  errorText: {
    flex: 1,
    color: Q_COLORS.red,
    fontSize: 11,
    lineHeight: 18
  },
  receiptCard: {
    padding: 19,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: Q_COLORS.green,
    backgroundColor: Q_COLORS.surface,
    gap: 15
  },
  receiptIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Q_COLORS.surface2
  },
  receiptTitle: {
    color: Q_COLORS.white,
    fontSize: 25,
    fontWeight: "900",
    letterSpacing: -0.8
  },
  receiptAmount: {
    color: Q_COLORS.green,
    fontSize: 15,
    fontWeight: "900"
  },
  signature: {
    color: Q_COLORS.white,
    fontSize: 10,
    lineHeight: 16
  },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    paddingTop: 5
  },
  footerText: {
    color: Q_COLORS.dim,
    fontSize: 9,
    textAlign: "center",
    flexShrink: 1
  }
});
