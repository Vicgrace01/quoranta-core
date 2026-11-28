import { randomBytes, randomUUID } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { getAccount, getMint } from "@solana/spl-token";

import {
  deriveAgentPolicy,
  deriveVendorPolicy
} from "../../packages/quoranta-sdk/src/index.ts";

const MAX_U64 = (1n << 64n) - 1n;

function asString(value) {
  return value?.toString?.() ?? String(value ?? "");
}

function publicKeyString(value) {
  return value?.toBase58?.() ?? String(value ?? "");
}

function normaliseDomain(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "");
}

function parseAmount(value, label) {
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value)
  ) {
    throw new Error(`${label} must be a positive integer string.`);
  }

  const amount = BigInt(value);

  if (amount > MAX_U64) {
    throw new Error(`${label} exceeds the Solana u64 limit.`);
  }

  return amount;
}

function createVendorDirectory(records) {
  const seenAddresses = new Set();

  return records.map(record => {
    const name = String(record?.name ?? "").trim();
    const address = new PublicKey(record?.address).toBase58();
    const domains = Array.isArray(record?.domains)
      ? record.domains.map(normaliseDomain).filter(Boolean)
      : [];

    if (!name || domains.length === 0) {
      throw new Error(
        `Approved vendor ${address} needs a name and at least one exact domain.`
      );
    }

    if (seenAddresses.has(address)) {
      throw new Error(`Duplicate approved vendor address: ${address}`);
    }

    if (
      domains.some(domain =>
        domain.includes("*") ||
        domain.includes(" ") ||
        domain.includes("@")
      )
    ) {
      throw new Error(`Invalid domain in approved vendor ${name}.`);
    }

    seenAddresses.add(address);
    return { name, address, domains };
  });
}

function sourceMatchesVendor(sourceUrl, vendor) {
  let hostname;

  try {
    const url = new URL(sourceUrl);
    if (url.protocol !== "https:" || url.username || url.password) {
      return false;
    }
    hostname = normaliseDomain(url.hostname);
  } catch {
    return false;
  }

  return vendor.domains.some(domain =>
    hostname === domain || hostname.endsWith(`.${domain}`)
  );
}

function makeSession() {
  return {
    searchResults: new Map(),
    evaluations: new Map()
  };
}

async function defaultAuthorityReader({ client, agent, vendorAddress }) {
  const accounts = client.program.account;

  const [treasury, agentPolicy, vendorPolicy, tokenAccount, mint, feePayerLamports] =
    await Promise.all([
      accounts.treasury.fetch(client.treasury),
      accounts.agentPolicy.fetch(
        deriveAgentPolicy(client.treasury, agent.publicKey)
      ),
      accounts.vendorPolicy.fetch(
        deriveVendorPolicy(
          client.treasury,
          new PublicKey(vendorAddress)
        )
      ),
      getAccount(
        client.connection,
        client.treasuryTokenAccount,
        "confirmed",
        client.tokenProgramId
      ),
      getMint(
        client.connection,
        client.mint,
        "confirmed",
        client.tokenProgramId
      ),
      client.connection.getBalance(client.feePayer.publicKey, "confirmed")
    ]);

  return {
    treasuryOwner: client.treasuryOwner.toBase58(),
    treasury: {
      address: client.treasury.toBase58(),
      owner: publicKeyString(treasury.owner),
      mint: publicKeyString(treasury.mint),
      tokenProgram: publicKeyString(treasury.tokenProgram),
      paused: Boolean(treasury.paused)
    },
    agentPolicy: {
      treasury: publicKeyString(agentPolicy.treasury),
      agent: publicKeyString(agentPolicy.agent),
      active: Boolean(agentPolicy.active),
      maxChannelDepositBaseUnits: asString(agentPolicy.maxChannelDeposit),
      expiresAt: asString(agentPolicy.expiresAt)
    },
    vendorPolicy: {
      treasury: publicKeyString(vendorPolicy.treasury),
      vendor: publicKeyString(vendorPolicy.vendor),
      active: Boolean(vendorPolicy.active)
    },
    treasuryTokenAccountOwner: publicKeyString(tokenAccount.owner),
    treasuryBalanceBaseUnits: tokenAccount.amount.toString(),
    tokenDecimals: mint.decimals,
    feePayerLamports: String(feePayerLamports)
  };
}

