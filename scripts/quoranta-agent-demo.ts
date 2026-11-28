import "dotenv/config";

import { homedir } from "node:os";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";

import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";

import {
  TOKEN_2022_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccountIdempotentInstruction,
  mintTo,
} from "@solana/spl-token";

import {
  QuorantaClient,
  QUORANTA_PROGRAM_ID,
  PAYMENT_CHANNELS_PROGRAM_ID,
  loadKeypair,
} from "../packages/quoranta-sdk/src/index";

async function ensureLocalFunds(
  connection: Connection,
  owner: Keypair
): Promise<void> {
  const balance = await connection.getBalance(owner.publicKey);

  if (balance >= 5 * LAMPORTS_PER_SOL) return;

  const rpc = process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899";
  const isLocal =
    rpc.includes("127.0.0.1") || rpc.includes("localhost");

  if (!isLocal) {
    throw new Error(
      `Owner wallet has only ${balance / LAMPORTS_PER_SOL} SOL. ` +
      "Fund it before running the demo."
    );
  }

  console.log("Funding local demo wallet...");
  const signature = await connection.requestAirdrop(
    owner.publicKey,
    10 * LAMPORTS_PER_SOL
  );

  const blockhash = await connection.getLatestBlockhash();
  await connection.confirmTransaction(
    { signature, ...blockhash },
    "confirmed"
  );
}

async function explainTransactionFailure(
  error: unknown,
  connection: Connection
): Promise<string> {
  const candidate = error as {
    message?: string;
    logs?: string[];
    getLogs?: (connection: Connection) => Promise<string[]>;
    cause?: { logs?: string[]; message?: string };
  };

  let logs = candidate?.logs ?? candidate?.cause?.logs;

  if (!logs && typeof candidate?.getLogs === "function") {
    try {
      logs = await candidate.getLogs(connection);
    } catch {
      // Continue with any error details already available.
    }
  }

  if (logs?.length) {
    const relevant = logs.filter((line) =>
      /Error Message:|AnchorError|insufficient funds|custom program error|failed:/i.test(line)
    );

    if (relevant.length) {
      return relevant.slice(-6).join(" | ");
    }
  }

  return candidate?.cause?.message ??
    candidate?.message ??
    String(error);
}

