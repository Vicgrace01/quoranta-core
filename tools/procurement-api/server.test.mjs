import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProcurementServer } from "./server.mjs";

async function withServer(options, callback) {
  // Isolate ordinary tests from the persistent user cache.
  // Cache-persistence tests pass an explicit shared cacheDir.
  const ownsCacheDir = !options.cacheDir;
  const cacheDir = options.cacheDir
    ?? await mkdtemp(join(tmpdir(), "quoranta-test-cache-"));

  const server = createProcurementServer({
    ...options,
    allowUnauthenticated: options.allowUnauthenticated ?? true,
    geminiApiKey: options.geminiApiKey ?? "",
    cacheDir,
  });

  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    await callback(baseUrl);
  } finally {
    server.closeAllConnections?.();

    if (server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }

    if (ownsCacheDir) {
      await rm(cacheDir, { recursive: true, force: true });
    }
  }
}

function mockResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("procurement API requires a valid bearer token outside test mode", async () => {
  assert.throws(
    () => createProcurementServer({
      apiKey: "test-firecrawl-key",
      allowUnauthenticated: false
    }),
    /PROCUREMENT_API_BEARER_TOKEN must contain at least 32 characters/
  );

  const token = "test-procurement-bearer-token-0123456789";
  let firecrawlCalls = 0;

  await withServer({
    apiKey: "test-firecrawl-key",
    bearerToken: token,
    allowUnauthenticated: false,
    fetchImpl: async () => {
      firecrawlCalls += 1;
      return mockResponse({
        success: true,
        data: [{
          title: "Authenticated Test Provider",
          url: "https://authenticated.example/pricing",
          description: "GPU compute",
          markdown: "# Pricing\\nGPU compute costs $2.40 per hour."
        }]
      });
    }
  }, async base => {
    const health = await fetch(base + "/healthz");
    const healthBody = await health.json();

    assert.equal(health.status, 200);
    assert.equal(healthBody.procurementAuthenticationRequired, true);

    const request = () => fetch(base + "/v1/procurement/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "Authenticated GPU procurement" })
    });

    const missing = await request();
    assert.equal(missing.status, 401);

    const wrong = await fetch(base + "/v1/procurement/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer incorrect-token"
      },
      body: JSON.stringify({ query: "Authenticated GPU procurement" })
    });
    assert.equal(wrong.status, 401);

    const correct = await fetch(base + "/v1/procurement/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ query: "Authenticated GPU procurement" })
    });

    assert.equal(correct.status, 200);
    const body = await correct.json();
    assert.equal(body.resultCount, 1);
  });

  assert.equal(firecrawlCalls, 1);
});

test("health reports service availability without revealing credentials", async () => {
  await withServer({ apiKey: "test-secret" }, async (base) => {
    const response = await fetch(`${base}/healthz`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, "ok");
    assert.equal(body.firecrawlConfigured, true);
    assert.equal(JSON.stringify(body).includes("test-secret"), false);
  });
});

test("search requests Firecrawl markdown and returns source-linked price evidence", async () => {
  let capturedRequest;

  const fetchImpl = async (url, options) => {
    capturedRequest = { url, options };
    return mockResponse({
      success: true,
      data: [
        {
          title: "Example GPU Provider",
          url: "https://provider.example/pricing",
          description: "GPU compute services",
          markdown:
            "# Pricing\n\nGPU instance available for $2.40 per hour. Monthly options are available.",
        },
        {
          title: "Example No-Price Provider",
          url: "https://another.example/services",
          description: "GPU compute offerings.",
          markdown: "# Services\n\nContact sales for current rates.",
        },
      ],
    });
  };

  await withServer({ apiKey: "test-secret", fetchImpl }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "GPU compute with hourly pricing",
        region: "Nigeria and global",
      }),
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.resultCount, 2);
    assert.equal(body.results[0].url, "https://provider.example/pricing");
    assert.equal(body.results[0].contentBasis, "full_page_markdown");
    assert.equal(body.results[0].priceSignal, "EXPLICIT_RATE");
    assert.match(body.results[0].priceEvidence[0], /\$2\.40 per hour/);
    assert.equal(body.results[1].priceSignal, "NO_RATE_EXTRACTED");
    assert.equal(body.results[1].priceEvidence.length, 0);
    assert.ok(body.disclaimer);

    assert.equal(capturedRequest.url, "https://api.firecrawl.dev/v2/search");
    assert.equal(capturedRequest.options.headers.Authorization, "Bearer test-secret");

    const providerRequest = JSON.parse(capturedRequest.options.body);
    assert.equal(providerRequest.limit, 6);
    assert.deepEqual(providerRequest.sources, ["web"]);
    assert.deepEqual(providerRequest.scrapeOptions.formats, ["markdown"]);
    assert.equal(providerRequest.scrapeOptions.onlyMainContent, true);
  });
});