function checkAuthority(snapshot, client, agent, vendorAddress, minimumFeePayerLamports) {
  const now = BigInt(Math.floor(Date.now() / 1000));

  const checks = [
    {
      name: "treasury_owner_matches",
      passed: snapshot.treasuryOwner === client.treasuryOwner.toBase58()
    },
    {
      name: "treasury_address_matches",
      passed: snapshot.treasury?.address === client.treasury.toBase58()
    },
    {
      name: "treasury_owner_account_matches",
      passed: snapshot.treasury?.owner === client.treasuryOwner.toBase58()
    },
    {
      name: "treasury_mint_matches",
      passed: snapshot.treasury?.mint === client.mint.toBase58()
    },
    {
      name: "treasury_token_program_matches",
      passed: snapshot.treasury?.tokenProgram === client.tokenProgramId.toBase58()
    },
    {
      name: "treasury_not_paused",
      passed: snapshot.treasury?.paused === false
    },
    {
      name: "agent_policy_belongs_to_treasury",
      passed: snapshot.agentPolicy?.treasury === client.treasury.toBase58()
    },
    {
      name: "agent_policy_matches_signer",
      passed: snapshot.agentPolicy?.agent === agent.publicKey.toBase58()
    },
    {
      name: "agent_policy_active",
      passed: snapshot.agentPolicy?.active === true
    },
    {
      name: "agent_policy_not_expired",
      passed: BigInt(snapshot.agentPolicy?.expiresAt ?? "0") > now
    },
    {
      name: "vendor_policy_belongs_to_treasury",
      passed: snapshot.vendorPolicy?.treasury === client.treasury.toBase58()
    },
    {
      name: "vendor_policy_matches_vendor",
      passed: snapshot.vendorPolicy?.vendor === vendorAddress
    },
    {
      name: "vendor_policy_active",
      passed: snapshot.vendorPolicy?.active === true
    },
    {
      name: "treasury_token_account_owned_by_treasury",
      passed: snapshot.treasuryTokenAccountOwner === client.treasury.toBase58()
    },
    {
      name: "fee_payer_has_operating_lamports",
      passed: BigInt(snapshot.feePayerLamports ?? "0") >= minimumFeePayerLamports
    }
  ];

  return {
    authorised: checks.every(check => check.passed),
    checks,
    snapshot
  };
}