async function main(): Promise<void> {
  const rpc =
    process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899";

  const walletPath = resolve(
    process.env.ANCHOR_WALLET ??
    `${homedir()}/.config/solana/id.json`
  );

  const owner = loadKeypair(walletPath);
  const connection = new Connection(rpc, "confirmed");

  console.log("\n========================================");
  console.log("       QUORANTA TWO-AGENT DEMO");
  console.log("========================================\n");

  console.log("RPC:", rpc);
  console.log("Owner:", owner.publicKey.toBase58());

  await ensureLocalFunds(connection, owner);

  const quorantaProgram =
    await connection.getAccountInfo(QUORANTA_PROGRAM_ID);

  if (!quorantaProgram?.executable) {
    throw new Error(
      "Quoranta controller is not deployed at " +
      QUORANTA_PROGRAM_ID.toBase58()
    );
  }

  console.log(
    "Payment Channels dependency:",
    PAYMENT_CHANNELS_PROGRAM_ID.toBase58(),
    "(resolved by Surfpool when the CPI executes)"
  );

  console.log("\n[1/7] Creating a six-decimal Token-2022 test mint...");

  const mint = await createMint(
    connection,
    owner,
    owner.publicKey,
    null,
    6,
    undefined,
    { commitment: "confirmed" },
    TOKEN_2022_PROGRAM_ID
  );

  console.log("Test mint:", mint.toBase58());

  const treasuryId = randomBytes(32);
  const agentA = Keypair.generate();
  const agentB = Keypair.generate();
  const vendor = Keypair.generate();

  const client = new QuorantaClient({
    connection,
    owner,
    mint,
    treasuryId,
    tokenProgramId: TOKEN_2022_PROGRAM_ID,
  });

  console.log("\n[2/7] Initializing the shared Quoranta treasury...");

  const initializeSignature = await client.initializeTreasury();
  console.log("Treasury:", client.treasury.toBase58());
  console.log("Transaction:", initializeSignature);

  await client.ensureTreasuryTokenAccount();

  console.log("\n[3/7] Funding shared collateral with 100 test tokens...");

  const createTreasuryAta = createAssociatedTokenAccountIdempotentInstruction(
    owner.publicKey,
    client.treasuryTokenAccount,
    client.treasury,
    mint,
    TOKEN_2022_PROGRAM_ID
  );

  // Idempotent creation is safe if the SDK already created the treasury ATA.
  await connection.sendTransaction(
    new Transaction().add(createTreasuryAta),
    [owner]
  ).then(async (signature) => {
    const latest = await connection.getLatestBlockhash();
    await connection.confirmTransaction(
      { signature, ...latest },
      "confirmed"
    );
  });

  const mintSignature = await mintTo(
    connection,
    owner,
    mint,
    client.treasuryTokenAccount,
    owner,
    100_000_000,
    [],
    { commitment: "confirmed" },
    TOKEN_2022_PROGRAM_ID
  );

  console.log("Funding transaction:", mintSignature);
  console.log("Treasury collateral: 100.00 test tokens");

  const expiresAt = BigInt(
    Math.floor(Date.now() / 1000) + 86_400
  );

  console.log("\n[4/7] Registering two independent agents...");

  await client.registerAgent(
    agentA.publicKey,
    80_000_000n,
    expiresAt
  );

  await client.registerAgent(
    agentB.publicKey,
    80_000_000n,
    expiresAt
  );

  console.log("Agent A:", agentA.publicKey.toBase58());
  console.log("Agent B:", agentB.publicKey.toBase58());

  console.log("\n[5/7] Allowlisting the vendor...");
  await client.allowVendor(vendor.publicKey);
  console.log("Vendor:", vendor.publicKey.toBase58());

  console.log("\n[6/7] Agent A requests a 70-token payment channel...");

  const first = await client.openChannel({
    agent: agentA,
    vendor: vendor.publicKey,
    deposit: 70_000_000n,
    gracePeriod: 3_600,
  });

  console.log("Channel opened:", first.channel.toBase58());
  console.log("Request receipt:", first.requestReceipt.toBase58());
  console.log("Transaction:", first.signature);

  const balanceAfterFirst = await client.getTreasuryBalance();

  if (balanceAfterFirst !== 30_000_000n) {
    throw new Error(
      `Unexpected treasury balance after first channel: ${balanceAfterFirst}`
    );
  }

  console.log("Remaining shared collateral: 30.00 test tokens");

  console.log(
    "\n[7/7] Agent B independently requests another 70-token channel..."
  );

  let secondRequestRejected = false;

  try {
    await client.openChannel({
      agent: agentB,
      vendor: vendor.publicKey,
      deposit: 70_000_000n,
      gracePeriod: 3_600,
    });
  } catch (error) {
    secondRequestRejected = true;
    console.log("Agent B rejected by shared collateral constraint.");
    console.log(
      "On-chain transaction correctly failed; no second channel was opened."
    );
    console.log(
      "Decoded on-chain rejection:",
      await explainTransactionFailure(error, connection)
    );
  }

  if (!secondRequestRejected) {
    throw new Error(
      "SECURITY FAILURE: Agent B opened a 70-token channel with only 30 tokens remaining."
    );
  }

  const finalBalance = await client.getTreasuryBalance();

  if (finalBalance !== 30_000_000n) {
    throw new Error(
      `SECURITY FAILURE: expected 30 tokens remaining, got ${finalBalance}`
    );
  }

  console.log(
    "\n[8/9] Agent A signs a 25-token cumulative voucher; vendor co-signs seal..."
  );

  const settlementSignature = await client.settleAndSealChannel({
    openedChannel: first,
    agent: agentA,
    payee: vendor,
    cumulativeAmount: 25_000_000n,
    expiresAt: BigInt(Math.floor(Date.now() / 1000) + 3_600),
  });

  console.log("Signed voucher accepted and channel sealed.");
  console.log("Settlement transaction:", settlementSignature);

  console.log(
    "\n[9/9] Distributing vendor payout and unused treasury collateral..."
  );

  const distribution = await client.distributeSealedChannel({
    openedChannel: first,
    payee: vendor.publicKey,
    rentPayer: owner.publicKey,
  });

  console.log("Distribution transaction:", distribution.signature);

  const vendorBalance = await client.getTokenBalance(
    distribution.payeeTokenAccount
  );

  const finalTreasuryBalance = await client.getTreasuryBalance();

  const protocolTreasuryBalance = await client.getTokenBalance(
    distribution.protocolTreasuryTokenAccount
  );

  const escrowAfterDistribution = await connection.getAccountInfo(
    first.channelTokenAccount,
    "confirmed"
  );

  if (vendorBalance !== 25_000_000n) {
    throw new Error(
      `PAYOUT FAILURE: expected vendor to receive 25 tokens, got ${vendorBalance}`
    );
  }

  if (finalTreasuryBalance !== 75_000_000n) {
    throw new Error(
      `REFUND FAILURE: expected treasury 75 tokens, got ${finalTreasuryBalance}`
    );
  }

  if (protocolTreasuryBalance !== 0n) {
    throw new Error(
      `Unexpected protocol treasury residual: ${protocolTreasuryBalance}`
    );
  }

  if (escrowAfterDistribution !== null) {
    throw new Error(
      "ESCROW FAILURE: channel escrow account was not closed after distribution"
    );
  }

  console.log("\n========================================");
  console.log("  QUORANTA COMPLETE PAYMENT FLOW PASSED");
  console.log("========================================");
  console.log("Treasury:", client.treasury.toBase58());
  console.log("Mint:", mint.toBase58());
  console.log("Channel:", first.channel.toBase58());
  console.log("Agent A: authorized and settled");
  console.log("Agent B: rejected for insufficient shared collateral");
  console.log("----------------------------------------");
  console.log("Initial collateral:       100.00 test tokens");
  console.log("Channel deposit:           70.00 test tokens");
  console.log("Vendor payment:             25.00 test tokens");
  console.log("Refund to Quoranta:         45.00 test tokens");
  console.log("Final treasury:             75.00 test tokens");
  console.log("Vendor received:            25.00 test tokens");
  console.log("Protocol treasury residual:  0.00 test tokens");
  console.log("Channel escrow:             CLOSED");
  console.log("----------------------------------------");
  console.log("Voucher signature: VERIFIED");
  console.log("Vendor seal:       VERIFIED");
  console.log("Distribution:      VERIFIED");
  console.log("Treasury refund:   VERIFIED");
  console.log("========================================\n");
}

main().catch((error) => {
  console.error("\nQUORANTA DEMO FAILED");
  console.error(error);
  process.exitCode = 1;
});
