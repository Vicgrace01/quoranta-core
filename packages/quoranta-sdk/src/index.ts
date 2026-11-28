import {
  AnchorProvider,
  Program,
} from "@anchor-lang/core";
import type { Idl } from "@anchor-lang/core";

import BN from "bn.js";
import {
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign as signEd25519,
  verify as verifyEd25519,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  Connection,
  Ed25519Program,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";

import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";

export const QUORANTA_PROGRAM_ID = new PublicKey(
  "FDzTkSUmjAkAnwxXJZ6kTfkE2mrDHdHZjPao9Q7aargK"
);

export const PAYMENT_CHANNELS_PROGRAM_ID = new PublicKey(
  "CHNLxYvVA28MJP9PrFuDXccuoGXAx7jBacfLEkahyGsX"
);

// Production mainnet Payment Channels treasury owner.
// Surfpool is mainnet-backed, so do not use the upstream local-test sentinel.
export const PAYMENT_CHANNELS_TREASURY_OWNER = new PublicKey(
  "Cs2zdfUNonRdRGsiZUQQLdTxzxVvJZmgiX2mpLYKuEqP"
);

const SEEDS = {
  treasury: Buffer.from("treasury"),
  agent: Buffer.from("agent"),
  vendor: Buffer.from("vendor"),
  request: Buffer.from("request"),
  channel: Buffer.from("channel"),
  eventAuthority: Buffer.from("event_authority"),
};

export function deriveTreasury(
  owner: PublicKey,
  treasuryId: Uint8Array
): PublicKey {
  if (treasuryId.length !== 32) {
    throw new Error("treasuryId must contain exactly 32 bytes");
  }

  return PublicKey.findProgramAddressSync(
    [SEEDS.treasury, owner.toBuffer(), Buffer.from(treasuryId)],
    QUORANTA_PROGRAM_ID
  )[0];
}

export function deriveAgentPolicy(
  treasury: PublicKey,
  agent: PublicKey
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [SEEDS.agent, treasury.toBuffer(), agent.toBuffer()],
    QUORANTA_PROGRAM_ID
  )[0];
}

export function deriveVendorPolicy(
  treasury: PublicKey,
  vendor: PublicKey
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [SEEDS.vendor, treasury.toBuffer(), vendor.toBuffer()],
    QUORANTA_PROGRAM_ID
  )[0];
}

export function deriveRequestReceipt(
  treasury: PublicKey,
  agent: PublicKey,
  requestId: Uint8Array
): PublicKey {
  if (requestId.length !== 32) {
    throw new Error("requestId must contain exactly 32 bytes");
  }

  return PublicKey.findProgramAddressSync(
    [
      SEEDS.request,
      treasury.toBuffer(),
      agent.toBuffer(),
      Buffer.from(requestId),
    ],
    QUORANTA_PROGRAM_ID
  )[0];
}

export function derivePaymentChannel(
  treasury: PublicKey,
  vendor: PublicKey,
  mint: PublicKey,
  agent: PublicKey,
  salt: bigint,
  openSlot: bigint
): PublicKey {
  const saltBytes = Buffer.alloc(8);
  saltBytes.writeBigUInt64LE(salt);

  const slotBytes = Buffer.alloc(8);
  slotBytes.writeBigUInt64LE(openSlot);

  return PublicKey.findProgramAddressSync(
    [
      SEEDS.channel,
      treasury.toBuffer(),
      vendor.toBuffer(),
      mint.toBuffer(),
      agent.toBuffer(),
      saltBytes,
      slotBytes,
    ],
    PAYMENT_CHANNELS_PROGRAM_ID
  )[0];
}

export function deriveEventAuthority(): PublicKey {
  return PublicKey.findProgramAddressSync(
    [SEEDS.eventAuthority],
    PAYMENT_CHANNELS_PROGRAM_ID
  )[0];
}

export interface QuorantaClientOptions {
  connection: Connection;
  owner: Keypair;
  mint: PublicKey;
  treasuryId: Uint8Array;
  tokenProgramId?: PublicKey;
}

export interface OpenChannelOptions {
  agent: Keypair;
  vendor: PublicKey;
  deposit: bigint;
  gracePeriod?: number;
  requestId?: Uint8Array;
  salt?: bigint;
}

