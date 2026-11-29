import { createServer } from "node:http";
import { appendFile, chmod, mkdir, readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

import {
  Connection,
  PublicKey
} from "@solana/web3.js";

import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID
} from "@solana/spl-token";

import {
  loadKeypair,
  QuorantaAgentClient
} from "../../packages/quoranta-sdk/src/index.ts";

import { createAutonomousAgent } from "./agent.mjs";
import { createGeminiModel } from "./gemini.mjs";
import { createAgentToolHandlers } from "./tools.mjs";
import { createAgentHttpServer } from "./http.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function readKeypairPath(name: string) {
  const path = resolve(required(name));
  return path;
}

async function loadProtectedKeypair(name: string) {
  const path = readKeypairPath(name);
  const metadata = await stat(path);

  if ((metadata.mode & 0o077) !== 0) {
    throw new Error(
      `${name} file must not be group/world accessible. Run chmod 600 on ${path}.`
    );
  }

  return loadKeypair(path);
}

function decodeTreasuryId(value: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("QUORANTA_TREASURY_ID must be exactly 64 hex characters.");
  }
  return Uint8Array.from(Buffer.from(value, "hex"));
}

function parseVendorDirectory(value: string) {
  const parsed = JSON.parse(value);

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error(
      "QUORANTA_VENDOR_DIRECTORY_JSON must contain at least one owner-approved vendor."
    );
  }

  return parsed;
}

async function appendAudit(path: string, event: unknown) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await appendFile(path, JSON.stringify(event) + "\n", {
    encoding: "utf8",
    mode: 0o600
  });
  await chmod(path, 0o600);
}