test("invalid query is rejected before calling Firecrawl", async () => {
  let called = false;

  await withServer({
    apiKey: "test-secret",
    fetchImpl: async () => {
      called = true;
      return mockResponse({});
    },
  }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "  " }),
    });

    assert.equal(response.status, 400);
    assert.equal(called, false);
  });
});

test("missing Firecrawl credentials return a safe configuration error", async () => {
  await withServer({ apiKey: "" }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "GPU compute providers" }),
    });

    const body = await response.json();

    assert.equal(response.status, 503);
    assert.match(body.error, /not configured/i);
  });
});

test("per-client rate limit prevents repeated searches", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return mockResponse({ success: true, data: [] });
  };

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    rateLimitMax: 1,
  }, async (base) => {
    const request = () => fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "GPU compute providers" }),
    });

    const first = await request();
    const second = await request();

    assert.equal(first.status, 200);
    assert.equal(second.status, 429);
    assert.equal(calls, 1);
  });
});


test("free credits and review ratings are not price evidence", async () => {
  const fetchImpl = async () => mockResponse({
    success: true,
    data: [{
      title: "Cloud provider comparison",
      url: "https://directory.example/cloud",
      description: "Provider comparison",
      markdown:
        "Google Free ($300 in free credits). Rating: 4.4 out of 5 stars. See customer reviews.",
    }],
  });

  await withServer({ apiKey: "test-secret", fetchImpl }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "Cloud GPU providers" }),
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.results[0].priceSignal, "NO_RATE_EXTRACTED");
    assert.deepEqual(body.results[0].priceEvidence, []);
  });
});

test("recurring rate evidence is retained and duplicate domains are removed", async () => {
  const fetchImpl = async () => mockResponse({
    success: true,
    data: [
      {
        title: "GPU pricing",
        url: "https://cloud.example/pricing",
        markdown: "NVIDIA L40S costs USD 2.17/hr.",
      },
      {
        title: "GPU comparison",
        url: "https://cloud.example/compare",
        markdown: "NVIDIA A40 costs USD 2.23/hr.",
      },
      {
        title: "Second provider",
        url: "https://another.example/gpu",
        markdown: "H100 instances start at $1.89 per hour.",
      },
    ],
  });

  await withServer({ apiKey: "test-secret", fetchImpl }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "Hourly GPU providers" }),
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.resultCount, 2);
    assert.equal(body.results[0].priceSignal, "EXPLICIT_RATE");
    assert.match(body.results[0].priceEvidence[0], /USD 2\.17\/hr/i);
    assert.equal(body.results[1].priceSignal, "EXPLICIT_RATE");
    assert.match(body.results[1].priceEvidence[0], /\$1\.89 per hour/i);
  });
});


test("structured extraction returns only facts grounded in scraped Markdown", async () => {
  let captured;

  const fetchImpl = async (url, options) => {
    captured = { url, options };

    return mockResponse({
      success: true,
      data: {
        json: {
          providerName: "Momo Cloud",
          serviceSummary: "GPU cloud services",
          facts: [
            {
              field: "gpu_model",
              value: "NVIDIA L40S",
              evidenceQuote: "NVIDIA L40S has 48 GB memory"
            },
            {
              field: "memory",
              value: "48 GB",
              evidenceQuote: "has 48 GB memory and costs"
            },
            {
              field: "price",
              value: "USD 2.17/hr",
              evidenceQuote: "costs USD 2.17/hr in Tanzania"
            },
            {
              field: "region",
              value: "Tanzania",
              evidenceQuote: "2.17/hr in Tanzania"
            },
            {
              field: "price",
              value: "USD 0.10/hr",
              evidenceQuote: "USD 0.10/hr"
            }
          ]
        },
        markdown:
          "NVIDIA L40S has 48 GB memory and costs USD 2.17/hr in Tanzania.",
        metadata: {
          title: "Momo Cloud GPU Pricing"
        }
      }
    });
  };

  await withServer({ apiKey: "test-secret", fetchImpl }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://cloud.example/pricing",
        context: "GPU compute with hourly pricing"
      })
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.providerName, "Momo Cloud");
    assert.equal(body.facts.length, 5);
    assert.equal(body.verifiedFactCount, 5);
    assert.equal(
      body.facts.filter(fact =>
        fact.field === "price" && fact.value === "USD 2.17/hr"
      ).length,
      1
    );
    assert.equal(body.discardedFactCount, 1);
    assert.equal(body.rateStatus, "VERIFIED_RATE_FOUND");

    const price = body.facts.find(fact => fact.field === "price");
    assert.equal(price.value, "USD 2.17/hr");
    assert.equal(price.evidenceStatus, "SOURCE_VERIFIED");
    assert.match(price.evidenceQuote, /USD 2\.17\/hr/);

    assert.equal(captured.url, "https://api.firecrawl.dev/v2/scrape");
    assert.equal(captured.options.headers.Authorization, "Bearer test-secret");

    const request = JSON.parse(captured.options.body);
    assert.equal(request.url, "https://cloud.example/pricing");
    assert.equal(request.onlyMainContent, true);
    assert.equal(request.timeout, 65_000);
    assert.equal(request.formats[0].type, "json");
    assert.ok(request.formats[0].schema.properties.facts);
    assert.equal(request.formats[1], "markdown");
  });
});


