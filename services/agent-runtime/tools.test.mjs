import test from "node:test";
import assert from "node:assert/strict";

import { Keypair, PublicKey } from "@solana/web3.js";

import { createAgentToolHandlers } from "./tools.mjs";

const TEST_PROCUREMENT_TOKEN =
  "test-procurement-bearer-token-0123456789";

function makeFixture(overrides = {}) {
  const treasuryOwner = Keypair.generate().publicKey;
  const agent = Keypair.generate();
  const feePayer = Keypair.generate();
  const treasury = Keypair.generate().publicKey;
  const mint = Keypair.generate().publicKey;
  const vendorAddress = Keypair.generate().publicKey.toBase58();
  const tokenProgram = Keypair.generate().publicKey;

  let opens = 0;

  const client = {
    treasuryOwner,
    treasury,
    mint,
    tokenProgramId: tokenProgram,
    feePayer,
    connection: {},
    openChannel: async ({ vendor, deposit }) => {
      opens += 1;
      return {
        signature: "confirmed_test_signature",
        channel: Keypair.generate().publicKey,
        requestReceipt: Keypair.generate().publicKey,
        vendor,
        deposit
      };
    }
  };

  const snapshot = {
    treasuryOwner: treasuryOwner.toBase58(),
    treasury: {
      address: treasury.toBase58(),
      owner: treasuryOwner.toBase58(),
      mint: mint.toBase58(),
      tokenProgram: tokenProgram.toBase58(),
      paused: false
    },
    agentPolicy: {
      treasury: treasury.toBase58(),
      agent: agent.publicKey.toBase58(),
      active: true,
      maxChannelDepositBaseUnits: "900",
      expiresAt: String(Math.floor(Date.now() / 1000) + 3600)
    },
    vendorPolicy: {
      treasury: treasury.toBase58(),
      vendor: vendorAddress,
      active: true
    },
    treasuryTokenAccountOwner: treasury.toBase58(),
    treasuryBalanceBaseUnits: "1000",
    tokenDecimals: 6,
    feePayerLamports: "100000000"
  };

  const state = {
    snapshot: { ...snapshot },
    opens: () => opens,
    vendorAddress
  };

  const approvedVendors = [{
    name: "Approved GPU Provider",
    address: vendorAddress,
    domains: ["provider.example"]
  }];

  const fetchImpl = async (url, options) => {
    assert.equal(
      options?.headers?.Authorization,
      `Bearer ${TEST_PROCUREMENT_TOKEN}`
    );

    if (url.endsWith("/v1/procurement/search")) {
      return new Response(JSON.stringify({
        query: "GPU compute",
        retrievedAt: new Date().toISOString(),
        cacheHit: false,
        resultCount: 1,
        results: [{
          title: "GPU pricing",
          url: "https://provider.example/pricing",
          domain: "provider.example",
          evidenceText: "$2.00/GPU/hr",
          priceEvidence: ["$2.00/GPU/hr"],
          priceSignal: "EXPLICIT_RATE"
        }]
      }), { status: 200 });
    }

    return new Response(JSON.stringify({
      providerName: "Approved GPU Provider",
      sourceUrl: "https://provider.example/pricing",
      pageTitle: "GPU pricing",
      retrievedAt: new Date().toISOString(),
      cacheHit: false,
      rateStatus: "VERIFIED_RATE_FOUND",
      verifiedFactCount: 1,
      facts: [{
        field: "price",
        value: "$2.00/GPU/hr",
        evidenceStatus: "SOURCE_VERIFIED",
        evidenceQuote: "GPU compute costs $2.00/GPU/hr."
      }],
      disclaimer: "Published price is not a binding quote."
    }), { status: 200 });
  };

  const authorityReader = async () => structuredClone(state.snapshot);

  const handlers = createAgentToolHandlers({
    client,
    agent,
    approvedVendors,
    procurementApiUrl: "http://procurement.test",
    procurementApiBearerToken: TEST_PROCUREMENT_TOKEN,
    maxAutonomousDepositBaseUnits: "800",
    fetchImpl,
    authorityReader,
    ...overrides
  });

  return {
    handlers,
    state,
    client,
    agent,
    vendorAddress,
    openCount: () => opens
  };
}

test("agent procurement client rejects a missing service bearer token", () => {
  assert.throws(
    () => makeFixture({ procurementApiBearerToken: "" }),
    /procurement API bearer token/
  );
});

async function research(fixture, runId = "test_run_research_001") {
  const context = {
    runId,
    task: "Find a GPU provider for a bounded procurement task.",
    maxSpendBaseUnits: "700"
  };

  await fixture.handlers.search_providers({
    query: "GPU compute pricing",
    region: "Global"
  }, context);

  await fixture.handlers.evaluate_provider({
    url: "https://provider.example/pricing",
    context: context.task
  }, context);

  return context;
}