async function main() {
  if (process.env.AGENT_RUNTIME_ENABLED !== "true") {
    const port = Number(process.env.PORT || process.env.AGENT_PORT || 10000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("PORT must be a valid TCP port.");
    }

    const readinessServer = createServer((req, res) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");

      if (req.method === "GET" && req.url?.split("?")[0] === "/healthz") {
        const body = JSON.stringify({
          status: "ok",
          service: "quoranta-agent-runtime",
          executionEnabled: false,
          reason: "Waiting for verified public Solana deployment and signing configuration.",
        });
        res.writeHead(200, { "Content-Length": Buffer.byteLength(body) });
        res.end(body);
        return;
      }

      if (req.method === "POST" && req.url?.split("?")[0] === "/v1/agent/run") {
        const body = JSON.stringify({
          error: "Agent execution is disabled until the public Solana program, treasury, mint and delegated signers are verified.",
        });
        res.writeHead(503, { "Content-Length": Buffer.byteLength(body) });
        res.end(body);
        return;
      }

      const body = JSON.stringify({ error: "Route not found." });
      res.writeHead(404, { "Content-Length": Buffer.byteLength(body) });
      res.end(body);
    });

    readinessServer.listen(port, "0.0.0.0", () => {
      console.log(`[agent-runtime] Readiness mode listening on port ${port}; financial execution is disabled.`);
    });
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.on(signal, () => readinessServer.close(() => process.exit(0)));
    }
    return;
  }

  const rpcUrl = required("SOLANA_RPC_URL");
  const geminiApiKey = required("GEMINI_API_KEY");
  const bearerToken = required("AGENT_API_BEARER_TOKEN");
  const procurementApiBearerToken =
    required("PROCUREMENT_API_BEARER_TOKEN");

  if (procurementApiBearerToken.length < 32) {
    throw new Error(
      "PROCUREMENT_API_BEARER_TOKEN must contain at least 32 characters."
    );
  }

  if (bearerToken.length < 32) {
    throw new Error("AGENT_API_BEARER_TOKEN must contain at least 32 characters.");
  }

  const treasuryOwner = new PublicKey(
    required("QUORANTA_TREASURY_OWNER_PUBLIC_KEY")
  );
  const treasuryId = decodeTreasuryId(
    required("QUORANTA_TREASURY_ID")
  );
  const mint = new PublicKey(required("QUORANTA_MINT"));

  const maximumDeposit = required(
    "QUORANTA_MAX_AUTONOMOUS_DEPOSIT_BASE_UNITS"
  );

  if (!/^[1-9][0-9]*$/.test(maximumDeposit)) {
    throw new Error(
      "QUORANTA_MAX_AUTONOMOUS_DEPOSIT_BASE_UNITS must be a positive integer."
    );
  }

  const agentKeypair = await loadProtectedKeypair(
    "QUORANTA_AGENT_KEYPAIR_PATH"
  );
  const feePayer = await loadProtectedKeypair(
    "QUORANTA_FEE_PAYER_KEYPAIR_PATH"
  );

  if (agentKeypair.publicKey.equals(feePayer.publicKey)) {
    throw new Error(
      "Use distinct delegated-agent and fee-payer keypairs."
    );
  }

  const connection = new Connection(rpcUrl, "confirmed");
  const mintAccount = await connection.getAccountInfo(mint, "confirmed");

  if (!mintAccount) {
    throw new Error("Configured token mint does not exist on the selected RPC.");
  }

  const tokenProgramId = mintAccount.owner.equals(TOKEN_2022_PROGRAM_ID)
    ? TOKEN_2022_PROGRAM_ID
    : mintAccount.owner.equals(TOKEN_PROGRAM_ID)
      ? TOKEN_PROGRAM_ID
      : null;

  if (!tokenProgramId) {
    throw new Error("Configured mint is not owned by SPL Token or Token-2022.");
  }

  const idlPath = resolve(
    ROOT,
    "apps/mobile/src/idl/quoranta_controller.json"
  );

  const idl = JSON.parse(await readFile(idlPath, "utf8"));

  const client = new QuorantaAgentClient({
    connection,
    treasuryOwner,
    feePayer,
    mint,
    treasuryId,
    tokenProgramId,
    idl
  });

  const vendorDirectory = parseVendorDirectory(
    required("QUORANTA_VENDOR_DIRECTORY_JSON")
  );

  const configuredProcurementApiUrl = process.env.PROCUREMENT_API_URL?.trim() || "http://127.0.0.1:8787";
  const procurementApiUrl = configuredProcurementApiUrl.includes("://")
    ? configuredProcurementApiUrl
    : `http://${configuredProcurementApiUrl}`;

  const geminiModelName =
    process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  const geminiFallbackModels = (
    process.env.GEMINI_FALLBACK_MODELS ?? "gemini-3.1-flash-lite"
  )
    .split(",")
    .map(name => name.trim())
    .filter(Boolean);

  const model = createGeminiModel({
    apiKey: geminiApiKey,
    model: geminiModelName,
    fallbackModels: geminiFallbackModels
  });

  const handlers = createAgentToolHandlers({
    client,
    agent: agentKeypair,
    approvedVendors: vendorDirectory,
    procurementApiUrl,
    procurementApiBearerToken,
    maxAutonomousDepositBaseUnits: maximumDeposit,
    minFeePayerLamports:
      process.env.QUORANTA_MIN_FEE_PAYER_LAMPORTS || "10000000"
  });

  const auditPath = resolve(
    process.env.AGENT_AUDIT_PATH ||
    `${homedir()}/.quoranta-agent-audit.jsonl`
  );

  const agent = createAutonomousAgent({
    model,
    toolHandlers: handlers,
    audit: event => appendAudit(auditPath, event),
    maxTurns: 8,
    maxToolCalls: 12
  });

  const server = createAgentHttpServer({
    agent,
    bearerToken,
    maxSpendBaseUnits: maximumDeposit,
    rateLimitMax: Number(process.env.AGENT_RATE_LIMIT_MAX || 5)
  });

  const port = Number(process.env.PORT || process.env.AGENT_PORT || 8789);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("AGENT_PORT must be a valid TCP port.");
  }

  server.listen(port, "0.0.0.0", () => {
    console.log("============================================");
    console.log(" QUORANTA AUTONOMOUS AGENT RUNTIME");
    console.log("============================================");
    console.log(`Listening on port ${port}`);
    console.log(`Model priority: ${[geminiModelName, ...geminiFallbackModels].join(" -> ")}`);
    console.log(`Treasury owner: ${treasuryOwner.toBase58()}`);
    console.log(`Treasury: ${client.treasury.toBase58()}`);
    console.log(`Agent signer: ${agentKeypair.publicKey.toBase58()}`);
    console.log(`Fee payer: ${feePayer.publicKey.toBase58()}`);
    console.log(`Approved vendors configured: ${vendorDirectory.length}`);
    console.log("Payment execution: delegated, on-chain-policy bounded");
    console.log("============================================");
  });
}

main().catch(error => {
  console.error(
    "[agent-runtime] Startup failed:",
    error instanceof Error ? error.message : "unknown error"
  );
  process.exitCode = 1;
});
