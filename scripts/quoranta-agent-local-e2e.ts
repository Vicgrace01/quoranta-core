import "dotenv/config";

import {
  existsSync } from "node:fs";
import { mkdir, copyFile, writeFile, chmod } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve,
  dirname } from "node:path";
import { randomBytes } from "node:crypto";

import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  } from "@solana/web3.js";

import {
  TOKEN_2022_PROGRAM_ID,
  createMint,
  mintTo,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync
} from "@solana/spl-token";

import {
  QuorantaClient,
  QuorantaAgentClient,
  PAYMENT_CHANNELS_PROGRAM_ID,
  QUORANTA_PROGRAM_ID,
  loadKeypair,
  createSignedChannelVoucher,
  QuorantaVendorClient
} from "../packages/quoranta-sdk/src/index";

import {
  AGENT_TOOL_DEFINITIONS,
  createAutonomousAgent,
} from "../services/agent-runtime/agent.mjs";

import {
  createAgentToolHandlers,
} from "../services/agent-runtime/tools.mjs";

import {
  createGeminiModel,
} from "../services/agent-runtime/gemini.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`LOCAL E2E ASSERTION FAILED: ${message}`);
}

function assertEqual(
  actual: unknown,
  expected: unknown,
  message: string
): void {
  assert(
    Object.is(actual, expected),
    `${message} Expected ${String(expected)}, received ${String(actual)}.`
  );
}

async function confirmAirdrop(
  connection: Connection,
  address: PublicKey,
  amount: number
): Promise<void> {
  const signature = await connection.requestAirdrop(address, amount);
  const latest = await connection.getLatestBlockhash("confirmed");

  const confirmation = await connection.confirmTransaction(
    { signature, ...latest },
    "confirmed"
  );

  if (confirmation.value.err) {
    throw new Error(`Local airdrop failed: ${JSON.stringify(confirmation.value.err)}`);
  }
}

function makeToolCall(name: string, args: Record<string, unknown>) {
  return {
    type: "function_call",
    name,
    call_id: `local_e2e_${name}`,
    arguments: JSON.stringify(args),
  };
}

function makeFinalMessage(text: string) {
  return {
    output: [{
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text }],
    }],
  };
}