test("vendor directory exposes only preconfigured owner-approved identities", async () => {
  const fixture = makeFixture();
  const result = await fixture.handlers.list_approved_vendors();

  assert.equal(result.ok, true);
  assert.equal(result.count, 1);
  assert.equal(result.vendors[0].address, fixture.vendorAddress);
});

test("provider evaluation must follow search in the same run", async () => {
  const fixture = makeFixture();

  await assert.rejects(
    fixture.handlers.evaluate_provider({
      url: "https://provider.example/pricing",
      context: "GPU compute"
    }, {
      runId: "unresearched_run_001",
      task: "Research a GPU provider."
    }),
    /returned by search_providers/
  );
});

test("payment preparation requires a verified provider source and valid authority", async () => {
  const fixture = makeFixture();
  const context = await research(fixture);

  const authority = await fixture.handlers.inspect_authority({
    vendorAddress: fixture.vendorAddress
  }, context);

  assert.equal(authority.authorised, true);

  const prepared = await fixture.handlers.prepare_payment({
    vendorAddress: fixture.vendorAddress,
    depositBaseUnits: "500",
    sourceUrl: "https://provider.example/pricing",
    taskSummary: "Purchase approved GPU compute capacity"
  }, context);

  assert.equal(prepared.ok, true);
  assert.equal(prepared.status, "PREPARED_NOT_SUBMITTED");
  assert.equal(prepared.depositBaseUnits, "500");
  assert.ok(prepared.preparedPaymentId);
  assert.equal(fixture.openCount(), 0);
});

test("payment preparation rejects a deposit above the user's task ceiling", async () => {
  const fixture = makeFixture();
  const context = await research(fixture);

  await assert.rejects(
    fixture.handlers.prepare_payment({
      vendorAddress: fixture.vendorAddress,
      depositBaseUnits: "701",
      sourceUrl: "https://provider.example/pricing",
      taskSummary: "Purchase GPU compute capacity"
    }, context),
    /user's task spending ceiling/
  );
});

test("payment preparation rejects arbitrary vendor addresses and unapproved domains", async () => {
  const fixture = makeFixture();
  const context = await research(fixture);

  await assert.rejects(
    fixture.handlers.prepare_payment({
      vendorAddress: Keypair.generate().publicKey.toBase58(),
      depositBaseUnits: "100",
      sourceUrl: "https://provider.example/pricing",
      taskSummary: "Purchase GPU compute capacity"
    }, context),
    /not owner-approved/
  );

  await assert.rejects(
    fixture.handlers.prepare_payment({
      vendorAddress: fixture.vendorAddress,
      depositBaseUnits: "100",
      sourceUrl: "https://other-provider.example/pricing",
      taskSummary: "Purchase GPU compute capacity"
    }, context),
    /domain does not match/
  );
});

test("payment execution rechecks live policy and opens one channel", async () => {
  const fixture = makeFixture();
  const context = await research(fixture);

  const prepared = await fixture.handlers.prepare_payment({
    vendorAddress: fixture.vendorAddress,
    depositBaseUnits: "500",
    sourceUrl: "https://provider.example/pricing",
    taskSummary: "Purchase approved GPU compute capacity"
  }, context);

  const result = await fixture.handlers.execute_payment({
    preparedPaymentId: prepared.preparedPaymentId
  }, context);

  assert.equal(result.ok, true);
  assert.equal(result.status, "CHANNEL_OPENED_ESCROWED");
  assert.equal(result.confirmed, true);
  assert.equal(result.signature, "confirmed_test_signature");
  assert.equal(fixture.openCount(), 1);

  const second = await fixture.handlers.execute_payment({
    preparedPaymentId: prepared.preparedPaymentId
  }, context);

  assert.equal(second.ok, false);
  assert.equal(second.retryAllowed, false);
  assert.equal(fixture.openCount(), 1);
});

test("execution refuses a vendor policy revoked after preparation", async () => {
  const fixture = makeFixture();
  const context = await research(fixture);

  const prepared = await fixture.handlers.prepare_payment({
    vendorAddress: fixture.vendorAddress,
    depositBaseUnits: "500",
    sourceUrl: "https://provider.example/pricing",
    taskSummary: "Purchase approved GPU compute capacity"
  }, context);

  fixture.state.snapshot.vendorPolicy.active = false;

  const result = await fixture.handlers.execute_payment({
    preparedPaymentId: prepared.preparedPaymentId
  }, context);

  assert.equal(result.ok, false);
  assert.equal(result.status, "AUTHORITY_CHANGED");
  assert.equal(fixture.openCount(), 0);
});

test("inspection blocks a paused treasury", async () => {
  const fixture = makeFixture();
  fixture.state.snapshot.treasury.paused = true;

  const result = await fixture.handlers.inspect_authority({
    vendorAddress: fixture.vendorAddress
  }, { runId: "paused_run_001" });

  assert.equal(result.authorised, false);
  assert.ok(result.checks.some(
    check => check.name === "treasury_not_paused" && !check.passed
  ));
});