test("deterministic extraction recovers model-specific GPU rates omitted by structured output", async () => {
  const fetchImpl = async () => mockResponse({
    success: true,
    data: {
      json: {
        providerName: "Marketplace comparison",
        serviceSummary: "GPU marketplace comparison",
        facts: [
          {
            field: "memory",
            value: "48 GB",
            evidenceQuote: "L40S offers 48 GB GDDR6"
          }
        ]
      },
      markdown:
        "# H100 vs L40S pricing\n" +
        "H100 from **$2.85/GPU/hr**. " +
        "L40S from **$0.80/GPU/hr**. " +
        "Google Free ($300 in free credits). Rating 4.4 out of 5 stars.",
      metadata: { title: "H100 vs L40S pricing" }
    }
  });

  await withServer({ apiKey: "test-secret", fetchImpl }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://gpuperhour.example/compare",
        context: "Compare H100 and L40S GPU hourly rates"
      })
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.rateStatus, "VERIFIED_RATE_FOUND");

    const prices = body.facts.filter(fact => fact.field === "price");

    assert.equal(prices.length, 2);

    const h100 = prices.find(fact => fact.productLabel === "H100");
    const l40s = prices.find(fact => fact.productLabel === "L40S");

    assert.ok(h100);
    assert.ok(l40s);
    assert.equal(h100.value, "$2.85/GPU/hr");
    assert.equal(l40s.value, "$0.80/GPU/hr");

    for (const price of prices) {
      assert.equal(price.evidenceStatus, "SOURCE_VERIFIED");
      assert.equal(price.extractionMethod, "DETERMINISTIC_MARKDOWN");
      assert.match(price.evidenceQuote, new RegExp(
        price.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      ));
    }

    const intervals = body.facts.filter(
      fact => fact.field === "billing_interval"
    );
    assert.equal(intervals.length, 2);
    assert.ok(intervals.some(fact => fact.productLabel === "H100"));
    assert.ok(intervals.some(fact => fact.productLabel === "L40S"));
  });
});

test("structured extraction blocks private and non-HTTPS targets", async () => {
  let called = false;

  await withServer({
    apiKey: "test-secret",
    fetchImpl: async () => {
      called = true;
      return mockResponse({});
    }
  }, async (base) => {
    for (const url of [
      "http://127.0.0.1/admin",
      "https://localhost/private",
      "https://192.168.1.1/config",
      "https://example.local/"
    ]) {
      const response = await fetch(`${base}/v1/procurement/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url })
      });

      assert.equal(response.status, 400);
    }

    assert.equal(called, false);
  });
});

test("structured extraction refuses facts when source Markdown is absent", async () => {
  const fetchImpl = async () => mockResponse({
    success: true,
    data: {
      json: {
        providerName: "Provider",
        serviceSummary: "A service",
        facts: []
      },
      metadata: { title: "Provider" }
    }
  });

  await withServer({ apiKey: "test-secret", fetchImpl }, async (base) => {
    const response = await fetch(`${base}/v1/procurement/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "https://provider.example/pricing" })
    });

    assert.equal(response.status, 502);
  });
});


test("search cache persists across server restarts and works without API credentials", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "quoranta-search-cache-"));
  let now = 1_800_000_000_000;
  let firecrawlCalls = 0;
  let originalRetrievedAt;

  const fetchImpl = async () => {
    firecrawlCalls += 1;
    return mockResponse({
      success: true,
      data: [{
        title: "Cached GPU Provider",
        url: "https://cached-search.example/pricing",
        description: "GPU compute services",
        markdown: "# Pricing\nGPU compute costs $2.25/GPU/hr."
      }]
    });
  };

  const requestSearch = async (base) => {
    const response = await fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "GPU compute pricing",
        region: "Nigeria and global providers"
      })
    });

    return {
      status: response.status,
      body: await response.json()
    };
  };

  try {
    await withServer({
      apiKey: "test-secret",
      fetchImpl,
      cacheDir,
      cacheTtlMs: 60_000,
      clock: () => now
    }, async (base) => {
      const result = await requestSearch(base);

      assert.equal(result.status, 200);
      assert.equal(result.body.cacheHit, false);
      assert.equal(result.body.cacheAgeMs, 0);
      assert.equal(result.body.resultCount, 1);

      originalRetrievedAt = result.body.retrievedAt;
    });

    now += 4_000;

    // A new server instance with no API key must still serve the cached result.
    await withServer({
      apiKey: "",
      cacheDir,
      cacheTtlMs: 60_000,
      clock: () => now
    }, async (base) => {
      const result = await requestSearch(base);

      assert.equal(result.status, 200);
      assert.equal(result.body.cacheHit, true);
      assert.equal(result.body.cacheAgeMs, 4_000);
      assert.equal(result.body.retrievedAt, originalRetrievedAt);
      assert.equal(result.body.results[0].title, "Cached GPU Provider");
    });

    assert.equal(firecrawlCalls, 1);
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
});