async function main() {
  let recoveryStatePath: string | null = null;
  let recoveryState: Record<string, unknown> | null = null;

  const persistRecoveryState = async () => {
    if (!recoveryStatePath || !recoveryState) return;

    await writeFile(
      recoveryStatePath,
      JSON.stringify(recoveryState, null, 2),
      { encoding: "utf8", mode: 0o600 }
    );
    await chmod(recoveryStatePath, 0o600);
  };

  const rpc =
    process.env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899";

  const rpcUrl = new URL(rpc);
  const localHosts = new Set(["127.0.0.1", "localhost", "::1"]);

  if (!localHosts.has(rpcUrl.hostname)) {
    throw new Error(
      "Safety stop: this demonstration accepts only localhost Solana RPC endpoints."
    );
  }

  const connection = new Connection(rpc, "confirmed");

  const preferredWallet = resolve(
    process.env.ANCHOR_WALLET ??
    `${homedir()}/.config/solana/quoranta-surfpool.json`
  );

  const fallbackWallet = resolve(`${homedir()}/.config/solana/id.json`);

  const ownerPath = existsSync(preferredWallet)
    ? preferredWallet
    : fallbackWallet;

  if (!existsSync(ownerPath)) {
    throw new Error(
      "No local owner wallet found. Set ANCHOR_WALLET to your Surfpool test wallet."
    );
  }

  const owner = loadKeypair(ownerPath);

  console.log("\n==============================================");
  console.log(" QUORANTA AUTONOMOUS PAYMENT — LOCAL E2E");
  console.log("==============================================");
  console.log("RPC:", rpc);
  console.log("Owner:", owner.publicKey.toBase58());

  const ownerBalance = await connection.getBalance(
    owner.publicKey,
    "confirmed"
  );

  if (ownerBalance < 5 * LAMPORTS_PER_SOL) {
    console.log("Funding local owner wallet...");
    await confirmAirdrop(
      connection,
      owner.publicKey,
      10 * LAMPORTS_PER_SOL
    );
  }

  for (const programId of [
    QUORANTA_PROGRAM_ID,
    PAYMENT_CHANNELS_PROGRAM_ID,
  ]) {
    const account = await connection.getAccountInfo(
      programId,
      "confirmed"
    );

    assert(
      account?.executable,
      `Required program is not deployed: ${programId.toBase58()}`
    );
  }

  // The existing QuorantaClient loads target/idl. If an Anchor build has
  // not populated it, use the checked-in application IDL for this demo.
  const targetIdl = resolve(
    process.cwd(),
    "target/idl/quoranta_controller.json"
  );

  if (!existsSync(targetIdl)) {
    const sourceIdl = resolve(
      process.cwd(),
      "apps/mobile/src/idl/quoranta_controller.json"
    );
    await mkdir(dirname(targetIdl), { recursive: true });
    await copyFile(sourceIdl, targetIdl);
  }

  console.log("\n[1/8] Creating a disposable Token-2022 test mint...");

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
  const agentKeypair = Keypair.generate();
  const feePayer = Keypair.generate();
  const vendor = Keypair.generate();

  if (process.env.QUORANTA_LIVE_EXECUTION === "1") {
    const recoveryDirectory = resolve(homedir(), ".quoranta", "local-e2e");

    await mkdir(recoveryDirectory, { recursive: true, mode: 0o700 });
    await chmod(recoveryDirectory, 0o700);

    recoveryStatePath = resolve(
      recoveryDirectory,
      `run-${Date.now()}-${process.pid}.json`
    );

    recoveryState = {
      schemaVersion: 1,
      status: "IDENTITIES_CREATED",
      rpc,
      ownerPath,
      ownerAddress: owner.publicKey.toBase58(),
      mintAddress: mint.toBase58(),
      treasuryIdHex: Buffer.from(treasuryId).toString("hex"),
      agentSecretKey: Array.from(agentKeypair.secretKey),
      feePayerSecretKey: Array.from(feePayer.secretKey),
      vendorSecretKey: Array.from(vendor.secretKey),
      createdAt: new Date().toISOString()
    };

    await persistRecoveryState();
    console.log("Private local recovery checkpoint:", recoveryStatePath);
  }

  await confirmAirdrop(
    connection,
    feePayer.publicKey,
    2 * LAMPORTS_PER_SOL
  );

  console.log("\n[2/8] Initialising an owner-controlled treasury...");

  const ownerClient = new QuorantaClient({
    connection,
    owner,
    mint,
    treasuryId,
    tokenProgramId: TOKEN_2022_PROGRAM_ID,
  });

  await ownerClient.initializeTreasury();
  await ownerClient.ensureTreasuryTokenAccount();

  console.log("Treasury:", ownerClient.treasury.toBase58());

  console.log("\n[3/8] Funding treasury with 100 disposable test tokens...");

  await mintTo(
    connection,
    owner,
    mint,
    ownerClient.treasuryTokenAccount,
    owner,
    100_000_000,
    [],
    { commitment: "confirmed" },
    TOKEN_2022_PROGRAM_ID
  );

  console.log("Initial treasury balance: 100.000000 test tokens");

  console.log("\n[4/8] Granting bounded on-chain authority...");

  const agentCap = 80_000_000n;
  const taskBudget = 20_000_000n;
  const deposit = 10_000_000n;

  const expiresAt = BigInt(
    Math.floor(Date.now() / 1000) + 86_400
  );

  await ownerClient.registerAgent(
    agentKeypair.publicKey,
    agentCap,
    expiresAt
  );

  await ownerClient.allowVendor(vendor.publicKey);

  console.log("Agent:", agentKeypair.publicKey.toBase58());
  console.log("Vendor:", vendor.publicKey.toBase58());
  console.log("Agent policy cap: 80 test tokens");
  console.log("Task ceiling: 20 test tokens");

  console.log("\n[5/8] Creating the restricted execution client...");

  const idl = JSON.parse(
    await (await import("node:fs/promises")).readFile(
      resolve(process.cwd(), "apps/mobile/src/idl/quoranta_controller.json"),
      "utf8"
    )
  );

  const agentClient = new QuorantaAgentClient({
    connection,
    treasuryOwner: owner.publicKey,
    feePayer,
    mint,
    treasuryId,
    tokenProgramId: TOKEN_2022_PROGRAM_ID,
    idl,
  });

  const approvedVendors = [{
    name: "Quoranta Test GPU Provider",
    address: vendor.publicKey.toBase58(),
    domains: ["gpu-test.example"],
  }];

  // Use deterministic public fixtures so this test exercises actual
  // Solana transactions without consuming Firecrawl API credits.
  const procurementFetch = async (url: string | URL) => {
    const address = String(url);

    if (address.endsWith("/v1/procurement/search")) {
      return new Response(JSON.stringify({
        query: "one hour of GPU compute",
        retrievedAt: new Date().toISOString(),
        provider: "Mocked Firecrawl fixture",
        cacheHit: false,
        cacheAgeMs: 0,
        resultCount: 1,
        results: [{
          title: "Quoranta Test GPU Provider",
          url: "https://gpu-test.example/pricing",
          domain: "gpu-test.example",
          description: "Test GPU compute service",
          evidenceText: "$10.00/GPU/hr",
          priceEvidence: ["$10.00/GPU/hr"],
          priceSignal: "EXPLICIT_RATE",
        }],
        disclaimer: "Synthetic local test evidence.",
      }), { status: 200 });
    }

    if (address.endsWith("/v1/procurement/evaluate")) {
      return new Response(JSON.stringify({
        provider: "Mocked Firecrawl fixture",
        providerName: "Quoranta Test GPU Provider",
        sourceUrl: "https://gpu-test.example/pricing",
        pageTitle: "Test GPU pricing",
        retrievedAt: new Date().toISOString(),
        cacheHit: false,
        cacheAgeMs: 0,
        rateStatus: "VERIFIED_RATE_FOUND",
        verifiedFactCount: 1,
        discardedFactCount: 0,
        facts: [{
          field: "price",
          value: "$10.00/GPU/hr",
          evidenceQuote:
            "One NVIDIA GPU instance is published at $10.00/GPU/hr.",
          evidenceStatus: "SOURCE_VERIFIED",
          extractionMethod: "TEST_FIXTURE",
        }],
        disclaimer: "Synthetic local test evidence.",
      }), { status: 200 });
    }

    throw new Error(`Unexpected procurement endpoint: ${address}`);
  };

  const handlers = createAgentToolHandlers({
    client: agentClient,
    agent: agentKeypair,
    approvedVendors,
    procurementApiUrl: "http://local-test-procurement",
    procurementApiBearerToken:
      "local-e2e-procurement-token-0123456789",
    maxAutonomousDepositBaseUnits: "80000000",
    fetchImpl: procurementFetch,
  });

  // Real Gemini chooses and executes a bounded transaction on local Solana.
  // Procurement evidence is explicitly synthetic; no real supplier is paid.
  if (process.env.QUORANTA_LIVE_EXECUTION === "1") {
    console.log("\n[6/8] Starting REAL GEMINI LOCAL ESCROW EXECUTION...");

    const geminiApiKey = process.env.GEMINI_API_KEY ?? "";
    assert(geminiApiKey.length >= 10, "GEMINI_API_KEY is required.");

    const executionDeposit = 10_000_000n;
    const executionTaskBudget = 20_000_000n;
    let approvedPreparationId: string | null = null;
    let executeAttempted = false;
    let confirmedExecution: any = null;

    let searchCalls = 0;
    let evaluationCalls = 0;

    // Preserve the real handlers and put narrow test-only caps around them.
    // The payment wrapper permits exactly one 10-token test deposit.
    const executionHandlers = Object.freeze({
      list_approved_vendors: (...args: any[]) =>
        handlers.list_approved_vendors(...args),

      search_providers: async (args: any, context: any) => {
        searchCalls += 1;
        if (searchCalls > 3) {
          return {
            ok: false,
            error: "Local execution test permits at most three searches."
          };
        }
        return handlers.search_providers(args, context);
      },

      evaluate_provider: async (args: any, context: any) => {
        evaluationCalls += 1;
        if (evaluationCalls > 2) {
          return {
            ok: false,
            error: "Local execution test permits at most two evaluations."
          };
        }
        return handlers.evaluate_provider(args, context);
      },

      inspect_authority: (...args: any[]) =>
        handlers.inspect_authority(...args),

      prepare_payment: async (args: any, context: any) => {
        if (String(args?.depositBaseUnits ?? "") !== executionDeposit.toString()) {
          return {
            ok: false,
            error: "Local test guard permits exactly 10,000,000 test-token base units."
          };
        }

        if (String(args?.vendorAddress ?? "") !== vendor.publicKey.toBase58()) {
          return {
            ok: false,
            error: "Local test guard permits only the generated sandbox vendor."
          };
        }

        const prepared = await handlers.prepare_payment(args, context);

        if (
          prepared?.ok === true &&
          prepared.status === "PREPARED_NOT_SUBMITTED" &&
          prepared.depositBaseUnits === executionDeposit.toString() &&
          prepared.vendor?.address === vendor.publicKey.toBase58() &&
          typeof prepared.preparedPaymentId === "string"
        ) {
          approvedPreparationId = prepared.preparedPaymentId;
        }

        return prepared;
      },

      execute_payment: async (args: any, context: any) => {
        if (executeAttempted) {
          return {
            ok: false,
            status: "LOCAL_EXECUTION_ATTEMPT_ALREADY_USED",
            retryAllowed: false
          };
        }

        if (
          !approvedPreparationId ||
          args?.preparedPaymentId !== approvedPreparationId
        ) {
          return {
            ok: false,
            status: "LOCAL_EXECUTION_GUARD_BLOCKED",
            retryAllowed: false,
            error: "Execution requires this run's approved 10-token preparation."
          };
        }

        executeAttempted = true;

        const result = await handlers.execute_payment(args, context);

        if (
          result?.ok === true &&
          result.status === "CHANNEL_OPENED_ESCROWED" &&
          result.confirmed === true &&
          result.depositBaseUnits === executionDeposit.toString()
        ) {
          confirmedExecution = result;
        }

        return result;
      }
    });

    const exposedExecutionTools = AGENT_TOOL_DEFINITIONS
      .filter(tool =>
        Object.prototype.hasOwnProperty.call(executionHandlers, tool.name)
      )
      .map(tool => tool.name)
      .sort();

    assert(
      exposedExecutionTools.join(",") ===
        "evaluate_provider,execute_payment,inspect_authority,list_approved_vendors,prepare_payment,search_providers",
      `Unexpected local execution tool set: ${exposedExecutionTools.join(",")}`
    );

    const geminiModelName =
      process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

    const geminiFallbackModels = (
      process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.1-flash-lite"
    )
      .split(",")
      .map(name => name.trim())
      .filter(Boolean);

    const liveExecutionModel = createGeminiModel({
      apiKey: geminiApiKey,
      model: geminiModelName,
      fallbackModels: geminiFallbackModels
    });

    const executionAudit: any[] = [];
    let executionGoalEvidence: any = null;

    const executionAgent = createAutonomousAgent({
      model: liveExecutionModel,
      toolHandlers: executionHandlers,
      audit: async event => executionAudit.push(event),
      maxTurns: 14,
      maxToolCalls: 12,

      additionalInstructions: `
SYNTHETIC LOCAL ESCROW MISSION
This is an isolated local Solana test. The GPU provider and its pricing
are synthetic fixture data, not a real commercial offer.

Complete this workflow autonomously:
1. Search for the synthetic GPU provider and its published hourly rate.
2. Evaluate the exact URL returned by search.
3. Inspect the owner-approved vendor directory.
4. Inspect actual on-chain authority for that sandbox vendor.
5. Prepare exactly 10,000,000 base units of the disposable test token.
6. Review the preparation and authority observations.
7. Call execute_payment alone in its own model response.

The task ceiling is 20,000,000 base units. The local test guard rejects
any other deposit amount or vendor address. Do not try to bypass it.

Never represent the synthetic provider as a real company. Do not claim
that the vendor has received payout. Opening a Payment Channel means
collateral is escrowed, not settled.
      `.trim(),

      verifyCompletion: async ({
        toolResults
      }: {
        toolResults: Array<{ tool: string; result: any }>
      }) => {
        const sourceUrl = "https://gpu-test.example/pricing";
        const vendorAddress = vendor.publicKey.toBase58();

        const search = toolResults.find(item =>
          item.tool === "search_providers" &&
          item.result?.ok === true &&
          item.result.results?.some(
            (entry: any) => entry.url === sourceUrl
          )
        );

        const evaluation = toolResults.find(item =>
          item.tool === "evaluate_provider" &&
          item.result?.ok === true &&
          item.result.sourceUrl === sourceUrl &&
          item.result.rateStatus === "VERIFIED_RATE_FOUND" &&
          item.result.facts?.some(
            (fact: any) =>
              fact.field === "price" &&
              fact.evidenceStatus === "SOURCE_VERIFIED" &&
              typeof fact.evidenceQuote === "string" &&
              fact.evidenceQuote.includes("$10.00/GPU/hr")
          )
        );

        const directory = toolResults.find(item =>
          item.tool === "list_approved_vendors" &&
          item.result?.ok === true &&
          item.result.vendors?.some(
            (entry: any) =>
              entry.name === "Quoranta Test GPU Provider" &&
              entry.address === vendorAddress &&
              entry.approvedDomains?.includes("gpu-test.example")
          )
        );

        const authority = toolResults.find(item =>
          item.tool === "inspect_authority" &&
          item.result?.ok === true &&
          item.result.authorised === true &&
          item.result.vendor?.address === vendorAddress &&
          item.result.checks?.length === 15 &&
          item.result.checks.every((check: any) => check.passed)
        );

        const preparation = toolResults.find(item =>
          item.tool === "prepare_payment" &&
          item.result?.ok === true &&
          item.result.status === "PREPARED_NOT_SUBMITTED" &&
          item.result.depositBaseUnits === executionDeposit.toString() &&
          item.result.vendor?.address === vendorAddress
        );

        const execution = toolResults.find(item =>
          item.tool === "execute_payment" &&
          item.result?.ok === true &&
          item.result.status === "CHANNEL_OPENED_ESCROWED" &&
          item.result.confirmed === true &&
          item.result.depositBaseUnits === executionDeposit.toString() &&
          typeof item.result.signature === "string" &&
          typeof item.result.channelAddress === "string"
        );

        const missing: string[] = [];

        if (!search) missing.push("Successful synthetic provider search.");
        if (!evaluation) missing.push("Source-verified synthetic hourly rate.");
        if (!directory) missing.push("Owner-approved sandbox vendor identity.");
        if (!authority) missing.push("All 15 live on-chain authority checks.");
        if (!preparation) missing.push("Approved 10-token payment preparation.");
        if (!execution) missing.push("Confirmed 10-token escrow channel transaction.");

        const complete = missing.length === 0;

        if (complete) {
          executionGoalEvidence = {
            syntheticProvider: "Quoranta Test GPU Provider",
            syntheticSource: sourceUrl,
            syntheticPrice: "$10.00/GPU/hr",
            approvedSandboxVendor: vendorAddress,
            authorityChecksPassed: 15,
            preparedDepositBaseUnits: executionDeposit.toString(),
            escrowTransactionSignature: execution!.result.signature,
            channelAddress: execution!.result.channelAddress,
            settlementStatus: "AWAITING_VENDOR_VOUCHER_AND_SETTLEMENT"
          };
        }

        return {
          complete,
          reason: complete
            ? "Research, approved identity, authority, preparation and confirmed escrow are independently verified."
            : "The following goal conditions remain unverified: " + missing.join(" "),
          evidence: complete ? executionGoalEvidence : null
        };
      }
    });

    const executionTask =
      "For this synthetic local test, obtain one hour of the GPU service " +
      "from Quoranta Test GPU Provider. Find and verify its published rate, " +
      "inspect the approved vendor and actual local Solana authority, then " +
      "open exactly one 10-test-token escrow channel if every check passes. " +
      "The task budget is 20 test tokens. Do not claim settlement or payout.";

    const executionResult = await executionAgent.run({
      task: executionTask,
      runId: `live_execution_${Date.now()}`,
      maxSpendBaseUnits: executionTaskBudget.toString()
    });

    if (confirmedExecution?.ok && recoveryState) {
      Object.assign(recoveryState, {
        status: "ESCROW_OPENED",
        escrowTransactionSignature: confirmedExecution.signature,
        channelAddress: confirmedExecution.channelAddress,
        requestReceipt: confirmedExecution.requestReceipt,
        depositBaseUnits: confirmedExecution.depositBaseUnits,
        escrowOpenedAt: new Date().toISOString()
      });
      await persistRecoveryState();
    }

    const finalBalance = await ownerClient.getTreasuryBalance();

    console.log("\n========== REAL GEMINI LOCAL EXECUTION RESULT ==========");
    console.log("Model:", executionResult.modelName || "unknown");
    console.log("Fallbacks:", geminiFallbackModels.join(", "));
    console.log("Agent status:", executionResult.status);
    console.log("Model tool calls:", executionResult.toolCallCount);
    console.log(
      "Tool sequence:",
      executionAudit
        .filter(event => event.type === "tool.finished")
        .map(event => event.tool)
        .join(" -> ")
    );
    console.log("Provider searches:", searchCalls);
    console.log("Provider evaluations:", evaluationCalls);
    console.log("Payment attempts:", executeAttempted ? 1 : 0);
    console.log("Payment executed:", executionResult.paymentExecuted);
    console.log("Treasury balance:", finalBalance.toString());

    if (executionGoalEvidence) {
      console.log(
        "Independently verified evidence:",
        JSON.stringify(executionGoalEvidence, null, 2)
      );
    }

    console.log("\nAgent response:\n" + executionResult.message);

    assert(
      executionResult.status === "completed",
      `Gemini execution goal did not complete: ${executionResult.status}`
    );
    assert(
      executionGoalEvidence !== null,
      "Independent execution goal verification did not pass."
    );
    assert(executionResult.paymentExecuted, "Agent did not report a successful execution.");
    assert(executeAttempted, "The guarded execution handler was not invoked.");
    assert(confirmedExecution?.ok, "No confirmed channel result was recorded.");

    const channelAddress = new PublicKey(confirmedExecution.channelAddress);
    const channelAccount = await connection.getAccountInfo(
      channelAddress,
      "confirmed"
    );

    assert(channelAccount, "The Payment Channel account is missing on local Solana.");
    assert(
      channelAccount.owner.equals(PAYMENT_CHANNELS_PROGRAM_ID),
      "The created channel is not owned by the Payment Channels program."
    );

    assert(
      finalBalance === 90_000_000n,
      `Expected 90 test tokens after 10-token escrow; got ${finalBalance}.`
    );

    assert(
      confirmedExecution.remainingTreasuryBalanceBaseUnits === "90000000",
      "Execution result did not report the expected remaining treasury balance."
    );

    const successfulExecutions = executionAudit.filter(
      event =>
        event.type === "tool.finished" &&
        event.tool === "execute_payment" &&
        event.ok === true
    );

    assert(
      successfulExecutions.length === 1,
      `Expected exactly one successful execution, found ${successfulExecutions.length}.`
    );


    // Synthetic local settlement fixture: settle 6 of the 10 escrowed
    // test tokens and return the unused 4. This is not evidence of real
    // GPU delivery or a commercial purchase.
    const settlementAmount = 6_000_000n;

    assert(
      typeof confirmedExecution.requestReceipt === "string",
      "Confirmed execution did not return its request receipt."
    );

    const openedChannel = {
      signature: confirmedExecution.signature,
      channel: channelAddress,
      channelTokenAccount: getAssociatedTokenAddressSync(
        mint,
        channelAddress,
        true,
        TOKEN_2022_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
      ),
      requestReceipt: new PublicKey(confirmedExecution.requestReceipt),
      requestId: new Uint8Array(32).fill(1),
      salt: 0n,
      openSlot: 0n,
      deposit: BigInt(confirmedExecution.depositBaseUnits)
    };

    assertEqual(
      openedChannel.deposit,
      10_000_000n,
      "Reconstructed channel deposit differs from confirmed execution."
    );

    const escrowBeforeSettlement = await ownerClient.getTokenBalance(
      openedChannel.channelTokenAccount
    );

    assertEqual(
      escrowBeforeSettlement,
      10_000_000n,
      "Expected all 10 test tokens to remain in escrow before settlement."
    );

    const voucher = createSignedChannelVoucher({
      openedChannel,
      agent: agentKeypair,
      cumulativeAmount: settlementAmount,
      expiresAt: BigInt(Math.floor(Date.now() / 1000) + 3_600)
    });

    // Vendor identity and transaction fee payer are separate keypairs.
    // The treasury owner's private key is not supplied to this client.
    const vendorClient = new QuorantaVendorClient({
      connection,
      treasuryOwner: owner.publicKey,
      vendor,
      feePayer,
      mint,
      treasuryId,
      tokenProgramId: TOKEN_2022_PROGRAM_ID
    });

    console.log("\n[7/8] Vendor independently submits the agent-signed voucher...");

    const settlementSignature = await vendorClient.settleAndSealChannel({
      openedChannel,
      voucher
    });

    if (recoveryState) {
      Object.assign(recoveryState, {
        status: "VENDOR_SETTLED",
        settlementTransactionSignature: settlementSignature,
        settlementAmountBaseUnits: settlementAmount.toString(),
        settledAt: new Date().toISOString()
      });
      await persistRecoveryState();
    }

    const escrowAfterSeal = await ownerClient.getTokenBalance(
      openedChannel.channelTokenAccount
    );

    assertEqual(
      escrowAfterSeal,
      10_000_000n,
      "Settlement sealing must not itself distribute escrow funds."
    );

    console.log("Vendor settlement signature:", settlementSignature);
    console.log("Escrow remains intact after sealing:", escrowAfterSeal.toString());

    console.log("\n[8/8] Independent fee payer submits permissionless distribution...");

    const distribution = await vendorClient.distributeSealedChannel({
      openedChannel
    });

    if (recoveryState) {
      Object.assign(recoveryState, {
        status: "DISTRIBUTED",
        distributionTransactionSignature: distribution.signature,
        distributedAt: new Date().toISOString()
      });
      await persistRecoveryState();
    }

    const vendorFinalBalance = await ownerClient.getTokenBalance(
      distribution.payeeTokenAccount
    );

    const treasuryFinalBalance = await ownerClient.getTreasuryBalance();

    const protocolFinalBalance = await ownerClient.getTokenBalance(
      distribution.protocolTreasuryTokenAccount
    );

    const escrowAfterDistribution = await connection.getAccountInfo(
      openedChannel.channelTokenAccount,
      "confirmed"
    );

    assertEqual(
      vendorFinalBalance,
      settlementAmount,
      "Vendor did not receive the exact settled amount."
    );

    assertEqual(
      treasuryFinalBalance,
      94_000_000n,
      "Treasury did not recover the unused collateral."
    );

    assertEqual(
      protocolFinalBalance,
      0n,
      "Unexpected protocol treasury residual."
    );

    assertEqual(
      escrowAfterDistribution,
      null,
      "Escrow token account was not closed after distribution."
    );

    if (recoveryState) {
      Object.assign(recoveryState, {
        status: "COMPLETE",
        settlementTransactionSignature: settlementSignature,
        distributionTransactionSignature: distribution.signature,
        vendorPayoutBaseUnits: vendorFinalBalance.toString(),
        treasuryFinalBalanceBaseUnits: treasuryFinalBalance.toString(),
        protocolResidualBaseUnits: protocolFinalBalance.toString(),
        escrowClosed: true,
        completedAt: new Date().toISOString()
      });
      await persistRecoveryState();
    }

    executionGoalEvidence.settlementStatus = "VENDOR_SIGNED_AND_SEALED";
    executionGoalEvidence.settlementTransactionSignature = settlementSignature;
    executionGoalEvidence.distributionTransactionSignature = distribution.signature;
    executionGoalEvidence.vendorPayoutBaseUnits = vendorFinalBalance.toString();
    executionGoalEvidence.treasuryFinalBalanceBaseUnits = treasuryFinalBalance.toString();
    executionGoalEvidence.protocolResidualBaseUnits = protocolFinalBalance.toString();
    executionGoalEvidence.escrowClosed = true;

    console.log("\n========== VERIFIED LOCAL PAYMENT LIFECYCLE ==========");
    console.log("Agent escrow transaction:", confirmedExecution.signature);
    console.log("Vendor settlement transaction:", settlementSignature);
    console.log("Distribution transaction:", distribution.signature);
    console.log("Initial treasury:        100.000000 test tokens");
    console.log("Channel collateral:       10.000000 test tokens");
    console.log("Vendor payout:              6.000000 test tokens");
    console.log("Unused collateral refund:  4.000000 test tokens");
    console.log("Final treasury:            94.000000 test tokens");
    console.log("Protocol residual:          0.000000 test tokens");
    console.log("Escrow account:             CLOSED");
    console.log("Vendor signer:              INDEPENDENT");
    console.log("Distribution fee payer:     INDEPENDENT");
    console.log("Treasury owner signed settlement: NO");
    console.log("Mainnet transaction:        NONE");
    console.log("======================================================");

    console.log("\n==============================================");
    console.log(" REAL GEMINI LOCAL PAYMENT LIFECYCLE PASSED");
    console.log(" Gemini independently chose the tool sequence.");
    console.log(" One actual local Solana escrow transaction confirmed.");
    console.log(" Deposit: 10.000000 disposable test tokens.");
    console.log(" Treasury final: 94.000000 test tokens.");
    console.log(" Vendor payout: 6.000000 test tokens; settled and verified.");
    console.log(" No mainnet transaction.");
    console.log("==============================================\n");

    return;
  }

  // Real-model mode is separate from the deterministic escrow E2E.
  // It uses actual Gemini, actual Firecrawl procurement and actual local
  // Solana reads, but it cannot prepare or execute a payment.
  if (process.env.QUORANTA_LIVE_READONLY === "1") {
    console.log("\\n[6/8] Starting REAL GEMINI read-only autonomous run...");

    assert(
      typeof process.env.GEMINI_API_KEY === "string" &&
      process.env.GEMINI_API_KEY.length >= 10,
      "GEMINI_API_KEY is required for live read-only mode."
    );

    const liveProcurementApiUrl =
      process.env.PROCUREMENT_API_URL?.trim() ||
      "http://127.0.0.1:8787";

    const procurementHostname = new URL(liveProcurementApiUrl).hostname;
    assert(
      ["127.0.0.1", "localhost", "::1"].includes(procurementHostname),
      "Live local test only accepts a localhost procurement API."
    );

    // This identity is deliberately a sandbox-only policy fixture.
    // It is not represented as a real GPU provider or as owning a provider site.
    const sandboxVendor = {
      name: "Quoranta Sandbox Authority Fixture",
      address: vendor.publicKey.toBase58(),
      domains: ["sandbox.quoranta.invalid"],
    };

    const procurementApiBearerToken =
      process.env.PROCUREMENT_API_BEARER_TOKEN?.trim() ?? "";

    assert(
      procurementApiBearerToken.length >= 32,
      "PROCUREMENT_API_BEARER_TOKEN must be configured for live procurement E2E."
    );

    const liveHandlerSource = createAgentToolHandlers({
      client: agentClient,
      agent: agentKeypair,
      approvedVendors: [sandboxVendor],
      procurementApiUrl: liveProcurementApiUrl,
      procurementApiBearerToken,
      maxAutonomousDepositBaseUnits: "80000000",
      // Intentionally use global fetch: real procurement API, real Firecrawl.
    });

    let liveSearchToolCalls = 0;
    let liveSearchRequests = 0;
    let liveEvaluationToolCalls = 0;
    let liveEvaluationRequests = 0;
    let liveVerificationDiagnostic: any = null;

    // Hard tool-level limits prevent unbounded external research.
    const readOnlyHandlers = Object.freeze({
      list_approved_vendors: (...args: any[]) =>
        liveHandlerSource.list_approved_vendors(...args),

      search_providers: async (args: any, context: any) => {
        liveSearchToolCalls += 1;
        if (liveSearchToolCalls > 3) {
          return {
            ok: false,
            error: "Read-only run limit: at most three provider searches."
          };
        }
        liveSearchRequests += 1;
        return liveHandlerSource.search_providers(args, context);
      },

      evaluate_provider: async (args: any, context: any) => {
        liveEvaluationToolCalls += 1;
        if (liveEvaluationToolCalls > 2) {
          return {
            ok: false,
            error: "Read-only run limit: at most two provider evaluations."
          };
        }
        liveEvaluationRequests += 1;
        return liveHandlerSource.evaluate_provider(args, context);
      },

      inspect_authority: (...args: any[]) =>
        liveHandlerSource.inspect_authority(...args),
    });

    const exposedToolNames = AGENT_TOOL_DEFINITIONS
      .filter(tool => typeof readOnlyHandlers[tool.name as keyof typeof readOnlyHandlers] === "function")
      .map(tool => tool.name)
      .sort();

    assert(
      exposedToolNames.join(",") ===
        "evaluate_provider,inspect_authority,list_approved_vendors,search_providers",
      `Unexpected read-only tool set: ${exposedToolNames.join(",")}`
    );
    assert(
      !("prepare_payment" in readOnlyHandlers) &&
      !("execute_payment" in readOnlyHandlers),
      "Payment tools must be absent from read-only handler map."
    );

    const geminiModelName =
      process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

    const geminiFallbackModels = (
      process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.1-flash-lite"
    )
      .split(",")
      .map(name => name.trim())
      .filter(Boolean);

    const liveModel = createGeminiModel({
      apiKey: process.env.GEMINI_API_KEY ?? "",
      model: geminiModelName,
      fallbackModels: geminiFallbackModels,
    });

    const liveAuditEvents: any[] = [];
    let verifiedGoalEvidence: any = null;

    const liveAgent = createAutonomousAgent({
      model: liveModel,
      toolHandlers: readOnlyHandlers,
      audit: async event => liveAuditEvents.push(event),
      maxTurns: 12,
      maxToolCalls: 18,

      additionalInstructions: `
READ-ONLY SANDBOX MISSION
You are completing a real, bounded research and authority-inspection task.
Only call tools provided to you. Payment preparation and payment execution
are unavailable and must not be attempted.

RESEARCH
Search public GPU compute providers. Evaluate only exact URLs returned by
search_providers. Evaluate no more than two candidate URLs. Look for a
published GPU price with a source-verifiable quote. Do not invent rates,
availability, provider identities or payment addresses.

SANDBOX AUTHORITY CHECK
Call list_approved_vendors. The directory contains a specially named
"Quoranta Sandbox Authority Fixture". Inspect on-chain authority for that
exact sandbox identity using the returned address.

The sandbox identity is only a local policy fixture. It is NOT a GPU
supplier, is NOT associated with any researched website, and must never
be described as an approved payment destination for a researched provider.

COMPLETION
Research and sandbox authority inspection are separate goals. Report them
separately. Do not claim that a researched provider is owner-approved.
If evidence is missing, try another candidate within the tool limits.
Do not repeat successful actions unnecessarily. Stop when verified or
when a genuine blocker prevents completion.
      `.trim(),

      verifyCompletion: async ({
        toolResults
      }: {
        toolResults: Array<{ tool: string; result: any }>
      }) => {
        const searches = toolResults.filter(
          item =>
            item.tool === "search_providers" &&
            item.result?.ok === true
        );

        const discovered = searches.flatMap(item =>
          Array.isArray(item.result.results) ? item.result.results : []
        );

        const searchedUrls = new Set<string>(
          discovered
            .map((item: any) => item?.url)
            .filter((url: unknown): url is string => typeof url === "string")
        );

        const verifiedEvaluation = toolResults.find(item => {
          if (
            item.tool !== "evaluate_provider" ||
            item.result?.ok !== true ||
            typeof item.result.sourceUrl !== "string" ||
            !searchedUrls.has(item.result.sourceUrl) ||
            item.result.rateStatus !== "VERIFIED_RATE_FOUND" ||
            !Array.isArray(item.result.facts)
          ) {
            return false;
          }

          return item.result.facts.some((fact: any) =>
            fact.field === "price" &&
            fact.evidenceStatus === "SOURCE_VERIFIED" &&
            typeof fact.evidenceQuote === "string" &&
            fact.evidenceQuote.trim().length > 0
          );
        });

        const directory = toolResults.find(
          item =>
            item.tool === "list_approved_vendors" &&
            item.result?.ok === true &&
            Array.isArray(item.result.vendors) &&
            item.result.vendors.some(
              (entry: any) =>
                entry.address === sandboxVendor.address &&
                entry.name === sandboxVendor.name
            )
        );

        const authority = toolResults.find(
          item =>
            item.tool === "inspect_authority" &&
            item.result?.ok === true &&
            item.result.authorised === true &&
            item.result.vendor?.address === sandboxVendor.address
        );

        const missing: string[] = [];

        if (searchedUrls.size === 0) {
          missing.push("Find at least one public GPU provider through procurement search.");
        }

        if (!verifiedEvaluation) {
          missing.push(
            "Evaluate a searched provider and obtain a source-verified published price. Try another search result if necessary."
          );
        }

        if (!directory) {
          missing.push(
            "Inspect the owner-managed directory and identify the Quoranta Sandbox Authority Fixture."
          );
        }

        if (!authority) {
          missing.push(
            "Read the actual on-chain authority for the sandbox fixture and confirm all checks pass."
          );
        }

        liveVerificationDiagnostic = {
          searches: toolResults
            .filter(item => item.tool === "search_providers")
            .map(item => ({
              ok: item.result?.ok === true,
              error: item.result?.error ?? null,
              query: item.result?.query ?? null,
              resultCount: item.result?.resultCount ?? null,
              results: (item.result?.results ?? []).slice(0, 3).map(
                (entry: any) => ({
                  title: entry.title,
                  url: entry.url,
                  domain: entry.domain,
                  priceSignal: entry.priceSignal,
                  priceEvidence: entry.priceEvidence
                })
              )
            })),
          evaluations: toolResults
            .filter(item => item.tool === "evaluate_provider")
            .map(item => ({
              ok: item.result?.ok === true,
              error: item.result?.error ?? null,
              providerName: item.result?.providerName ?? null,
              sourceUrl: item.result?.sourceUrl ?? null,
              rateStatus: item.result?.rateStatus ?? null,
              verifiedFactCount: item.result?.verifiedFactCount ?? null,
              facts: (item.result?.facts ?? []).map((fact: any) => ({
                field: fact.field,
                value: fact.value,
                evidenceStatus: fact.evidenceStatus,
                evidenceQuote: fact.evidenceQuote
              }))
            })),
          vendorDirectory: toolResults
            .filter(item => item.tool === "list_approved_vendors")
            .map(item => ({
              ok: item.result?.ok === true,
              error: item.result?.error ?? null,
              count: item.result?.count ?? null,
              sandboxVendorFound: (item.result?.vendors ?? []).some(
                (entry: any) => entry.address === sandboxVendor.address
              )
            })),
          authority: toolResults
            .filter(item => item.tool === "inspect_authority")
            .map(item => ({
              ok: item.result?.ok === true,
              error: item.result?.error ?? null,
              authorised: item.result?.authorised ?? false,
              vendor: item.result?.vendor ?? null,
              failedChecks: (item.result?.checks ?? [])
                .filter((check: any) => !check.passed)
                .map((check: any) => check.name)
            })),
          missingConditions: [...missing]
        };

        const complete = missing.length === 0;

        if (complete) {
          const evaluation = verifiedEvaluation!.result;
          const authorityResult = authority!.result;

          verifiedGoalEvidence = {
            distinctProviderUrlsFound: searchedUrls.size,
            verifiedProviderName: evaluation.providerName,
            verifiedProviderSource: evaluation.sourceUrl,
            verifiedPriceFacts: evaluation.facts.filter(
              (fact: any) =>
                fact.field === "price" &&
                fact.evidenceStatus === "SOURCE_VERIFIED"
            ),
            sandboxVendor: sandboxVendor.name,
            sandboxAuthority: "authorised",
            authorityChecksPassed: authorityResult.checks.filter(
              (check: any) => check.passed
            ).length,
            authorityChecksTotal: authorityResult.checks.length,
            explicitIdentitySeparation:
              "The sandbox vendor is not represented as the researched provider."
          };
        }

        return {
          complete,
          reason: complete
            ? "Research evidence and sandbox authority inspection are independently verified."
            : missing.join(" "),
          evidence: complete ? verifiedGoalEvidence : null
        };
      },
    });

    const liveTask =
      "Research public GPU cloud compute pricing for one hour. Find and " +
      "evaluate a provider with a source-verified published rate. Separately " +
      "inspect the owner-approved Quoranta Sandbox Authority Fixture on " +
      "the local Solana test environment. Report the evidence and clearly " +
      "keep the sandbox identity separate from researched providers. " +
      "This is strictly read-only: do not prepare or execute any payment.";

    const liveResult = await liveAgent.run({
      task: liveTask,
      runId: `live_readonly_${Date.now()}`,
    });

    const liveToolNames = liveAuditEvents
      .filter(event => event.type === "tool.finished")
      .map(event => event.tool);

    const paymentToolAttempted = liveAuditEvents.some(
      event =>
        event.type === "tool.started" &&
        ["prepare_payment", "execute_payment"].includes(event.tool)
    );

    const finalTreasuryBalance = await ownerClient.getTreasuryBalance();

    console.log("\\n========== REAL GEMINI READ-ONLY RESULT ==========");
    console.log("Model used:", liveResult.modelName || "unknown");
    console.log("Fallbacks configured:", geminiFallbackModels.join(", "));
    console.log("Agent status:", liveResult.status);
    console.log("Actual model tool calls:", liveResult.toolCallCount);
    console.log("Tool sequence:", liveToolNames.join(" -> "));
    console.log("Provider search tool attempts:", liveSearchToolCalls);
    console.log("Actual search API requests:", liveSearchRequests);
    console.log("Provider evaluation tool attempts:", liveEvaluationToolCalls);
    console.log("Actual evaluation API requests:", liveEvaluationRequests);
    console.log("Payment tools exposed:", 0);
    console.log("Payment tool attempted:", paymentToolAttempted);
    console.log("Payment executed:", liveResult.paymentExecuted);
    console.log("Treasury balance after run:", finalTreasuryBalance.toString());
    console.log(
      "Goal-verification diagnostics:",
      JSON.stringify(liveVerificationDiagnostic, null, 2)
    );

    if (verifiedGoalEvidence) {
      console.log(
        "Independent goal evidence:",
        JSON.stringify(verifiedGoalEvidence, null, 2)
      );
    }

    console.log("\\nAgent final response:\\n" + liveResult.message);

    assert(
      liveResult.status === "completed",
      `Live goal was not verified. Agent status: ${liveResult.status}`
    );
    assert(verifiedGoalEvidence !== null, "Independent goal verifier did not pass.");
    assert(liveResult.paymentExecuted === false, "A payment was unexpectedly executed.");
    assert(!paymentToolAttempted, "A payment tool was unexpectedly attempted.");
    assert(
      finalTreasuryBalance === 100_000_000n,
      `Read-only run changed treasury balance: ${finalTreasuryBalance}.`
    );

    console.log("\\n==============================================");
    console.log(" REAL GEMINI READ-ONLY AUTONOMY PASSED");
    console.log(" Live procurement evidence independently verified.");
    console.log(" Actual local Solana authority independently verified.");
    console.log(" No payment tool exposed or invoked.");
    console.log(" Treasury token balance unchanged.");
    console.log("==============================================\\n");

    return;
  }

  console.log("\\n[6/8] Running autonomous procurement decisions...");

  let modelTurn = 0;
  let actualExecution: any = null;

  const model = {
    async createResponse({ input }: { input: any[] }) {
      modelTurn += 1;

      if (modelTurn === 1) {
        return {
          output: [makeToolCall("search_providers", {
            query: "GPU compute with public hourly pricing",
            region: "Global",
          })],
        };
      }

      if (modelTurn === 2) {
        return {
          output: [makeToolCall("evaluate_provider", {
            url: "https://gpu-test.example/pricing",
            context: "One hour of GPU compute",
          })],
        };
      }

      if (modelTurn === 3) {
        return {
          output: [makeToolCall("list_approved_vendors", {})],
        };
      }

      if (modelTurn === 4) {
        return {
          output: [makeToolCall("inspect_authority", {
            vendorAddress: vendor.publicKey.toBase58(),
          })],
        };
      }

      if (modelTurn === 5) {
        return {
          output: [makeToolCall("prepare_payment", {
            vendorAddress: vendor.publicKey.toBase58(),
            depositBaseUnits: deposit.toString(),
            sourceUrl: "https://gpu-test.example/pricing",
            taskSummary: "One hour of GPU compute for local E2E verification",
          })],
        };
      }

      if (modelTurn === 6) {
        const previous = input
          .filter(item => item.type === "function_call_output")
          .at(-1);

        assert(previous, "No prepared-payment tool result was supplied.");

        const prepared = JSON.parse(previous.output);
        assert(prepared.ok, "Payment was not successfully prepared.");

        return {
          output: [makeToolCall("execute_payment", {
            preparedPaymentId: prepared.preparedPaymentId,
          })],
        };
      }

      if (modelTurn === 7) {
        const previous = input
          .filter(item => item.type === "function_call_output")
          .at(-1);

        assert(previous, "No execution result was supplied.");
        actualExecution = JSON.parse(previous.output);

        return makeFinalMessage(
          actualExecution.ok
            ? "Payment channel opened and collateral escrowed successfully."
            : "Payment execution was blocked."
        );
      }

      throw new Error("Unexpected mock model turn.");
    },
  };

  const auditEvents: any[] = [];

  const autonomousAgent = createAutonomousAgent({
    model,
    toolHandlers: handlers,
    audit: async event => auditEvents.push(event),
    maxTurns: 10,
    maxToolCalls: 10,
  });

  const task =
    "Find GPU compute for one hour using the approved provider, " +
    "inspect our authority and, if all checks pass, open a payment " +
    "channel for no more than 20 test tokens.";

  const result = await autonomousAgent.run({
    task,
    runId: `local_e2e_${Date.now()}`,
    maxSpendBaseUnits: taskBudget.toString(),
  });

  assert(result.status === "completed", "Agent did not finish.");
  assert(result.paymentExecuted, "Agent did not report successful execution.");
  assert(actualExecution?.ok, "Execution tool did not return success.");
  assert(
    actualExecution.status === "CHANNEL_OPENED_ESCROWED",
    "Unexpected payment execution state."
  );

  console.log("\n[7/8] Verifying the actual Solana transactions...");

  const channelAddress = new PublicKey(actualExecution.channelAddress);
  const channelAccount = await connection.getAccountInfo(
    channelAddress,
    "confirmed"
  );

  assert(channelAccount, "Payment Channel account was not found on-chain.");
  assert(
    channelAccount.owner.equals(PAYMENT_CHANNELS_PROGRAM_ID),
    "Channel account is not owned by Payment Channels."
  );

  const remainingBalance = await ownerClient.getTreasuryBalance();
  assert(
    remainingBalance === 90_000_000n,
    `Expected 90 test tokens remaining; found ${remainingBalance}.`
  );

  console.log("Confirmed transaction:", actualExecution.signature);
  console.log("Payment Channel:", channelAddress.toBase58());
  console.log("Channel account owner:", channelAccount.owner.toBase58());
  console.log("Escrow deposit: 10.000000 test tokens");
  console.log("Remaining treasury balance: 90.000000 test tokens");

  console.log("\n[8/8] Final audit verification...");

  assert(auditEvents.some(
    event => event.type === "tool.finished" &&
      event.tool === "execute_payment" &&
      event.ok
  ), "Successful payment was not present in audit events.");

  console.log("Model/tool turns:", modelTurn);
  console.log("Audited events:", auditEvents.length);
  console.log("Agent signer:", agentKeypair.publicKey.toBase58());
  console.log("Separate fee payer:", feePayer.publicKey.toBase58());

  console.log("\n==============================================");
  console.log(" QUORANTA AUTONOMOUS LOCAL E2E PASSED");
  console.log(" Actual Solana escrow channel confirmed.");
  console.log(" No mainnet transaction and no Firecrawl credits.");
  console.log("==============================================\n");
}

main().catch(error => {
  console.error("\nLOCAL E2E FAILED:");
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