export function createAgentToolHandlers({
  client,
  agent,
  approvedVendors,
  procurementApiUrl,
  procurementApiBearerToken,
  maxAutonomousDepositBaseUnits,
  minFeePayerLamports = "10000000",
  fetchImpl = globalThis.fetch,
  authorityReader = defaultAuthorityReader
}) {
  if (!client || !agent || !client.connection) {
    throw new Error("Quoranta client and delegated agent signer are required.");
  }

  if (typeof procurementApiUrl !== "string" || !procurementApiUrl.startsWith("http")) {
    throw new Error("A procurement API URL is required.");
  }

  if (
    typeof procurementApiBearerToken !== "string" ||
    procurementApiBearerToken.length < 32
  ) {
    throw new Error(
      "A procurement API bearer token of at least 32 characters is required."
    );
  }

  const vendors = createVendorDirectory(approvedVendors ?? []);
  const globalMax = parseAmount(
    maxAutonomousDepositBaseUnits ?? "0",
    "Server autonomous deposit limit"
  );
  const minimumFeeLamports = BigInt(minFeePayerLamports);

  if (globalMax <= 0n) {
    throw new Error("The server autonomous deposit limit must be positive.");
  }

  const sessions = new Map();
  const preparedPayments = new Map();
  const executionAttempts = new Map();

  function getSession(runId) {
    if (!runId) throw new Error("Missing agent run ID.");

    if (!sessions.has(runId)) {
      if (sessions.size >= 100) {
        sessions.delete(sessions.keys().next().value);
      }
      sessions.set(runId, makeSession());
    }

    return sessions.get(runId);
  }

  function findVendor(address) {
    let canonical;

    try {
      canonical = new PublicKey(address).toBase58();
    } catch {
      return null;
    }

    return vendors.find(vendor => vendor.address === canonical) ?? null;
  }

  async function postProcurement(path, body) {
    const response = await fetchImpl(
      `${procurementApiUrl.replace(/\/+$/, "")}${path}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${procurementApiBearerToken}`
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(75_000)
      }
    );

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        typeof payload?.error === "string"
          ? payload.error
          : `Procurement API failed with HTTP ${response.status}.`
      );
    }

    return payload;
  }

  async function readAndCheckAuthority(vendorAddress) {
    const snapshot = await authorityReader({
      client,
      agent,
      vendorAddress
    });

    return checkAuthority(
      snapshot,
      client,
      agent,
      vendorAddress,
      minimumFeeLamports
    );
  }

  return {
    async list_approved_vendors() {
      return {
        ok: true,
        count: vendors.length,
        vendors: vendors.map(vendor => ({
          name: vendor.name,
          address: vendor.address,
          approvedDomains: vendor.domains
        })),
        note:
          "This is the owner-managed vendor directory. The corresponding on-chain vendor policy must also be active."
      };
    },

    async search_providers(args, context) {
      const query = String(args?.query ?? "").trim();
      const region = String(args?.region ?? "").trim();

      if (query.length < 3 || query.length > 300) {
        throw new Error("Provider search query must be between 3 and 300 characters.");
      }

      const payload = await postProcurement(
        "/v1/procurement/search",
        { query, region }
      );

      if (!Array.isArray(payload?.results)) {
        throw new Error("Procurement service returned an invalid search result.");
      }

      const session = getSession(context.runId);

      for (const result of payload.results) {
        if (typeof result.url === "string") {
          session.searchResults.set(result.url, result);
        }
      }

      return {
        ok: true,
        query: payload.query,
        retrievedAt: payload.retrievedAt,
        cacheHit: payload.cacheHit === true,
        cacheAgeMs: payload.cacheAgeMs ?? 0,
        resultCount: payload.resultCount,
        priorEvidence: payload.priorEvidence ?? {
          available: false,
          matchCount: 0,
          matches: []
        },
        results: payload.results.map(result => ({
          title: result.title,
          url: result.url,
          domain: result.domain,
          evidenceText: result.evidenceText,
          priceEvidence: result.priceEvidence,
          priceSignal: result.priceSignal
        })),
        disclaimer: payload.disclaimer
      };
    },

    async evaluate_provider(args, context) {
      const url = String(args?.url ?? "").trim();
      const session = getSession(context.runId);

      if (!session.searchResults.has(url)) {
        throw new Error(
          "Evaluate only a provider URL returned by search_providers in this agent run."
        );
      }

      const payload = await postProcurement(
        "/v1/procurement/evaluate",
        {
          url,
          context: String(args?.context ?? context.task).slice(0, 240)
        }
      );

      if (!Array.isArray(payload?.facts)) {
        throw new Error("Provider extraction returned an invalid fact list.");
      }

      session.evaluations.set(url, payload);

      return {
        ok: true,
        providerName: payload.providerName,
        sourceUrl: payload.sourceUrl,
        pageTitle: payload.pageTitle,
        retrievedAt: payload.retrievedAt,
        cacheHit: payload.cacheHit === true,
        cacheAgeMs: payload.cacheAgeMs ?? 0,
        rateStatus: payload.rateStatus,
        facts: payload.facts,
        verifiedFactCount: payload.verifiedFactCount,
        disclaimer: payload.disclaimer
      };
    },

    async inspect_authority(args) {
      const vendor = findVendor(args?.vendorAddress);

      if (!vendor) {
        return {
          ok: false,
          authorised: false,
          error: "Vendor address is not in the owner-approved directory."
        };
      }

      const result = await readAndCheckAuthority(vendor.address);

      return {
        ok: true,
        authorised: result.authorised,
        vendor: {
          name: vendor.name,
          address: vendor.address
        },
        checks: result.checks,
        treasury: {
          address: result.snapshot.treasury.address,
          balanceBaseUnits: result.snapshot.treasuryBalanceBaseUnits,
          mint: result.snapshot.treasury.mint,
          paused: result.snapshot.treasury.paused
        },
        agentPolicy: {
          active: result.snapshot.agentPolicy.active,
          maxChannelDepositBaseUnits:
            result.snapshot.agentPolicy.maxChannelDepositBaseUnits,
          expiresAt: result.snapshot.agentPolicy.expiresAt
        },
        tokenDecimals: result.snapshot.tokenDecimals
      };
    },

    async prepare_payment(args, context) {
      const vendor = findVendor(args?.vendorAddress);

      if (!vendor) {
        throw new Error("Payment blocked: vendor is not owner-approved.");
      }

      const sourceUrl = String(args?.sourceUrl ?? "").trim();
      const taskSummary = String(args?.taskSummary ?? "").trim();

      if (taskSummary.length < 5 || taskSummary.length > 500) {
        throw new Error("Payment task summary must be between 5 and 500 characters.");
      }

      if (!sourceMatchesVendor(sourceUrl, vendor)) {
        throw new Error(
          "Payment blocked: source domain does not match the owner-approved vendor identity."
        );
      }

      const session = getSession(context.runId);
      const searched = session.searchResults.get(sourceUrl);
      const evaluation = session.evaluations.get(sourceUrl);

      if (!searched || !evaluation) {
        throw new Error(
          "Payment blocked: this provider must be searched and evaluated during the current agent run."
        );
      }

      const priceFacts = (evaluation.facts ?? []).filter(
        fact =>
          fact.field === "price" &&
          fact.evidenceStatus === "SOURCE_VERIFIED" &&
          typeof fact.evidenceQuote === "string"
      );

      if (
        evaluation.rateStatus !== "VERIFIED_RATE_FOUND" ||
        priceFacts.length === 0
      ) {
        throw new Error(
          "Payment blocked: no source-verified published rate was found. Do not infer a price."
        );
      }

      const deposit = parseAmount(
        args?.depositBaseUnits,
        "Payment deposit"
      );

      if (!context.maxSpendBaseUnits) {
        throw new Error(
          "Payment blocked: the user must supply an explicit per-task spending ceiling in token base units."
        );
      }

      const taskMax = parseAmount(
        context.maxSpendBaseUnits,
        "User task spending ceiling"
      );

      if (deposit > taskMax) {
        throw new Error("Payment blocked: deposit exceeds the user's task spending ceiling.");
      }

      if (deposit > globalMax) {
        throw new Error("Payment blocked: deposit exceeds the server's autonomous spending limit.");
      }

      const authority = await readAndCheckAuthority(vendor.address);

      if (!authority.authorised) {
        const failed = authority.checks
          .filter(check => !check.passed)
          .map(check => check.name);

        throw new Error(
          `Payment blocked by live authority checks: ${failed.join(", ")}`
        );
      }

      const policyMax = BigInt(
        authority.snapshot.agentPolicy.maxChannelDepositBaseUnits
      );
      const treasuryBalance = BigInt(
        authority.snapshot.treasuryBalanceBaseUnits
      );

      if (deposit > policyMax) {
        throw new Error("Payment blocked: deposit exceeds the on-chain agent cap.");
      }

      if (deposit > treasuryBalance) {
        throw new Error("Payment blocked: treasury has insufficient token collateral.");
      }

      const id = `prep_${randomUUID()}`;
      const expiresAt = Date.now() + 120_000;
      const requestId = randomBytes(32);

      const prepared = {
        id,
        runId: context.runId,
        vendor,
        deposit,
        sourceUrl,
        taskSummary,
        requestId,
        expiresAt,
        status: "prepared",
        evidence: priceFacts.map(fact => ({
          value: fact.value,
          quote: fact.evidenceQuote
        })),
        sourceRetrievedAt: evaluation.retrievedAt
      };

      preparedPayments.set(id, prepared);

      return {
        ok: true,
        status: "PREPARED_NOT_SUBMITTED",
        preparedPaymentId: id,
        expiresAt: new Date(expiresAt).toISOString(),
        vendor: {
          name: vendor.name,
          address: vendor.address
        },
        depositBaseUnits: deposit.toString(),
        userTaskCeilingBaseUnits: taskMax.toString(),
        onchainAgentCeilingBaseUnits: policyMax.toString(),
        treasuryBalanceBaseUnits: treasuryBalance.toString(),
        evidence: prepared.evidence,
        sourceUrl,
        sourceRetrievedAt: evaluation.retrievedAt,
        priceDisclaimer:
          "A published provider rate is source evidence, not a binding quote or confirmation of availability. The payment deposit is separately bounded by the user's explicit budget and on-chain authority.",
        note: "No transaction has been submitted. Execute only after reviewing this preparation."
      };
    },

    async execute_payment(args, context) {
      const id = String(args?.preparedPaymentId ?? "");
      const prepared = preparedPayments.get(id);

      if (!prepared || prepared.runId !== context.runId) {
        return {
          ok: false,
          status: "NOT_FOUND",
          error: "Prepared payment was not found in this agent run."
        };
      }

      if (executionAttempts.has(context.runId)) {
        return {
          ok: false,
          status: "EXECUTION_ALREADY_ATTEMPTED",
          retryAllowed: false,
          error: "A payment execution has already been attempted in this run."
        };
      }

      if (prepared.status !== "prepared") {
        return {
          ok: false,
          status: prepared.status,
          retryAllowed: false,
          error: "Prepared payment is no longer executable."
        };
      }

      if (Date.now() >= prepared.expiresAt) {
        prepared.status = "expired";
        return {
          ok: false,
          status: "EXPIRED",
          error: "Prepared payment expired. Reinspect authority and prepare again."
        };
      }

      // Lock the run before awaiting network calls. A concurrent tool request
      // cannot submit a second channel for this run.
      executionAttempts.set(context.runId, {
        preparedPaymentId: id,
        status: "preflight"
      });
      prepared.status = "executing";

      try {
        // Never trust preparation-time policy or balance snapshots.
        const authority = await readAndCheckAuthority(prepared.vendor.address);

        if (!authority.authorised) {
          prepared.status = "blocked";
          executionAttempts.get(context.runId).status = "blocked";
          return {
            ok: false,
            status: "AUTHORITY_CHANGED",
            retryAllowed: false,
            failedChecks: authority.checks
              .filter(check => !check.passed)
              .map(check => check.name)
          };
        }

        const deposit = prepared.deposit;
        const policyMax = BigInt(
          authority.snapshot.agentPolicy.maxChannelDepositBaseUnits
        );
        const treasuryBalance = BigInt(
          authority.snapshot.treasuryBalanceBaseUnits
        );

        if (
          deposit > policyMax ||
          deposit > treasuryBalance ||
          deposit > globalMax ||
          deposit > parseAmount(context.maxSpendBaseUnits, "User task spending ceiling")
        ) {
          prepared.status = "blocked";
          executionAttempts.get(context.runId).status = "blocked";

          return {
            ok: false,
            status: "SPENDING_LIMIT_CHANGED",
            retryAllowed: false,
            error: "The payment no longer fits the current spending limits."
          };
        }

        executionAttempts.get(context.runId).status = "submitting";

        const opened = await client.openChannel({
          agent,
          vendor: new PublicKey(prepared.vendor.address),
          deposit,
          gracePeriod: 3_600,
          requestId: prepared.requestId
        });

        prepared.status = "channel_opened";
        executionAttempts.get(context.runId).status = "confirmed";

        let remainingBalance = null;
        try {
          const after = await authorityReader({
            client,
            agent,
            vendorAddress: prepared.vendor.address
          });
          remainingBalance = after.treasuryBalanceBaseUnits;
        } catch {
          // The confirmed transaction remains the result; balance refresh is auxiliary.
        }

        return {
          ok: true,
          status: "CHANNEL_OPENED_ESCROWED",
          confirmed: true,
          signature: opened.signature,
          channelAddress: opened.channel.toBase58(),
          requestReceipt: opened.requestReceipt.toBase58(),
          vendor: {
            name: prepared.vendor.name,
            address: prepared.vendor.address
          },
          depositBaseUnits: deposit.toString(),
          remainingTreasuryBalanceBaseUnits: remainingBalance,
          settlementStatus: "AWAITING_VENDOR_VOUCHER_AND_SETTLEMENT",
          note:
            "The channel is confirmed and collateral is in escrow. The vendor has not yet received payout."
        };
      } catch (error) {
        // A submission error can be ambiguous if the RPC accepted the
        // transaction but confirmation failed. Do not automatically retry.
        prepared.status = "execution_outcome_unknown";
        executionAttempts.get(context.runId).status = "outcome_unknown";

        return {
          ok: false,
          status: "EXECUTION_OUTCOME_UNKNOWN",
          retryAllowed: false,
          error: error instanceof Error
            ? error.message
            : "Payment execution failed. Reconcile the chain before retrying."
        };
      }
    }
  };
}