test("provider evaluation cache persists across server restarts", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "quoranta-evaluation-cache-"));
  let now = 1_800_000_100_000;
  let firecrawlCalls = 0;
  let originalRetrievedAt;

  const fetchImpl = async () => {
    firecrawlCalls += 1;
    return mockResponse({
      success: true,
      data: {
        json: {
          providerName: "Cached GPU Provider",
          serviceSummary: "Hourly GPU compute",
          facts: []
        },
        markdown:
          "# GPU Pricing\n" +
          "NVIDIA L40S costs $2.17/GPU/hr. " +
          "Ready in minutes. No monthly commitment.",
        metadata: { title: "GPU Pricing" }
      }
    });
  };

  const requestEvaluation = async (base) => {
    const response = await fetch(`${base}/v1/procurement/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://cached-provider.example/pricing",
        context: "Compare GPU hourly pricing"
      })
    });

    return {
      status: response.status,
      body: await response.json()
    };
  };

  try {
    await withServer({
      apiKey: "test-secret",
      fetchImpl,
      cacheDir,
      cacheTtlMs: 60_000,
      clock: () => now
    }, async (base) => {
      const result = await requestEvaluation(base);

      assert.equal(result.status, 200);
      assert.equal(result.body.cacheHit, false);
      assert.equal(result.body.cacheAgeMs, 0);
      assert.equal(result.body.rateStatus, "VERIFIED_RATE_FOUND");
      assert.ok(result.body.facts.some(
        fact => fact.field === "price" && fact.value === "$2.17/GPU/hr"
      ));

      originalRetrievedAt = result.body.retrievedAt;
    });

    now += 2_500;

    await withServer({
      apiKey: "",
      cacheDir,
      cacheTtlMs: 60_000,
      clock: () => now
    }, async (base) => {
      const result = await requestEvaluation(base);

      assert.equal(result.status, 200);
      assert.equal(result.body.cacheHit, true);
      assert.equal(result.body.cacheAgeMs, 2_500);
      assert.equal(result.body.retrievedAt, originalRetrievedAt);
      assert.equal(result.body.providerName, "Cached GPU Provider");
    });

    assert.equal(firecrawlCalls, 1);
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
});

test("expired search cache is refreshed instead of being reused", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "quoranta-expired-cache-"));
  let now = 1_800_000_200_000;
  let firecrawlCalls = 0;

  const fetchImpl = async () => {
    firecrawlCalls += 1;
    const title = firecrawlCalls === 1
      ? "Old Provider Listing"
      : "Fresh Provider Listing";

    return mockResponse({
      success: true,
      data: [{
        title,
        url: "https://expiry-provider.example/pricing",
        description: "GPU compute services",
        markdown: "# Pricing\nGPU compute costs $1.90/GPU/hr."
      }]
    });
  };

  const requestSearch = async (base) => {
    const response = await fetch(`${base}/v1/procurement/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "GPU compute price" })
    });

    return {
      status: response.status,
      body: await response.json()
    };
  };

  try {
    await withServer({
      apiKey: "test-secret",
      fetchImpl,
      cacheDir,
      cacheTtlMs: 1_000,
      clock: () => now
    }, async (base) => {
      const result = await requestSearch(base);
      assert.equal(result.status, 200);
      assert.equal(result.body.cacheHit, false);
      assert.equal(result.body.results[0].title, "Old Provider Listing");
    });

    now += 1_001;

    await withServer({
      apiKey: "test-secret",
      fetchImpl,
      cacheDir,
      cacheTtlMs: 1_000,
      clock: () => now
    }, async (base) => {
      const result = await requestSearch(base);
      assert.equal(result.status, 200);
      assert.equal(result.body.cacheHit, false);
      assert.equal(result.body.results[0].title, "Fresh Provider Listing");
    });

    assert.equal(firecrawlCalls, 2);
  } finally {
    await rm(cacheDir, { recursive: true, force: true });
  }
});