export interface OpenChannelResult {
  signature: string;
  channel: PublicKey;
  channelTokenAccount: PublicKey;
  requestReceipt: PublicKey;
  requestId: Uint8Array;
  salt: bigint;
  openSlot: bigint;
  deposit: bigint;
}

export interface SettleAndSealOptions {
  openedChannel: OpenChannelResult;
  agent: Keypair;
  payee: Keypair;
  cumulativeAmount: bigint;
  expiresAt?: bigint;
}

export interface DistributeSealedChannelResult {
  signature: string;
  payeeTokenAccount: PublicKey;
  protocolTreasuryTokenAccount: PublicKey;
}

function makeWallet(owner: Keypair): any {
  return {
    publicKey: owner.publicKey,
    payer: owner,

    signTransaction: async (transaction: any) => {
      if (typeof transaction.partialSign === "function") {
        transaction.partialSign(owner);
      } else {
        transaction.sign([owner]);
      }
      return transaction;
    },

    signAllTransactions: async (transactions: any[]) => {
      return transactions.map((transaction) => {
        if (typeof transaction.partialSign === "function") {
          transaction.partialSign(owner);
        } else {
          transaction.sign([owner]);
        }
        return transaction;
      });
    },
  };
}

export class QuorantaClient {
  readonly connection: Connection;
  readonly owner: Keypair;
  readonly mint: PublicKey;
  readonly treasuryId: Uint8Array;
  readonly treasury: PublicKey;
  readonly treasuryTokenAccount: PublicKey;
  readonly tokenProgramId: PublicKey;
  readonly program: Program<Idl>;

  private readonly methods: any;

  constructor(options: QuorantaClientOptions) {
    this.connection = options.connection;
    this.owner = options.owner;
    this.mint = options.mint;
    this.treasuryId = Uint8Array.from(options.treasuryId);

    if (this.treasuryId.length !== 32) {
      throw new Error("treasuryId must contain exactly 32 bytes");
    }

    this.tokenProgramId =
      options.tokenProgramId ?? TOKEN_2022_PROGRAM_ID;

    this.treasury = deriveTreasury(
      this.owner.publicKey,
      this.treasuryId
    );

    this.treasuryTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      this.treasury,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const idlPath = resolve(
      process.cwd(),
      "target/idl/quoranta_controller.json"
    );

    const idl = JSON.parse(
      readFileSync(idlPath, "utf8")
    ) as Idl;

    const provider = new AnchorProvider(
      this.connection,
      makeWallet(this.owner),
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      }
    );