test("deterministic extraction recognises GPU models inside per-hour rates", async () => {
  const fetchImpl = async () => mockResponse({
    success: true,
    data: {
      json: {
        providerName: "Example GPU Provider",
        serviceSummary: "GPU compute pricing",
        facts: []
      },
      markdown:
        "# GPU pricing\n" +
        "NVIDIA H100 SXM instance costs $3.49 per H100 SXM GPU-hour.\n" +
        "NVIDIA L40S instance costs $0.80 per L40S GPU-hour.\n" +
        "Separate account information and support terms.\n\n" +
        "Google Free ($300 in free credits). Rating 4.4 out of 5 stars.",
      metadata: { title: "GPU pricing" }
    }
  });

  await withServer({ apiKey: "test-secret", fetchImpl }, async base => {
    const response = await fetch(`${base}/v1/procurement/evaluate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: "https://gpu-rates.example/pricing",
        context: "Compare H100 SXM and L40S hourly GPU prices"
      })
    });

    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.rateStatus, "VERIFIED_RATE_FOUND");

    const prices = body.facts.filter(fact => fact.field === "price");
    assert.equal(prices.length, 2);

    const h100 = prices.find(fact => fact.productLabel === "H100 SXM");
    const l40s = prices.find(fact => fact.productLabel === "L40S");

    assert.ok(h100);
    assert.ok(l40s);

    assert.equal(h100.value, "$3.49/GPU/hr");
    assert.equal(l40s.value, "$0.80/GPU/hr");

    assert.match(h100.evidenceQuote, /\$3\.49 per H100 SXM GPU-hour/);
    assert.match(l40s.evidenceQuote, /\$0\.80 per L40S GPU-hour/);

    for (const price of prices) {
      assert.equal(price.evidenceStatus, "SOURCE_VERIFIED");
      assert.equal(price.extractionMethod, "DETERMINISTIC_MARKDOWN");
    }

    const intervals = body.facts.filter(
      fact => fact.field === "billing_interval"
    );

    assert.equal(intervals.length, 2);
    assert.ok(intervals.some(fact => fact.productLabel === "H100 SXM"));
    assert.ok(intervals.some(fact => fact.productLabel === "L40S"));
  });
});

function createMemorySupabase() {
  const cacheRows = new Map();
  const evidenceRows = new Map();
  let nextEvidenceId = 0;

  return {
    from(table) {
      const store = table === "procurement_cache"
        ? cacheRows
        : evidenceRows;

      const filters = {};
      let input;

      function persist() {
        const rows = Array.isArray(input) ? input : [input];
        const saved = [];

        for (const row of rows) {
          const key = table === "procurement_cache"
            ? row.cache_key
            : row.cache_key + "|" + row.source_url + "|" + row.content_sha256;

          const value = structuredClone(row);

          if (table === "procurement_evidence" && !value.id) {
            value.id = "evidence-" + (++nextEvidenceId);
          }

          store.set(key, value);
          saved.push(structuredClone(value));
        }

        return saved;
      }

      const query = {
        select() {
          return query;
        },
        eq(column, value) {
          filters[column] = value;
          return query;
        },
        async maybeSingle() {
          const row = store.get(filters.cache_key);
          return {
            data: row ? structuredClone(row) : null,
            error: null
          };
        },
        upsert(values) {
          input = values;
          return query;
        },
        then(resolve, reject) {
          return Promise.resolve()
            .then(() => ({ data: persist(), error: null }))
            .then(resolve, reject);
        }
      };

      return query;
    },
    cacheRows,
    evidenceRows
  };
}

test("Supabase L2 shares procurement search across server instances", async () => {
  const supabase = createMemorySupabase();
  let now = 1_800_100_000_000;
  let firecrawlCalls = 0;

  const fetchImpl = async () => {
    firecrawlCalls++;
    return mockResponse({
      success: true,
      data: [{
        title: "Shared GPU Provider",
        url: "https://shared-provider.example/pricing",
        description: "GPU compute services",
        markdown: "# Pricing\\nGPU compute costs $2.40/GPU/hr."
      }]
    });
  };

  const request = async base => {
    const response = await fetch(base + "/v1/procurement/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "Shared GPU procurement pricing",
        region: "Nigeria"
      })
    });
    return { status: response.status, body: await response.json() };
  };

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    supabaseClient: supabase,
    cacheTtlMs: 60_000,
    clock: () => now
  }, async base => {
    const result = await request(base);
    assert.equal(result.status, 200);
    assert.equal(result.body.cacheHit, false);
    assert.equal(result.body.cacheLayer, "origin");
  });

  assert.equal(supabase.cacheRows.size, 1);
  assert.equal(supabase.evidenceRows.size, 1);

  now += 4_000;

  await withServer({
    apiKey: "",
    supabaseClient: supabase,
    cacheTtlMs: 60_000,
    clock: () => now
  }, async base => {
    const result = await request(base);
    assert.equal(result.status, 200);
    assert.equal(result.body.cacheHit, true);
    assert.equal(result.body.cacheLayer, "supabase");
    assert.equal(result.body.cacheAgeMs, 4_000);
    assert.equal(result.body.results[0].title, "Shared GPU Provider");
  });

  assert.equal(firecrawlCalls, 1);
});

test("Supabase cache rejects tampered response bodies and refreshes from origin", async () => {
  const supabase = createMemorySupabase();
  let firecrawlCalls = 0;

  const fetchImpl = async () => {
    firecrawlCalls++;
    return mockResponse({
      success: true,
      data: [{
        title: firecrawlCalls === 1 ? "Original Provider" : "Fresh Provider",
        url: "https://integrity-provider.example/pricing",
        description: "GPU compute services",
        markdown: "# Pricing\\nGPU compute costs $2.40/GPU/hr."
      }]
    });
  };

  const request = async base => {
    const response = await fetch(base + "/v1/procurement/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "Integrity GPU procurement pricing" })
    });
    return { status: response.status, body: await response.json() };
  };

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    supabaseClient: supabase
  }, async base => {
    const result = await request(base);
    assert.equal(result.body.results[0].title, "Original Provider");
  });

  const [cacheKey, row] = [...supabase.cacheRows.entries()][0];
  row.response_body.results[0].title = "Tampered Provider";
  supabase.cacheRows.set(cacheKey, row);

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    supabaseClient: supabase
  }, async base => {
    const result = await request(base);
    assert.equal(result.status, 200);
    assert.equal(result.body.cacheHit, false);
    assert.equal(result.body.results[0].title, "Fresh Provider");
  });

  assert.equal(firecrawlCalls, 2);
});

test("Supabase outage does not block a valid Firecrawl procurement result", async () => {
  let firecrawlCalls = 0;
  const unavailableSupabase = {
    from() {
      throw new Error("Simulated Supabase outage.");
    }
  };

  const fetchImpl = async () => {
    firecrawlCalls++;
    return mockResponse({
      success: true,
      data: [{
        title: "Available Provider",
        url: "https://available-provider.example/pricing",
        description: "GPU compute services",
        markdown: "# Pricing\\nGPU compute costs $2.40/GPU/hr."
      }]
    });
  };

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    supabaseClient: unavailableSupabase
  }, async base => {
    const response = await fetch(base + "/v1/procurement/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "Fallback GPU procurement provider" })
    });

    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.results[0].title, "Available Provider");
  });

  assert.equal(firecrawlCalls, 1);
});


function createMemorySupabaseStorageHarness({ failUploads = false } = {}) {
  const tables = {
    procurement_cache: new Map(),
    procurement_evidence: new Map(),
    procurement_source_artifacts: new Map(),
    procurement_memory_evidence: new Map()
  };

  const objects = new Map();
  const uploads = [];
  let nextId = 0;

  function makeQuery(table) {
    const store = tables[table];
    const filters = {};
    let input;
    let returnRows = false;

    function persist() {
      const rows = Array.isArray(input) ? input : [input];
      const saved = [];

      for (const row of rows) {
        let key;

        if (table === "procurement_cache") {
          key = row.cache_key;
        } else if (table === "procurement_source_artifacts") {
          key = row.object_path;
        } else if (table === "procurement_memory_evidence") {
          key = row.source_url + "|" + row.content_sha256;
        } else {
          key = row.cache_key + "|" + row.source_url + "|" + row.content_sha256;
        }

        const existing = store.get(key) ?? {};
        const value = { ...existing, ...structuredClone(row) };

        if (table === "procurement_source_artifacts" && !value.id) {
          value.id = "artifact-" + (++nextId);
        } else if (table === "procurement_evidence" && !value.id) {
          value.id = "evidence-" + (++nextId);
        } else if (table === "procurement_memory_evidence" && !value.id) {
          value.id = "memory-evidence-" + (++nextId);
        }

        store.set(key, value);
        saved.push(value);
      }

      return saved;
    }

    const query = {
      select() {
        returnRows = true;
        return query;
      },

      eq(column, value) {
        filters[column] = value;
        return query;
      },

      upsert(values) {
        input = values;
        return query;
      },

      async maybeSingle() {
        const row = store.get(filters.cache_key);
        return {
          data: row ? structuredClone(row) : null,
          error: null
        };
      },

      async single() {
        return {
          data: structuredClone(persist()[0] ?? null),
          error: null
        };
      },

      then(resolve, reject) {
        return Promise.resolve().then(() => {
          const saved = persist();
          return {
            data: returnRows ? structuredClone(saved) : null,
            error: null
          };
        }).then(resolve, reject);
      }
    };

    return query;
  }

  return {
    from(table) {
      if (!tables[table]) {
        throw new Error("Unexpected test table: " + table);
      }
      return makeQuery(table);
    },

    storage: {
      from(bucket) {
        return {
          async upload(path, body, options) {
            uploads.push({ bucket, path, options });

            if (failUploads) {
              return {
                data: null,
                error: {
                  code: "TEST_STORAGE_FAILURE",
                  message: "Simulated Storage failure"
                }
              };
            }

            objects.set(
              bucket + "/" + path,
              Buffer.from(body)
            );

            return { data: { path }, error: null };
          }
        };
      }
    },

    tables,
    objects,
    uploads
  };
}

test("semantic memory indexes source-linked evidence and augments search", async () => {
  const supabase = createMemorySupabaseStorageHarness();
  const indexed = [];
  let memorySearchCalls = 0;

  const semanticMemory = {
    configured: true,

    async search(query, options) {
      memorySearchCalls += 1;
      assert.match(query, /Semantic integration GPU pricing/i);
      assert.equal(options.threshold, 0.68);
      assert.equal(options.limit, 5);

      return {
        available: true,
        model: "gemini-embedding-2",
        dimensions: 768,
        matches: [{
          source_url: "https://historical.example/pricing",
          evidence_type: "provider_evaluation",
          evidence_body: { providerName: "Historical Provider" },
          observed_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 60_000).toISOString(),
          similarity: 0.91,
          evidence_sha256: "a".repeat(64),
          artifact_sha256: "b".repeat(64),
          sourceExcerpt: "# Historical GPU pricing"
        }]
      };
    },

    async indexEvidence(input) {
      indexed.push(input);
      return { indexed: true, chunksIndexed: 1 };
    }
  };

  const markdown = "# GPU Pricing\\nH100 costs $2.40 per hour.";

  await withServer({
    apiKey: "test-secret",
    fetchImpl: async () => mockResponse({
      success: true,
      data: [{
        title: "Semantic Integration Provider",
        url: "https://semantic-integration.example/pricing",
        description: "GPU compute",
        markdown
      }]
    }),
    supabaseClient: supabase,
    semanticMemory
  }, async base => {
    const response = await fetch(
      base + "/v1/procurement/search",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "Semantic integration GPU pricing"
        })
      }
    );

    assert.equal(response.status, 200);
    const body = await response.json();

    assert.equal(body.priorEvidence.available, true);
    assert.equal(body.priorEvidence.matchCount, 1);
    assert.equal(
      body.priorEvidence.matches[0].sourceExcerpt,
      "# Historical GPU pricing"
    );
    assert.equal(body.priorEvidence.matches[0].sourceSha256, "b".repeat(64));
  });

  assert.equal(memorySearchCalls, 1);
  assert.equal(indexed.length, 1);
  assert.equal(supabase.tables.procurement_memory_evidence.size, 1);

  const durableEvidence =
    [...supabase.tables.procurement_memory_evidence.values()][0];
  const cachedEvidence =
    [...supabase.tables.procurement_evidence.values()][0];

  assert.ok(
    Date.parse(durableEvidence.expires_at) -
    Date.parse(cachedEvidence.expires_at) >
    6 * 24 * 60 * 60 * 1000
  );

  const evidence = indexed[0];
  assert.ok(evidence.evidenceId);
  assert.ok(evidence.artifactId);
  assert.match(evidence.evidenceSha256, /^[a-f0-9]{64}$/);
  assert.equal(
    evidence.artifact.bucketId,
    "quoranta-procurement-evidence"
  );
  assert.match(evidence.artifact.contentSha256, /^[a-f0-9]{64}$/);
  assert.equal(
    evidence.artifact.contentSha256,
    createHash("sha256").update(markdown).digest("hex")
  );
});

test("semantic memory outages do not block procurement search or storage", async () => {
  const supabase = createMemorySupabaseStorageHarness();
  let indexingAttempts = 0;

  const semanticMemory = {
    configured: true,
    async search() {
      throw new Error("Simulated Gemini retrieval outage");
    },
    async indexEvidence() {
      indexingAttempts += 1;
      throw new Error("Simulated Gemini indexing outage");
    }
  };

  await withServer({
    apiKey: "test-secret",
    fetchImpl: async () => mockResponse({
      success: true,
      data: [{
        title: "Memory Outage Provider",
        url: "https://memory-outage.example/pricing",
        description: "GPU compute",
        markdown: "# Pricing\\nGPU compute costs $2.40/GPU/hr."
      }]
    }),
    supabaseClient: supabase,
    semanticMemory
  }, async base => {
    const response = await fetch(
      base + "/v1/procurement/search",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "Memory outage GPU provider" })
      }
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.resultCount, 1);
    assert.equal(body.priorEvidence.available, false);
  });

  assert.equal(indexingAttempts, 1);
  assert.equal(supabase.tables.procurement_cache.size, 1);
  assert.equal(supabase.tables.procurement_evidence.size, 1);
  assert.equal(supabase.tables.procurement_source_artifacts.size, 1);
  assert.equal(supabase.tables.procurement_memory_evidence.size, 1);
});

test("Supabase Storage preserves search and evaluation source documents", async () => {
  const supabase = createMemorySupabaseStorageHarness();

  const searchMarkdown =
    "# GPU Pricing\n\nNVIDIA L40S costs $2.40/GPU/hr.";

  const evaluationMarkdown =
    "# Provider Pricing\n\nNVIDIA H100 costs $3.80/GPU/hr. " +
    "On-demand service is available.";

  const fetchImpl = async url => {
    if (String(url).includes("/v2/search")) {
      return mockResponse({
        success: true,
        data: [{
          title: "Storage Test Provider",
          url: "https://storage-test.example/pricing",
          description: "GPU services",
          markdown: searchMarkdown
        }]
      });
    }

    return mockResponse({
      success: true,
      data: {
        json: {
          providerName: "Storage Test Provider",
          serviceSummary: "GPU compute",
          facts: []
        },
        markdown: evaluationMarkdown,
        metadata: { title: "Provider Pricing" }
      }
    });
  };

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    supabaseClient: supabase
  }, async base => {
    const searchResponse = await fetch(
      base + "/v1/procurement/search",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "Storage test GPU provider pricing"
        })
      }
    );

    assert.equal(searchResponse.status, 200);

    const evaluationResponse = await fetch(
      base + "/v1/procurement/evaluate",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: "https://storage-test.example/pricing",
          context: "Find GPU hourly pricing"
        })
      }
    );

    assert.equal(evaluationResponse.status, 200);
    const evaluationBody = await evaluationResponse.json();

    assert.equal(
      JSON.stringify(evaluationBody).includes(evaluationMarkdown),
      false
    );
  });

  assert.equal(supabase.tables.procurement_source_artifacts.size, 2);
  assert.equal(supabase.objects.size, 2);
  assert.equal(supabase.uploads.length, 2);
  assert.equal(supabase.tables.procurement_evidence.size, 2);
  assert.equal(supabase.tables.procurement_memory_evidence.size, 2);

  const artifacts =
    [...supabase.tables.procurement_source_artifacts.values()];
  const evidence =
    [...supabase.tables.procurement_evidence.values()];

  assert.ok(evidence.every(row => row.artifact_id));

  for (const content of [searchMarkdown, evaluationMarkdown]) {
    const bytes = Buffer.from(content);
    const artifact = artifacts.find(row =>
      row.content_bytes === bytes.length
    );

    assert.ok(artifact);
    assert.match(artifact.content_sha256, /^[a-f0-9]{64}$/);
    assert.match(artifact.object_path, /^sha256\/[a-f0-9]{2}\//);
    assert.ok(artifact.object_path.includes(artifact.content_sha256));

    const stored = supabase.objects.get(
      artifact.bucket_id + "/" + artifact.object_path
    );

    assert.ok(stored);
    assert.equal(stored.toString("utf8"), content);
  }

  assert.ok(
    supabase.uploads.every(upload =>
      upload.bucket === "quoranta-procurement-evidence" &&
      upload.options.upsert === true
    )
  );
});

test("identical source content reuses one content-addressed Storage object", async () => {
  const supabase = createMemorySupabaseStorageHarness();
  const markdown = "# Pricing\nNVIDIA L40S costs $2.40/GPU/hr.";

  const fetchImpl = async () => mockResponse({
    success: true,
    data: [{
      title: "Deduplication Provider",
      url: "https://dedupe-provider.example/pricing",
      description: "GPU compute",
      markdown
    }]
  });

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    supabaseClient: supabase
  }, async base => {
    for (const query of [
      "Deduplication GPU query one",
      "Deduplication GPU query two"
    ]) {
      const response = await fetch(
        base + "/v1/procurement/search",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query })
        }
      );

      assert.equal(response.status, 200);
    }
  });

  assert.equal(supabase.objects.size, 1);
  assert.equal(supabase.tables.procurement_source_artifacts.size, 1);
  assert.equal(supabase.tables.procurement_evidence.size, 2);
  assert.equal(supabase.tables.procurement_memory_evidence.size, 1);

  const rows = [...supabase.tables.procurement_evidence.values()];
  assert.equal(rows[0].artifact_id, rows[1].artifact_id);
});

test("Storage failure does not block a valid procurement result", async () => {
  const supabase = createMemorySupabaseStorageHarness({
    failUploads: true
  });

  const fetchImpl = async () => mockResponse({
    success: true,
    data: [{
      title: "Storage Fallback Provider",
      url: "https://storage-fallback.example/pricing",
      description: "GPU compute",
      markdown: "# Pricing\nGPU compute costs $2.40/GPU/hr."
    }]
  });

  await withServer({
    apiKey: "test-secret",
    fetchImpl,
    supabaseClient: supabase
  }, async base => {
    const response = await fetch(
      base + "/v1/procurement/search",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: "Storage fallback GPU provider"
        })
      }
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.results.length, 1);
  });

  assert.equal(supabase.tables.procurement_cache.size, 1);
  assert.equal(supabase.tables.procurement_evidence.size, 1);
  assert.equal(supabase.tables.procurement_source_artifacts.size, 0);
  assert.equal(supabase.tables.procurement_memory_evidence.size, 0);

  const evidence =
    [...supabase.tables.procurement_evidence.values()][0];

  assert.equal(evidence.artifact_id, null);
});