    this.program = new Program(idl, provider);
    this.methods = this.program.methods as any;
  }

  async initializeTreasury(): Promise<string> {
    return this.methods
      .initializeTreasury(Array.from(this.treasuryId))
      .accounts({
        owner: this.owner.publicKey,
        treasury: this.treasury,
        mint: this.mint,
        tokenProgram: this.tokenProgramId,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }

  async ensureTreasuryTokenAccount(): Promise<string> {
    const instruction =
      createAssociatedTokenAccountIdempotentInstruction(
        this.owner.publicKey,
        this.treasuryTokenAccount,
        this.treasury,
        this.mint,
        this.tokenProgramId,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

    return sendAndConfirmTransaction(
      this.connection,
      new Transaction().add(instruction),
      [this.owner],
      { commitment: "confirmed" }
    );
  }

  async registerAgent(
    agent: PublicKey,
    maxChannelDeposit: bigint,
    expiresAt: bigint
  ): Promise<string> {
    const agentPolicy = deriveAgentPolicy(this.treasury, agent);

    return this.methods
      .registerAgent(
        new BN(maxChannelDeposit.toString()),
        new BN(expiresAt.toString())
      )
      .accounts({
        owner: this.owner.publicKey,
        treasury: this.treasury,
        agent,
        agentPolicy,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }

  async setAgentPolicy(
    agent: PublicKey,
    active: boolean,
    maxChannelDeposit: bigint,
    expiresAt: bigint
  ): Promise<string> {
    const agentPolicy = deriveAgentPolicy(this.treasury, agent);

    return this.methods
      .setAgentPolicy(
        active,
        new BN(maxChannelDeposit.toString()),
        new BN(expiresAt.toString())
      )
      .accounts({
        owner: this.owner.publicKey,
        treasury: this.treasury,
        agent,
        agentPolicy,
      })
      .rpc();
  }

  async allowVendor(vendor: PublicKey): Promise<string> {
    const vendorPolicy = deriveVendorPolicy(this.treasury, vendor);

    return this.methods
      .allowVendor()
      .accounts({
        owner: this.owner.publicKey,
        treasury: this.treasury,
        vendor,
        vendorPolicy,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }

  async setVendorStatus(
    vendor: PublicKey,
    active: boolean
  ): Promise<string> {
    const vendorPolicy = deriveVendorPolicy(this.treasury, vendor);

    return this.methods
      .setVendorStatus(active)
      .accounts({
        owner: this.owner.publicKey,
        treasury: this.treasury,
        vendor,
        vendorPolicy,
      })
      .rpc();
  }

  async setTreasuryPaused(paused: boolean): Promise<string> {
    return this.methods
      .setTreasuryPaused(paused)
      .accounts({
        owner: this.owner.publicKey,
        treasury: this.treasury,
      })
      .rpc();
  }

  async openChannel(
    options: OpenChannelOptions
  ): Promise<OpenChannelResult> {
    const {
      agent,
      vendor,
      deposit,
      gracePeriod = 3_600,
    } = options;

    if (deposit <= 0n) {
      throw new Error("Channel deposit must be positive");
    }

    const requestId = Uint8Array.from(
      options.requestId ?? randomBytes(32)
    );

    if (
      requestId.length !== 32 ||
      requestId.every((byte) => byte === 0)
    ) {
      throw new Error("Request ID must be a nonzero 32-byte value");
    }

    const saltBytes = randomBytes(8);
    const salt =
      options.salt ??
      Buffer.from(saltBytes).readBigUInt64LE(0);

    const openSlot = BigInt(
      await this.connection.getSlot("confirmed")
    );

    const channel = derivePaymentChannel(
      this.treasury,
      vendor,
      this.mint,
      agent.publicKey,
      salt,
      openSlot
    );

    const channelTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      channel,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const agentPolicy = deriveAgentPolicy(
      this.treasury,
      agent.publicKey
    );

    const vendorPolicy = deriveVendorPolicy(
      this.treasury,
      vendor
    );

    const requestReceipt = deriveRequestReceipt(
      this.treasury,
      agent.publicKey,
      requestId
    );

    const signature = await this.methods
      .openAgentChannel(
        Array.from(requestId),
        new BN(deposit.toString()),
        gracePeriod,
        new BN(salt.toString()),
        new BN(openSlot.toString())
      )
      .accounts({
        agent: agent.publicKey,
        treasury: this.treasury,
        agentPolicy,
        vendor,
        vendorPolicy,
        rentPayer: this.owner.publicKey,
        requestReceipt,
        mint: this.mint,
        treasuryTokenAccount: this.treasuryTokenAccount,
        channel,
        channelTokenAccount,
        tokenProgram: this.tokenProgramId,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        eventAuthority: deriveEventAuthority(),
        paymentChannelsProgram: PAYMENT_CHANNELS_PROGRAM_ID,
      })
      .signers([agent])
      .rpc();

    return {
      signature,
      channel,
      channelTokenAccount,
      requestReceipt,
      requestId,
      salt,
      openSlot,
      deposit,
    };
  }

  async settleAndSealChannel(
    options: SettleAndSealOptions
  ): Promise<string> {
    const {
      openedChannel,
      agent,
      payee,
      cumulativeAmount,
    } = options;

    if (
      cumulativeAmount <= 0n ||
      cumulativeAmount > openedChannel.deposit
    ) {
      throw new Error(
        "Cumulative settlement must be positive and cannot exceed the channel deposit"
      );
    }

    const expiresAt =
      options.expiresAt ??
      BigInt(Math.floor(Date.now() / 1000) + 3_600);

    if (
      expiresAt !== 0n &&
      expiresAt <= BigInt(Math.floor(Date.now() / 1000))
    ) {
      throw new Error("Voucher expiry must be in the future");
    }

    // Payment Channels V1 voucher:
    // magic(2) || channel(32) || cumulative_amount(u64 LE) || expires_at(i64 LE)
    const voucher = Buffer.alloc(50);
    voucher[0] = 0x56;
    voucher[1] = 0x01;
    openedChannel.channel.toBuffer().copy(voucher, 2);
    voucher.writeBigUInt64LE(cumulativeAmount, 34);
    voucher.writeBigInt64LE(expiresAt, 42);

    // Convert the 32-byte Ed25519 seed in the Solana Keypair into PKCS8.
    const seed = Buffer.from(agent.secretKey.subarray(0, 32));
    const privateKey = createPrivateKey({
      key: Buffer.concat([
        Buffer.from("302e020100300506032b657004220420", "hex"),
        seed,
      ]),
      format: "der",
      type: "pkcs8",
    });

    // Confirm that the signing seed belongs to the advertised agent key.
    const publicDer = Buffer.from(
      createPublicKey(privateKey).export({
        format: "der",
        type: "spki",
      })
    );

    const derivedPublicKey = publicDer.subarray(publicDer.length - 32);

    if (!derivedPublicKey.equals(agent.publicKey.toBuffer())) {
      throw new Error("Agent private key does not match its public key");
    }

    const signature = signEd25519(null, voucher, privateKey);

    if (
      !verifyEd25519(
        null,
        voucher,
        createPublicKey(privateKey),
        signature
      )
    ) {
      throw new Error("Local Ed25519 voucher signature verification failed");
    }

    // The Ed25519 precompile must immediately precede settle_and_seal.
    const voucherInstruction =
      Ed25519Program.createInstructionWithPublicKey({
        publicKey: agent.publicKey.toBuffer(),
        message: voucher,
        signature: Buffer.from(signature),
      });

    const settleAndSealInstruction = new TransactionInstruction({
      programId: PAYMENT_CHANNELS_PROGRAM_ID,
      keys: [
        {
          pubkey: payee.publicKey,
          isSigner: true,
          isWritable: false,
        },
        {
          pubkey: openedChannel.channel,
          isSigner: false,
          isWritable: true,
        },
        {
          pubkey: SYSVAR_INSTRUCTIONS_PUBKEY,
          isSigner: false,
          isWritable: false,
        },
      ],
      data: Buffer.from([4, 1]),
    });

    const transaction = new Transaction().add(
      voucherInstruction,
      settleAndSealInstruction
    );

    transaction.feePayer = this.owner.publicKey;

    return sendAndConfirmTransaction(
      this.connection,
      transaction,
      [this.owner, payee],
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      }
    );
  }

  /**
   * The treasury owner initiates upstream requestClose.
   * The controller validates the channel and signs as the treasury PDA.
   */
  async requestChannelClose(channel: PublicKey): Promise<string> {
    return this.methods
      .requestChannelClose()
      .accounts({
        owner: this.owner.publicKey,
        treasury: this.treasury,
        channel,
        paymentChannelsProgram: PAYMENT_CHANNELS_PROGRAM_ID,
      })
      .rpc();
  }

  /**
   * Permissionless upstream seal crank. The owner is only the transaction
   * fee payer; the channel's recorded grace period is enforced on-chain.
   */
  async sealChannel(channel: PublicKey): Promise<string> {
    const instruction = new TransactionInstruction({
      programId: PAYMENT_CHANNELS_PROGRAM_ID,
      keys: [{
        pubkey: channel,
        isSigner: false,
        isWritable: true,
      }],
      data: Buffer.from([6]),
    });

    return sendAndConfirmTransaction(
      this.connection,
      new Transaction().add(instruction),
      [this.owner],
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      }
    );
  }

  async distributeSealedChannel(options: {
    openedChannel: OpenChannelResult;
    payee: PublicKey;
    rentPayer?: PublicKey;
  }): Promise<DistributeSealedChannelResult> {
    const { openedChannel, payee } = options;
    const rentPayer = options.rentPayer ?? this.owner.publicKey;

    const payeeTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      payee,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const protocolTreasuryTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      PAYMENT_CHANNELS_TREASURY_OWNER,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    // Ensure canonical beneficiary and production treasury ATAs exist.
    const createPayeeAta =
      createAssociatedTokenAccountIdempotentInstruction(
        this.owner.publicKey,
        payeeTokenAccount,
        payee,
        this.mint,
        this.tokenProgramId,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

    const createProtocolTreasuryAta =
      createAssociatedTokenAccountIdempotentInstruction(
        this.owner.publicKey,
        protocolTreasuryTokenAccount,
        PAYMENT_CHANNELS_TREASURY_OWNER,
        this.mint,
        this.tokenProgramId,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

    // The Quoranta open instruction committed to an empty distribution:
    // u32 recipient count = 0. Distribute reveals that same preimage.
    const distributeInstruction = new TransactionInstruction({
      programId: PAYMENT_CHANNELS_PROGRAM_ID,
      keys: [
        { pubkey: openedChannel.channel, isSigner: false, isWritable: true },
        { pubkey: this.treasury, isSigner: false, isWritable: true },
        { pubkey: rentPayer, isSigner: false, isWritable: true },
        {
          pubkey: openedChannel.channelTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        {
          pubkey: this.treasuryTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        { pubkey: payeeTokenAccount, isSigner: false, isWritable: true },
        {
          pubkey: protocolTreasuryTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        { pubkey: this.mint, isSigner: false, isWritable: false },
        { pubkey: this.tokenProgramId, isSigner: false, isWritable: false },
        {
          pubkey: deriveEventAuthority(),
          isSigner: false,
          isWritable: false,
        },
        {
          pubkey: PAYMENT_CHANNELS_PROGRAM_ID,
          isSigner: false,
          isWritable: false,
        },
      ],
      data: Buffer.from([7, 0, 0, 0, 0]),
    });

    const transaction = new Transaction().add(
      createPayeeAta,
      createProtocolTreasuryAta,
      distributeInstruction
    );

    transaction.feePayer = this.owner.publicKey;

    const signature = await sendAndConfirmTransaction(
      this.connection,
      transaction,
      [this.owner],
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      }
    );

    return {
      signature,
      payeeTokenAccount,
      protocolTreasuryTokenAccount,
    };
  }

  async getTokenBalance(tokenAccount: PublicKey): Promise<bigint> {
    const account = await getAccount(
      this.connection,
      tokenAccount,
      "confirmed",
      this.tokenProgramId
    );

    return account.amount;
  }

  async getTreasuryBalance(): Promise<bigint> {
    return this.getTokenBalance(this.treasuryTokenAccount);
  }
}


export interface QuorantaAgentClientOptions {
  connection: Connection;
  treasuryOwner: PublicKey;
  feePayer: Keypair;
  mint: PublicKey;
  treasuryId: Uint8Array;
  idl: Idl;
  tokenProgramId?: PublicKey;
}

export interface SignedChannelVoucher {
  channel: PublicKey;
  agent: PublicKey;
  cumulativeAmount: bigint;
  expiresAt: bigint;
  message: Uint8Array;
  signature: Uint8Array;
}

/**
 * The agent signs the Payment Channels V1 cumulative voucher.
 * This does not settle the channel or require the vendor's private key.
 */
export function createSignedChannelVoucher(options: {
  openedChannel: OpenChannelResult;
  agent: Keypair;
  cumulativeAmount: bigint;
  expiresAt?: bigint;
}): SignedChannelVoucher {
  const { openedChannel, agent, cumulativeAmount } = options;

  if (
    cumulativeAmount <= 0n ||
    cumulativeAmount > openedChannel.deposit
  ) {
    throw new Error(
      "Cumulative settlement must be positive and cannot exceed the channel deposit"
    );
  }

  const expiresAt = options.expiresAt ??
    BigInt(Math.floor(Date.now() / 1000) + 3_600);

  if (
    expiresAt !== 0n &&
    expiresAt <= BigInt(Math.floor(Date.now() / 1000))
  ) {
    throw new Error("Voucher expiry must be in the future");
  }

  // Payment Channels V1:
  // magic(2) || channel(32) || cumulative_amount(u64 LE) || expires_at(i64 LE)
  const message = Buffer.alloc(50);
  message[0] = 0x56;
  message[1] = 0x01;
  openedChannel.channel.toBuffer().copy(message, 2);
  message.writeBigUInt64LE(cumulativeAmount, 34);
  message.writeBigInt64LE(expiresAt, 42);

  const seed = Buffer.from(agent.secretKey.subarray(0, 32));
  const privateKey = createPrivateKey({
    key: Buffer.concat([
      Buffer.from("302e020100300506032b657004220420", "hex"),
      seed,
    ]),
    format: "der",
    type: "pkcs8",
  });

  const publicDer = Buffer.from(
    createPublicKey(privateKey).export({
      format: "der",
      type: "spki",
    })
  );

  if (
    !publicDer.subarray(publicDer.length - 32)
      .equals(agent.publicKey.toBuffer())
  ) {
    throw new Error("Agent private key does not match its public key");
  }

  const signature = signEd25519(null, message, privateKey);

  if (!verifyEd25519(null, message, createPublicKey(privateKey), signature)) {
    throw new Error("Local Ed25519 voucher signature verification failed");
  }

  return {
    channel: openedChannel.channel,
    agent: agent.publicKey,
    cumulativeAmount,
    expiresAt,
    message: Uint8Array.from(message),
    signature: Uint8Array.from(signature),
  };
}


export interface QuorantaVendorClientOptions {
  connection: Connection;
  treasuryOwner: PublicKey;
  vendor: Keypair;
  feePayer?: Keypair;
  mint: PublicKey;
  treasuryId: Uint8Array;
  tokenProgramId?: PublicKey;
}

/**
 * Verify the complete voucher envelope before asking the vendor to sign
 * the settlement transaction. The on-chain program independently verifies
 * the Ed25519 precompile and authorised agent.
 */
export function verifySignedChannelVoucher(options: {
  openedChannel: OpenChannelResult;
  voucher: SignedChannelVoucher;
}): void {
  const { openedChannel, voucher } = options;
  const message = Buffer.from(voucher.message);
  const signature = Buffer.from(voucher.signature);

  if (message.length !== 50 || signature.length !== 64) {
    throw new Error("Invalid Payment Channels voucher or signature length");
  }

  if (message[0] !== 0x56 || message[1] !== 0x01) {
    throw new Error("Unsupported Payment Channels voucher version");
  }

  if (!voucher.channel.equals(openedChannel.channel) ||
      !message.subarray(2, 34).equals(openedChannel.channel.toBuffer())) {
    throw new Error("Voucher channel does not match the opened channel");
  }

  const encodedAmount = message.readBigUInt64LE(34);
  const encodedExpiry = message.readBigInt64LE(42);

  if (encodedAmount <= 0n || encodedAmount > openedChannel.deposit) {
    throw new Error("Voucher amount is invalid or exceeds the channel deposit");
  }

  if (encodedAmount !== voucher.cumulativeAmount ||
      encodedExpiry !== voucher.expiresAt) {
    throw new Error("Voucher metadata does not match its signed message");
  }

  if (encodedExpiry !== 0n &&
      encodedExpiry <= BigInt(Math.floor(Date.now() / 1000))) {
    throw new Error("Voucher has expired");
  }

  const publicKey = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      voucher.agent.toBuffer(),
    ]),
    format: "der",
    type: "spki",
  });

  let valid = false;
  try {
    valid = verifyEd25519(null, message, publicKey, signature);
  } catch {
    valid = false;
  }

  if (!valid) {
    throw new Error("Agent voucher signature is invalid");
  }
}

/**
 * Vendor-side settlement client.
 *
 * - Vendor signs settle_and_seal as the payee.
 * - Fee payer can be the vendor or an independent sponsor.
 * - Treasury identity is public-key-only.
 * - Distribution is permissionless; this client merely submits it.
 * - No treasury-owner private key or administration methods are exposed.
 */
export class QuorantaVendorClient {
  readonly connection: Connection;
  readonly treasuryOwner: PublicKey;
  readonly vendor: Keypair;
  readonly feePayer: Keypair;
  readonly mint: PublicKey;
  readonly treasuryId: Uint8Array;
  readonly treasury: PublicKey;
  readonly treasuryTokenAccount: PublicKey;
  readonly tokenProgramId: PublicKey;

  constructor(options: QuorantaVendorClientOptions) {
    this.connection = options.connection;
    this.treasuryOwner = options.treasuryOwner;
    this.vendor = options.vendor;
    this.feePayer = options.feePayer ?? options.vendor;
    this.mint = options.mint;
    this.treasuryId = Uint8Array.from(options.treasuryId);

    if (this.treasuryId.length !== 32) {
      throw new Error("treasuryId must contain exactly 32 bytes");
    }

    this.tokenProgramId =
      options.tokenProgramId ?? TOKEN_2022_PROGRAM_ID;

    this.treasury = deriveTreasury(
      this.treasuryOwner,
      this.treasuryId
    );

    this.treasuryTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      this.treasury,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );
  }

  /**
   * Submit an agent-signed voucher with the vendor as the required payee
   * signer. The fee payer is independent of the treasury owner.
   */
  async settleAndSealChannel(options: {
    openedChannel: OpenChannelResult;
    voucher: SignedChannelVoucher;
  }): Promise<string> {
    const { openedChannel, voucher } = options;

    verifySignedChannelVoucher({ openedChannel, voucher });

    const voucherInstruction =
      Ed25519Program.createInstructionWithPublicKey({
        publicKey: voucher.agent.toBuffer(),
        message: Buffer.from(voucher.message),
        signature: Buffer.from(voucher.signature),
      });

    const settleAndSealInstruction = new TransactionInstruction({
      programId: PAYMENT_CHANNELS_PROGRAM_ID,
      keys: [
        {
          pubkey: this.vendor.publicKey,
          isSigner: true,
          isWritable: false,
        },
        {
          pubkey: openedChannel.channel,
          isSigner: false,
          isWritable: true,
        },
        {
          pubkey: SYSVAR_INSTRUCTIONS_PUBKEY,
          isSigner: false,
          isWritable: false,
        },
      ],
      data: Buffer.from([4, 1]),
    });

    const transaction = new Transaction().add(
      voucherInstruction,
      settleAndSealInstruction
    );

    transaction.feePayer = this.feePayer.publicKey;

    const signers = this.feePayer.publicKey.equals(this.vendor.publicKey)
      ? [this.vendor]
      : [this.feePayer, this.vendor];

    return sendAndConfirmTransaction(
      this.connection,
      transaction,
      signers,
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
        maxRetries: 3,
      }
    );
  }

  /**
   * Submit the permissionless distribution instruction.
   * The vendor receives the payee allocation and the treasury PDA receives
   * unused collateral. The fee payer funds ATA creation and transaction fees.
   */
  async distributeSealedChannel(options: {
    openedChannel: OpenChannelResult;
  }): Promise<DistributeSealedChannelResult> {
    const { openedChannel } = options;
    const rentPayer = this.feePayer.publicKey;

    const payeeTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      this.vendor.publicKey,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const protocolTreasuryTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      PAYMENT_CHANNELS_TREASURY_OWNER,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const createPayeeAta =
      createAssociatedTokenAccountIdempotentInstruction(
        rentPayer,
        payeeTokenAccount,
        this.vendor.publicKey,
        this.mint,
        this.tokenProgramId,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

    const createProtocolTreasuryAta =
      createAssociatedTokenAccountIdempotentInstruction(
        rentPayer,
        protocolTreasuryTokenAccount,
        PAYMENT_CHANNELS_TREASURY_OWNER,
        this.mint,
        this.tokenProgramId,
        ASSOCIATED_TOKEN_PROGRAM_ID
      );

    const distributeInstruction = new TransactionInstruction({
      programId: PAYMENT_CHANNELS_PROGRAM_ID,
      keys: [
        { pubkey: openedChannel.channel, isSigner: false, isWritable: true },
        { pubkey: this.treasury, isSigner: false, isWritable: true },
        { pubkey: rentPayer, isSigner: false, isWritable: true },
        {
          pubkey: openedChannel.channelTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        {
          pubkey: this.treasuryTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        { pubkey: payeeTokenAccount, isSigner: false, isWritable: true },
        {
          pubkey: protocolTreasuryTokenAccount,
          isSigner: false,
          isWritable: true,
        },
        { pubkey: this.mint, isSigner: false, isWritable: false },
        { pubkey: this.tokenProgramId, isSigner: false, isWritable: false },
        {
          pubkey: deriveEventAuthority(),
          isSigner: false,
          isWritable: false,
        },
        {
          pubkey: PAYMENT_CHANNELS_PROGRAM_ID,
          isSigner: false,
          isWritable: false,
        },
      ],
      data: Buffer.from([7, 0, 0, 0, 0]),
    });

    const transaction = new Transaction().add(
      createPayeeAta,
      createProtocolTreasuryAta,
      distributeInstruction
    );

    transaction.feePayer = rentPayer;

    const signature = await sendAndConfirmTransaction(
      this.connection,
      transaction,
      [this.feePayer],
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
        maxRetries: 3,
      }
    );

    return {
      signature,
      payeeTokenAccount,
      protocolTreasuryTokenAccount,
    };
  }
}

/**
 * Restricted execution client:
 * - Treasury owner is public-key-only.
 * - Fee payer funds network fees and channel rent.
 * - Registered agent signs and authorises channel deposits.
 * - No owner-administration methods are exposed.
 */
export class QuorantaAgentClient {
  readonly connection: Connection;
  readonly treasuryOwner: PublicKey;
  readonly feePayer: Keypair;
  readonly mint: PublicKey;
  readonly treasuryId: Uint8Array;
  readonly treasury: PublicKey;
  readonly treasuryTokenAccount: PublicKey;
  readonly tokenProgramId: PublicKey;
  readonly program: Program<Idl>;

  private readonly methods: any;

  constructor(options: QuorantaAgentClientOptions) {
    this.connection = options.connection;
    this.treasuryOwner = options.treasuryOwner;
    this.feePayer = options.feePayer;
    this.mint = options.mint;
    this.treasuryId = Uint8Array.from(options.treasuryId);

    if (this.treasuryId.length !== 32) {
      throw new Error("treasuryId must contain exactly 32 bytes");
    }

    this.tokenProgramId =
      options.tokenProgramId ?? TOKEN_2022_PROGRAM_ID;

    this.treasury = deriveTreasury(
      this.treasuryOwner,
      this.treasuryId
    );

    this.treasuryTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      this.treasury,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const provider = new AnchorProvider(
      this.connection,
      makeWallet(this.feePayer),
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
      }
    );

    this.program = new Program(options.idl, provider);
    this.methods = this.program.methods as any;
  }

  async openChannel(
    options: OpenChannelOptions
  ): Promise<OpenChannelResult> {
    const {
      agent,
      vendor,
      deposit,
      gracePeriod = 3_600,
    } = options;

    if (deposit <= 0n) {
      throw new Error("Channel deposit must be positive");
    }

    if (
      !Number.isInteger(gracePeriod) ||
      gracePeriod <= 0 ||
      gracePeriod > 0xffff_ffff
    ) {
      throw new Error("Grace period must be a positive u32");
    }

    const requestId = Uint8Array.from(
      options.requestId ?? randomBytes(32)
    );

    if (
      requestId.length !== 32 ||
      requestId.every(byte => byte === 0)
    ) {
      throw new Error("Request ID must be a nonzero 32-byte value");
    }

    const saltBytes = randomBytes(8);
    const salt = options.salt ??
      Buffer.from(saltBytes).readBigUInt64LE(0);

    const openSlot = BigInt(
      await this.connection.getSlot("confirmed")
    );

    const channel = derivePaymentChannel(
      this.treasury,
      vendor,
      this.mint,
      agent.publicKey,
      salt,
      openSlot
    );

    const channelTokenAccount = getAssociatedTokenAddressSync(
      this.mint,
      channel,
      true,
      this.tokenProgramId,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const agentPolicy = deriveAgentPolicy(
      this.treasury,
      agent.publicKey
    );

    const vendorPolicy = deriveVendorPolicy(
      this.treasury,
      vendor
    );

    const requestReceipt = deriveRequestReceipt(
      this.treasury,
      agent.publicKey,
      requestId
    );

    const instruction = await this.methods
      .openAgentChannel(
        Array.from(requestId),
        new BN(deposit.toString()),
        gracePeriod,
        new BN(salt.toString()),
        new BN(openSlot.toString())
      )
      .accounts({
        agent: agent.publicKey,
        treasury: this.treasury,
        agentPolicy,
        vendor,
        vendorPolicy,
        rentPayer: this.feePayer.publicKey,
        requestReceipt,
        mint: this.mint,
        treasuryTokenAccount: this.treasuryTokenAccount,
        channel,
        channelTokenAccount,
        tokenProgram: this.tokenProgramId,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        eventAuthority: deriveEventAuthority(),
        paymentChannelsProgram: PAYMENT_CHANNELS_PROGRAM_ID,
      })
      .instruction();

    const transaction = new Transaction().add(instruction);
    transaction.feePayer = this.feePayer.publicKey;

    const signers = this.feePayer.publicKey.equals(agent.publicKey)
      ? [this.feePayer]
      : [this.feePayer, agent];

    const signature = await sendAndConfirmTransaction(
      this.connection,
      transaction,
      signers,
      {
        commitment: "confirmed",
        preflightCommitment: "confirmed",
        maxRetries: 3,
      }
    );

    return {
      signature,
      channel,
      channelTokenAccount,
      requestReceipt,
      requestId,
      salt,
      openSlot,
      deposit,
    };
  }
}

export function loadKeypair(path: string): Keypair {
  const secret = JSON.parse(readFileSync(path, "utf8"));

  if (!Array.isArray(secret) || secret.length !== 64) {
    throw new Error(`Invalid Solana keypair file: ${path}`);
  }

  return Keypair.fromSecretKey(Uint8Array.from(secret));
}
