import { createServer as createHttpServer } from "node:http";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isIP } from "node:net";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createProcurementSemanticMemory } from "./semantic-memory.mjs";

const FIRECRAWL_ENDPOINT = "https://api.firecrawl.dev/v2/search";
const FIRECRAWL_SCRAPE_ENDPOINT = "https://api.firecrawl.dev/v2/scrape";

const PROVIDER_EXTRACTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    providerName: { type: "string" },
    serviceSummary: { type: "string" },
    facts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          field: {
            type: "string",
            enum: [
              "service",
              "gpu_model",
              "memory",
              "price",
              "billing_interval",
              "region",
              "availability",
              "commitment",
              "terms",
              "support"
            ]
          },
          value: { type: "string" },
          evidenceQuote: { type: "string" }
        },
        required: ["field", "value", "evidenceQuote"]
      }
    }
  },
  required: ["providerName", "serviceSummary", "facts"]
};
const MAX_BODY_BYTES = 12 * 1024;
const MAX_QUERY_LENGTH = 240;
const RESULT_LIMIT = 6;

function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const error = new Error("Request body is too large.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Request must contain valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

function safeSourceUrl(value) {
  if (typeof value !== "string") return null;

  try {
    const parsed = new URL(value);
    if (!["https:", "http:"].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractPriceEvidence(text) {
  const source = String(text ?? "").slice(0, 50_000);
  if (!source) return [];

  // Require an amount AND an identifiable billing interval/unit.
  // Currency amounts for free credits, reviews and ratings are not rates.
  const amountPattern =
    /(?:US\$|USD|NGN|₦|EUR|€|GBP|£|\$)\s*\d[\d,]*(?:\.\d{1,4})?(?:\s*(?:–|—|-|to)\s*(?:(?:US\$|USD|NGN|₦|EUR|€|GBP|£|\$)\s*)?\d[\d,]*(?:\.\d{1,4})?)?/gi;

  const rateUnitPattern =
    /(?:\/\s*(?:h|hr|hrs|hour|hours|mo|month|months|day|days|week|weeks|year|years|gb|token|request|minute|min|unit)\b|\bper\s+(?:(?:NVIDIA\s+)?(?:H100|H200|A100|A40|L40S|A10|T4|V100|B200)(?:\s+SXM)?\s+)?(?:GPU[-\s]+)?(?:hours?|hrs?|months?|days?|weeks?|years?|gb|tokens?|requests?|minutes?|mins?|units?)\b|\bhourly\b|\bmonthly\b|\bdaily\b)/i;

  const excludedPattern =
    /\b(?:free\s+credits?|credits?\s+(?:included|worth)|out\s+of\s+5|stars?|ratings?|reviews?)\b/i;

  const excerpts = [];
  const seen = new Set();

  for (const match of source.matchAll(amountPattern)) {
    const index = match.index ?? 0;
    const nearbyStart = Math.max(0, index - 75);
    const nearbyEnd = Math.min(source.length, index + match[0].length + 75);
    const nearby = source.slice(nearbyStart, nearbyEnd);

    if (!rateUnitPattern.test(nearby)) continue;
    if (excludedPattern.test(nearby)) continue;

    const start = Math.max(0, index - 100);
    const end = Math.min(source.length, index + match[0].length + 115);
    const excerpt = source.slice(start, end).replace(/\s+/g, " ").trim();

    if (excerpt && !seen.has(excerpt)) {
      excerpts.push(excerpt);
      seen.add(excerpt);
    }

    if (excerpts.length >= 4) break;
  }

  return excerpts;
}


function isPrivateOrReservedIp(hostname) {
  const version = isIP(hostname);
  if (!version) return false;

  if (version === 4) {
    const parts = hostname.split(".").map(Number);
    const [a, b, c] = parts;

    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }

  const ip = hostname.toLowerCase();

  return (
    ip === "::" ||
    ip === "::1" ||
    ip.startsWith("fc") ||
    ip.startsWith("fd") ||
    /^fe[89ab]/.test(ip) ||
    ip.startsWith("ff") ||
    ip.startsWith("2001:db8:") ||
    ip.startsWith("::ffff:")
  );
}

function safeScrapeTarget(value) {
  if (typeof value !== "string" || value.length > 2048) return null;

  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname
      .toLowerCase()
      .replace(/^\[/, "")
      .replace(/\]$/, "");

    if (parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal") ||
      hostname.endsWith(".test")
    ) return null;

    if (isPrivateOrReservedIp(hostname)) return null;

    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeEvidenceText(value) {
  return String(value ?? "")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}


function extractDeterministicRateFacts(markdown) {
  const source = String(markdown ?? "").slice(0, 100_000);

  // Supports direct rates and model-qualified rates, including
  // "$3.49 per H100 SXM GPU-hour" and "$0.80 per L40S GPU-hour".
  const ratePattern =
    /((?:US\$|USD|NGN|₦|EUR|€|GBP|£|\$)\s*\d[\d,]*(?:\.\d{1,4})?)(\s*\/\s*(?:[A-Za-z][A-Za-z0-9_-]*\s*\/\s*)?(?:hours?|hrs?|h|months?|mo|days?|weeks?|years?|gb|tokens?|requests?|minutes?|mins?|units?)\b|\s+per\s+((?:NVIDIA\s+)?(?:H100|H200|A100|A40|L40S|A10|T4|V100|B200)(?:\s+SXM)?)?\s*(?:GPU[-\s]+)?(?:hours?|hrs?|months?|days?|weeks?|years?|units?|requests?|tokens?|minutes?|mins?)\b)/gi;

  const modelPattern =
    /\b(?:NVIDIA\s+)?(H100|H200|A100|A40|L40S|A10|T4|V100|B200)\b/gi;

  const results = [];
  const seen = new Set();
  let previousRateEnd = 0;

  for (const match of source.matchAll(ratePattern)) {
    const index = match.index ?? 0;
    const amount = match[1].trim();
    const explicitProductLabel = match[3]
      ? match[3]
          .replace(/\s+/g, " ")
          .trim()
          .replace(/^NVIDIA\s+/i, "")
      : undefined;
    const unit = explicitProductLabel
      ? "/GPU/hr"
      : match[2].replace(/\s+/g, "");
    const value = `${amount}${unit}`;

    // Only inspect text immediately surrounding the amount for promotional
    // language. Do not let a later free-credit or review section invalidate
    // an independent recurring rate elsewhere on the page.
    const local = source.slice(
      Math.max(0, index - 18),
      Math.min(source.length, index + match[0].length + 22)
    );

    if (/\b(?:free\s+credits?|credits?\s+(?:included|worth)|out\s+of\s+5|stars?|ratings?|reviews?)\b/i.test(local)) {
      previousRateEnd = index + match[0].length;
      continue;
    }

    const modelStart = Math.max(previousRateEnd, index - 90);
    const preceding = source.slice(modelStart, index);
    const models = [...preceding.matchAll(modelPattern)];
    const nearestModel = models.at(-1);

    const productLabel = explicitProductLabel ?? (
      nearestModel
        ? nearestModel[0].replace(/\s+/g, " ").trim()
        : undefined
    );

    const quote = source
      .slice(
        Math.max(0, index - 100),
        Math.min(source.length, index + match[0].length + 115)
      )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 600);

    const key = `${productLabel ?? ""}:${value}`.toLowerCase();

    if (!seen.has(key)) {
      seen.add(key);

      results.push({
        field: "price",
        value,
        ...(productLabel ? { productLabel } : {}),
        evidenceQuote: quote,
        evidenceStatus: "SOURCE_VERIFIED",
        extractionMethod: "DETERMINISTIC_MARKDOWN"
      });

      results.push({
        field: "billing_interval",
        value: unit,
        ...(productLabel ? { productLabel } : {}),
        evidenceQuote: quote,
        evidenceStatus: "SOURCE_VERIFIED",
        extractionMethod: "DETERMINISTIC_MARKDOWN"
      });
    }

    previousRateEnd = index + match[0].length;

    if (results.length >= 12) break;
  }

  return results;
}

function normalizeProviderEvaluation(payload, sourceUrl, retrievedAt) {
  const data = payload?.data && typeof payload.data === "object"
    ? payload.data
    : payload;

  let structured = data?.json ?? {};

  if (typeof structured === "string") {
    try {
      structured = JSON.parse(structured);
    } catch {
      structured = {};
    }
  }

  const markdown = typeof data?.markdown === "string"
    ? data.markdown.slice(0, 100_000)
    : "";

  const normalizedPage = normalizeEvidenceText(markdown);
  const allowedFields = new Set([
    "service",
    "gpu_model",
    "memory",
    "price",
    "billing_interval",
    "region",
    "availability",
    "commitment",
    "terms",
    "support"
  ]);

  const facts = [];
  const seen = new Set();
  let discardedFactCount = 0;

  const extractedFacts = Array.isArray(structured?.facts)
    ? structured.facts.slice(0, 50)
    : [];

  for (const item of extractedFacts) {
    const field = String(item?.field ?? "").trim();
    const value = String(item?.value ?? "").trim().slice(0, 400);
    const evidenceQuote = String(item?.evidenceQuote ?? "").trim().slice(0, 1200);

    if (!allowedFields.has(field) || !value || !evidenceQuote) {
      discardedFactCount++;
      continue;
    }

    const normalizedValue = normalizeEvidenceText(value);
    const normalizedQuote = normalizeEvidenceText(evidenceQuote);

    // A value must occur in its own quoted evidence, and that quote must
    // occur in the actual Markdown returned by Firecrawl.
    const sourceGrounded =
      normalizedValue.length >= 2 &&
      normalizedQuote.length >= 12 &&
      normalizedQuote.includes(normalizedValue) &&
      normalizedPage.includes(normalizedQuote);

    if (!sourceGrounded) {
      discardedFactCount++;
      continue;
    }

    // A price must additionally contain a currency amount and billing unit.
    // This rejects unsupported prices, credits, ratings and review scores.
    if (field === "price" && extractPriceEvidence(evidenceQuote).length === 0) {
      discardedFactCount++;
      continue;
    }

    const key = `${field}:${normalizedValue}`;
    if (seen.has(key)) continue;
    seen.add(key);

    facts.push({
      field,
      value,
      evidenceQuote,
      evidenceStatus: "SOURCE_VERIFIED"
    });
  }

  // Structured extraction can occasionally omit a visible rate.
  // Recover recurring rates independently from the original Markdown.
  // This pass does not rely on the model's JSON claims.
  const deterministicRates = extractDeterministicRateFacts(markdown);

  for (const fact of deterministicRates) {
    const factProductLabel = normalizeEvidenceText(fact.productLabel ?? "");

    const existing = facts.find(item =>
      item.field === fact.field &&
      normalizeEvidenceText(item.value) === normalizeEvidenceText(fact.value) &&
      normalizeEvidenceText(item.productLabel ?? "") === factProductLabel
    ) ?? facts.find(item =>
      item.field === fact.field &&
      normalizeEvidenceText(item.value) === normalizeEvidenceText(fact.value) &&
      !item.productLabel
    );

    if (existing) {
      // Preserve the structured fact and enrich it with a model label or
      // deterministic provenance where the raw Markdown supports it.
      if (!existing.productLabel && fact.productLabel) {
        existing.productLabel = fact.productLabel;
      }
      if (!existing.extractionMethod) {
        existing.extractionMethod = fact.extractionMethod;
      }
      continue;
    }

    facts.push(fact);
  }

  const metadata = data?.metadata ?? {};
  const hostname = new URL(sourceUrl).hostname.replace(/^www\./, "");

  const rateStatus = facts.some(fact => fact.field === "price")
    ? "VERIFIED_RATE_FOUND"
    : "NO_VERIFIED_RATE";

  return {
    providerName: String(
      structured?.providerName || metadata.title || hostname
    ).slice(0, 180),
    serviceSummary: String(
      structured?.serviceSummary || ""
    ).slice(0, 600),
    pageTitle: String(metadata.title || "").slice(0, 180),
    sourceUrl,
    retrievedAt,
    rateStatus,
    facts,
    verifiedFactCount: facts.length,
    discardedFactCount
  };
}

function normalizeResults(payload, sourceArtifacts = null) {
  const rows = Array.isArray(payload?.data?.web)
    ? payload.data.web
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.web)
        ? payload.web
        : [];

  const seen = new Set();
  const seenDomains = new Set();
  const results = [];

  for (const item of rows) {
    const url = safeSourceUrl(item?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const markdown =
      typeof item.markdown === "string"
        ? item.markdown
        : typeof item.content === "string"
          ? item.content
          : "";

    const description =
      typeof item.description === "string"
        ? item.description
        : "";

    const evidenceSource = markdown || description;

    if (Array.isArray(sourceArtifacts) && evidenceSource.trim()) {
      sourceArtifacts.push({
        sourceUrl: url,
        content: evidenceSource.slice(0, 100_000),
        contentType: markdown ? "text/markdown" : "text/plain"
      });
    }
    const priceEvidence = extractPriceEvidence(evidenceSource);
    const evidenceText = priceEvidence[0]
      ?? evidenceSource.replace(/\s+/g, " ").trim().slice(0, 300);

    let domain = "";
    try {
      domain = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      domain = "";
    }

    // Avoid allowing one directory or aggregator to dominate the shortlist.
    if (!domain || seenDomains.has(domain)) continue;
    seenDomains.add(domain);

    results.push({
      id: createHash("sha256").update(url).digest("hex").slice(0, 16),
      title: String(item.title || domain || "Untitled source").slice(0, 180),
      url,
      domain,
      description: description.slice(0, 400),
      evidenceText,
      priceEvidence,
      contentBasis: markdown ? "full_page_markdown" : "search_description",
      priceSignal: priceEvidence.length > 0
        ? "EXPLICIT_RATE"
        : "NO_RATE_EXTRACTED",
    });

    if (results.length >= RESULT_LIMIT) break;
  }

  return results;
}

export function createProcurementServer(options = {}) {
  const apiKey = options.apiKey ?? process.env.FIRECRAWL_API_KEY ?? "";
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const procurementBearerToken =
    options.bearerToken ??
    process.env.PROCUREMENT_API_BEARER_TOKEN ??
    "";
  const allowUnauthenticated = options.allowUnauthenticated === true;

  if (!allowUnauthenticated && procurementBearerToken.length < 32) {
    throw new Error(
      "PROCUREMENT_API_BEARER_TOKEN must contain at least 32 characters."
    );
  }
  const rateLimitMax = options.rateLimitMax
    ?? Number(process.env.PROCUREMENT_RATE_LIMIT_MAX || 6);
  const rateLimitWindowMs = options.rateLimitWindowMs ?? 60_000;
  const clock = options.clock ?? Date.now;

  const configuredCacheDir =
    options.cacheDir ?? process.env.PROCUREMENT_CACHE_DIR;

  const cacheDir = configuredCacheDir
    ? resolve(configuredCacheDir)
    : join(homedir(), ".quoranta-procurement-cache");

  const cacheTtlMs = options.cacheTtlMs
    ?? Number(process.env.PROCUREMENT_CACHE_TTL_MS || 900_000);

  if (!Number.isFinite(cacheTtlMs) || cacheTtlMs < 0) {
    throw new Error("PROCUREMENT_CACHE_TTL_MS must be a non-negative number.");
  }

  const semanticMemoryTtlMs = options.semanticMemoryTtlMs
    ?? Number(process.env.PROCUREMENT_MEMORY_TTL_MS || 604_800_000);

  if (
    !Number.isFinite(semanticMemoryTtlMs) ||
    semanticMemoryTtlMs < cacheTtlMs
  ) {
    throw new Error(
      "PROCUREMENT_MEMORY_TTL_MS must be finite and at least as long as the cache TTL."
    );
  }

  const supabaseUrl =
    options.supabaseUrl ?? process.env.SUPABASE_URL ?? "";

  const supabaseSecretKey =
    options.supabaseSecretKey ??
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    "";

  let supabaseClient = options.supabaseClient ?? null;

  if (!supabaseClient && (supabaseUrl || supabaseSecretKey)) {
    if (!supabaseUrl || !supabaseSecretKey) {
      throw new Error(
        "SUPABASE_URL and SUPABASE_SECRET_KEY must be configured together."
      );
    }

    const parsedSupabaseUrl = new URL(supabaseUrl);

    if (
      !["https:", "http:"].includes(parsedSupabaseUrl.protocol) ||
      (
        parsedSupabaseUrl.protocol === "http:" &&
        !["localhost", "127.0.0.1", "::1"].includes(parsedSupabaseUrl.hostname)
      )
    ) {
      throw new Error("Supabase must use HTTPS except for localhost development.");
    }

    supabaseClient = createClient(supabaseUrl, supabaseSecretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });
  }
  const semanticMemory = options.semanticMemory
    ?? createProcurementSemanticMemory({
      apiKey: options.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "",
      supabaseClient,
      fetchImpl: options.embeddingFetchImpl ?? globalThis.fetch
    });

  const rateBuckets = new Map();

  function cacheKeyFor(namespace, input) {
    return createHash("sha256")
      .update(JSON.stringify({
        version: 1,
        namespace,
        input
      }))
      .digest("hex");
  }

  function canonicalJson(value) {
    if (value === null || typeof value !== "object") {
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
      return "[" + value.map(canonicalJson).join(",") + "]";
    }
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + canonicalJson(value[key])
    ).join(",") + "}";
  }

  function hashJson(value) {
    return createHash("sha256").update(canonicalJson(value)).digest("hex");
  }

  async function readDiskCachedResponse(key) {
    if (cacheTtlMs === 0) return null;
    const filePath = join(cacheDir, key + ".json");

    try {
      const record = JSON.parse(await readFile(filePath, "utf8"));
      if (
        record?.version !== 1 ||
        !Number.isFinite(record.cachedAt) ||
        !record.value ||
        typeof record.value !== "object" ||
        Array.isArray(record.value)
      ) {
        await rm(filePath, { force: true }).catch(() => {});
        return null;
      }

      const ageMs = clock() - record.cachedAt;
      if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs >= cacheTtlMs) {
        await rm(filePath, { force: true }).catch(() => {});
        return null;
      }

      return {
        value: record.value,
        cachedAt: record.cachedAt,
        ageMs: Math.floor(ageMs),
        layer: "disk"
      };
    } catch (error) {
      if (error?.code !== "ENOENT") {
        await rm(filePath, { force: true }).catch(() => {});
      }
      return null;
    }
  }

  async function writeDiskCachedResponse(key, value, cachedAt) {
    await mkdir(cacheDir, { recursive: true, mode: 0o700 });
    await chmod(cacheDir, 0o700);

    const filePath = join(cacheDir, key + ".json");
    const temporaryPath = join(
      cacheDir,
      "." + key + "." + randomUUID() + ".tmp"
    );

    try {
      await writeFile(
        temporaryPath,
        JSON.stringify({ version: 1, cachedAt, value }),
        { encoding: "utf8", mode: 0o600, flag: "wx" }
      );
      await rename(temporaryPath, filePath);
    } catch (error) {
      await rm(temporaryPath, { force: true }).catch(() => {});
      throw error;
    }
  }

  async function readSupabaseCachedResponse(key, namespace) {
    if (!supabaseClient || cacheTtlMs === 0) return null;

    try {
      const { data, error } = await supabaseClient
        .from("procurement_cache")
        .select("namespace,schema_version,response_body,content_sha256,cached_at,expires_at")
        .eq("cache_key", key)
        .maybeSingle();

      if (error) throw error;
      if (!data) return null;

      const cachedAt = Date.parse(data.cached_at);
      const expiresAt = Date.parse(data.expires_at);
      const ageMs = clock() - cachedAt;

      if (
        data.namespace !== namespace ||
        data.schema_version !== 1 ||
        !Number.isFinite(cachedAt) ||
        !Number.isFinite(expiresAt) ||
        expiresAt <= clock() ||
        ageMs < 0 ||
        ageMs >= cacheTtlMs ||
        !data.response_body ||
        typeof data.response_body !== "object" ||
        Array.isArray(data.response_body)
      ) {
        return null;
      }

      if (hashJson(data.response_body) !== data.content_sha256) {
        console.error("[procurement] Supabase cache integrity check failed.");
        return null;
      }

      return {
        value: data.response_body,
        cachedAt,
        ageMs: Math.floor(ageMs),
        layer: "supabase"
      };
    } catch (error) {
      console.error(
        "[procurement] Supabase cache read unavailable:",
        error?.code || "unknown error"
      );
      return null;
    }
  }

  async function readCachedResponse(key, namespace) {
    if (cacheTtlMs === 0) return null;

    const local = await readDiskCachedResponse(key);
    if (local) return local;

    const remote = await readSupabaseCachedResponse(key, namespace);
    if (!remote) return null;

    try {
      // Preserve original cache age when hydrating L1.
      await writeDiskCachedResponse(key, remote.value, remote.cachedAt);
    } catch (error) {
      console.error(
        "[procurement] Cache hydration failed:",
        error?.code || "unknown error"
      );
    }

    return remote;
  }


  async function uploadSourceArtifacts(sourceArtifacts, expiresAt) {
    const refs = new Map();
    const uploaded = new Map();
    const bucket = "quoranta-procurement-evidence";

    if (!supabaseClient?.storage?.from || !Array.isArray(sourceArtifacts)) {
      return refs;
    }

    for (const item of sourceArtifacts) {
      const sourceUrl = safeSourceUrl(item?.sourceUrl);
      const content = typeof item?.content === "string" ? item.content : "";
      if (!sourceUrl || !content) continue;

      const contentType = item.contentType === "text/plain"
        ? "text/plain"
        : "text/markdown";

      const bytes = Buffer.from(content, "utf8");
      if (bytes.length === 0 || bytes.length > 524288) continue;

      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const extension = contentType === "text/markdown" ? "md" : "txt";
      const objectPath = "sha256/" + sha256.slice(0, 2) +
        "/" + sha256 + "." + extension;

      try {
        let artifact = uploaded.get(objectPath);

        if (!artifact) {
          const { error: uploadError } = await supabaseClient
            .storage.from(bucket)
            .upload(objectPath, bytes, {
              contentType,
              cacheControl: "31536000",
              upsert: true
            });

          if (uploadError) throw uploadError;

          const { data, error } = await supabaseClient
            .from("procurement_source_artifacts")
            .upsert({
              bucket_id: bucket,
              object_path: objectPath,
              content_sha256: sha256,
              content_bytes: bytes.length,
              content_type: contentType,
              last_seen_at: new Date(clock()).toISOString(),
              retention_until: new Date(expiresAt).toISOString()
            }, { onConflict: "object_path" })
            .select("id")
            .single();

          if (error) throw error;
          if (!data?.id) throw new Error("Artifact metadata ID missing.");

          artifact = {
            id: data.id,
            bucketId: bucket,
            objectPath,
            contentSha256: sha256,
            contentBytes: bytes.length
          };
          uploaded.set(objectPath, artifact);
        }

        refs.set(sourceUrl, artifact);
      } catch (error) {
        console.error(
          "[procurement] Source artifact upload failed:",
          error?.code || error?.statusCode || "unknown error"
        );
      }
    }

    return refs;
  }

  function makeEvidenceRows(namespace, key, value, cachedAt, expiresAt, artifactRefs = new Map()) {
    const parsed = Date.parse(value.retrievedAt);
    const observedAt = Number.isFinite(parsed)
      ? new Date(parsed).toISOString()
      : new Date(cachedAt).toISOString();

    let items = [];

    if (namespace === "search" && Array.isArray(value.results)) {
      items = value.results.map(result => ({
        sourceUrl: result.url,
        evidenceType: "search_result",
        evidenceBody: result
      }));
    } else if (
      namespace === "evaluate" &&
      typeof value.sourceUrl === "string"
    ) {
      items = [{
        sourceUrl: value.sourceUrl,
        evidenceType: "provider_evaluation",
        evidenceBody: {
          providerName: value.providerName,
          pageTitle: value.pageTitle,
          rateStatus: value.rateStatus,
          facts: value.facts,
          verifiedFactCount: value.verifiedFactCount,
          retrievedAt: value.retrievedAt
        }
      }];
    }

    const unique = new Map();

    for (const item of items) {
      const sourceUrl = safeSourceUrl(item.sourceUrl);
      if (!sourceUrl) continue;

      const contentHash = hashJson(item.evidenceBody);
      const uniqueKey = sourceUrl + "|" + contentHash;

      unique.set(uniqueKey, {
        cache_key: key,
        source_url: sourceUrl,
        artifact_id: artifactRefs.get(sourceUrl)?.id ?? null,
        evidence_type: item.evidenceType,
        content_sha256: contentHash,
        evidence_body: item.evidenceBody,
        observed_at: observedAt,
        expires_at: new Date(expiresAt).toISOString(),
        last_seen_at: new Date(cachedAt).toISOString()
      });
    }

    return [...unique.values()];
  }

  async function writeCachedResponse(key, namespace, value, sourceArtifacts = []) {
    if (cacheTtlMs === 0) return;

    const cachedAt = clock();
    const expiresAt = cachedAt + cacheTtlMs;
    const memoryExpiresAt = cachedAt + semanticMemoryTtlMs;
    let diskWritten = false;
    let supabaseWritten = false;

    try {
      await writeDiskCachedResponse(key, value, cachedAt);
      diskWritten = true;
    } catch (error) {
      console.error(
        "[procurement] Disk cache write failed:",
        error?.code || "unknown error"
      );
    }

    if (supabaseClient) {
      try {
        const { error } = await supabaseClient
          .from("procurement_cache")
          .upsert({
            cache_key: key,
            namespace,
            schema_version: 1,
            response_body: value,
            content_sha256: hashJson(value),
            cached_at: new Date(cachedAt).toISOString(),
            expires_at: new Date(expiresAt).toISOString(),
            updated_at: new Date(cachedAt).toISOString()
          }, { onConflict: "cache_key" });

        if (error) throw error;
        supabaseWritten = true;

        const artifactRefs = await uploadSourceArtifacts(sourceArtifacts, memoryExpiresAt);

        const evidenceRows = makeEvidenceRows(
          namespace, key, value, cachedAt, expiresAt, artifactRefs
        );

        if (evidenceRows.length) {
          const evidenceResult = await supabaseClient
            .from("procurement_evidence")
            .upsert(evidenceRows, {
              onConflict: "cache_key,source_url,content_sha256"
            });

          if (evidenceResult.error) {
            console.error(
              "[procurement] Evidence write failed:",
              evidenceResult.error.code || "unknown error"
            );
          }

          // Only source-backed records with an uploaded private artifact
          // enter durable semantic memory.
          const memoryRows = evidenceRows
            .filter(row => row.artifact_id)
            .map(row => ({
              source_url: row.source_url,
              evidence_type: row.evidence_type,
              content_sha256: row.content_sha256,
              evidence_body: row.evidence_body,
              observed_at: row.observed_at,
              artifact_id: row.artifact_id,
              origin_cache_key: key,
              expires_at: new Date(memoryExpiresAt).toISOString(),
              last_seen_at: new Date(cachedAt).toISOString()
            }));

          if (memoryRows.length) {
            const memoryResult = await supabaseClient
              .from("procurement_memory_evidence")
              .upsert(memoryRows, {
                onConflict: "source_url,content_sha256"
              })
              .select(
                "id,source_url,content_sha256,evidence_type,evidence_body,artifact_id"
              );

            if (memoryResult.error) {
              console.error(
                "[procurement] Durable memory write failed:",
                memoryResult.error.code || "unknown error"
              );
            } else if (
              semanticMemory?.configured &&
              Array.isArray(memoryResult.data)
            ) {
              for (const evidence of memoryResult.data) {
                const artifactRef = artifactRefs.get(evidence.source_url);

                if (
                  !evidence.id ||
                  !evidence.artifact_id ||
                  !artifactRef ||
                  artifactRef.id !== evidence.artifact_id
                ) {
                  continue;
                }

                try {
                  await semanticMemory.indexEvidence({
                    evidenceId: evidence.id,
                    evidenceSha256: evidence.content_sha256,
                    evidenceType: evidence.evidence_type,
                    evidenceBody: evidence.evidence_body,
                    sourceUrl: evidence.source_url,
                    artifactId: evidence.artifact_id,
                    artifact: {
                      bucketId: artifactRef.bucketId,
                      objectPath: artifactRef.objectPath,
                      contentSha256: artifactRef.contentSha256,
                      contentBytes: artifactRef.contentBytes
                    }
                  });
                } catch (indexError) {
                  console.error(
                    "[procurement] Semantic evidence indexing failed:",
                    indexError?.message || "unknown error"
                  );
                }
              }
            }
          }
        }
      } catch (error) {
        console.error(
          "[procurement] Supabase cache write unavailable:",
          error?.code || "unknown error"
        );
      }
    }

    if (!diskWritten && !supabaseWritten) {
      console.error("[procurement] No cache backend accepted the response.");
    }
  }
  async function getPriorEvidence(query, region) {
    if (!semanticMemory?.configured) {
      return {
        available: false,
        matchCount: 0,
        matches: []
      };
    }

    try {
      const memoryQuery = [query, region].filter(Boolean).join(" ");

      const result = await semanticMemory.search(memoryQuery, {
        threshold: 0.68,
        limit: 5
      });

      const matches = (result.matches ?? []).map(row => ({
        sourceUrl: row.source_url,
        evidenceType: row.evidence_type,
        evidence: row.evidence_body,
        observedAt: row.observed_at,
        expiresAt: row.expires_at,
        similarity: Number(row.similarity),
        evidenceSha256: row.evidence_sha256,
        sourceSha256: row.artifact_sha256,
        sourceExcerpt: String(row.sourceExcerpt ?? "").slice(0, 1_800)
      }));

      return {
        available: result.available === true,
        model: result.model,
        dimensions: result.dimensions,
        matchCount: matches.length,
        matches
      };
    } catch (error) {
      console.error(
        "[procurement] Semantic memory retrieval failed:",
        error?.message || "unknown error"
      );

      return {
        available: false,
        reason: "temporarily_unavailable",
        matchCount: 0,
        matches: []
      };
    }
  }

  function hasValidBearerToken(req) {
    const authorization = req.headers.authorization;

    if (
      typeof authorization !== "string" ||
      !authorization.startsWith("Bearer ")
    ) {
      return false;
    }

    const supplied = Buffer.from(
      authorization.slice("Bearer ".length),
      "utf8"
    );
    const expected = Buffer.from(procurementBearerToken, "utf8");

    return (
      supplied.length === expected.length &&
      timingSafeEqual(supplied, expected)
    );
  }

  async function route(req, res) {
    const requestUrl = new URL(req.url || "/", "http://localhost");
    const pathname = requestUrl.pathname;

    if (req.method === "OPTIONS") {
      json(res, 204, {});
      return;
    }

    if (req.method === "GET" && pathname === "/healthz") {
      json(res, 200, {
        status: "ok",
        service: "quoranta-procurement-api",
        firecrawlConfigured: Boolean(apiKey),
        supabaseConfigured: Boolean(supabaseClient),
        cacheBackend: supabaseClient ? "supabase+disk" : "disk",
        cacheTtlMs,
        procurementAuthenticationRequired: !allowUnauthenticated,
      });
      return;
    }

    if (
      req.method !== "POST" ||
      ![
        "/v1/procurement/search",
        "/v1/procurement/evaluate"
      ].includes(pathname)
    ) {
      json(res, 404, { error: "Route not found." });
      return;
    }

    if (!allowUnauthenticated && !hasValidBearerToken(req)) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="quoranta-procurement"');
      json(res, 401, {
        error: "A valid procurement service bearer token is required."
      });
      return;
    }

    const clientIp = req.socket.remoteAddress || "unknown";
    const now = clock();
    const previous = rateBuckets.get(clientIp);

    if (!previous || now - previous.startedAt >= rateLimitWindowMs) {
      rateBuckets.set(clientIp, { startedAt: now, count: 1 });
    } else {
      previous.count += 1;
      if (previous.count > rateLimitMax) {
        json(res, 429, {
          error: "Procurement search rate limit reached. Try again shortly.",
        });
        return;
      }
    }

    if (rateBuckets.size > 500) {
      for (const [ip, bucket] of rateBuckets) {
        if (now - bucket.startedAt >= rateLimitWindowMs) {
          rateBuckets.delete(ip);
        }
      }
    }

    let body;
    try {
      body = await readJson(req);
    } catch (error) {
      json(res, error.statusCode || 400, {
        error: error.message || "Invalid request.",
      });
      return;
    }


    if (pathname === "/v1/procurement/evaluate") {
      const targetUrl = safeScrapeTarget(body?.url);

      if (!targetUrl) {
        json(res, 400, {
          error: "Provide a valid public HTTPS provider page URL."
        });
        return;
      }

      const context = typeof body?.context === "string"
        ? body.context.trim().slice(0, 240)
        : "";

      const cacheKey = cacheKeyFor("evaluate", {
        url: targetUrl,
        context: context.toLowerCase().replace(/\\s+/g, " ")
      });

      const cached = await readCachedResponse(cacheKey, "evaluate");

      if (cached) {
        json(res, 200, {
          ...cached.value,
          cacheHit: true,
          cacheAgeMs: cached.ageMs,
          cacheLayer: cached.layer
        });
        return;
      }

      if (!apiKey) {
        json(res, 503, {
          error: "Firecrawl is not configured on the procurement server."
        });
        return;
      }

      const prompt = [
        "Extract procurement facts explicitly stated on this exact page.",
        "Do not invent, infer, estimate, convert or fill missing values.",
        "Only return facts whose exact value appears in the quoted evidence.",
        "For each fact provide a short contiguous verbatim evidenceQuote.",
        "Do not treat ratings, reviews, free credits, promotional credits,",
        "discounts or one-time bonuses as recurring service prices.",
        "For price facts preserve the exact currency, amount and billing unit.",
        "Do not assume GPU memory, region, availability or terms.",
        "Omit a fact if the page does not explicitly state it.",
        context ? `Procurement requirement: ${context}` : ""
      ].filter(Boolean).join(" ");

      try {
        const response = await fetchImpl(FIRECRAWL_SCRAPE_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            url: targetUrl,
            onlyMainContent: true,
            timeout: 65_000,
            formats: [
              {
                type: "json",
                schema: PROVIDER_EXTRACTION_SCHEMA,
                prompt
              },
              "markdown"
            ]
          }),
          signal: AbortSignal.timeout(65_000)
        });

        if (!response.ok) {
          json(
            res,
            response.status === 429 ? 429 : 502,
            {
              error: response.status === 429
                ? "Firecrawl rate limit reached. Try again later."
                : `Provider extraction failed with HTTP ${response.status}.`
            }
          );
          return;
        }

        const payload = await response.json();

        if (payload?.success === false) {
          json(res, 502, {
            error: "Firecrawl could not extract this provider page."
          });
          return;
        }

        const markdown = payload?.data?.markdown;
        if (typeof markdown !== "string" || markdown.trim().length < 20) {
          json(res, 502, {
            error: "The provider page did not return enough source text to verify extracted facts."
          });
          return;
        }

        const evaluation = normalizeProviderEvaluation(
          payload,
          targetUrl,
          new Date(clock()).toISOString()
        );

        const responseBody = {
          requestId: randomUUID(),
          provider: "Firecrawl",
          ...evaluation,
          disclaimer:
            "Extraction is model-assisted. Only facts whose exact values and evidence quotes were found in the retrieved Markdown are returned. A published rate is not a binding quote, current availability guarantee or vendor verification."
        };

        try {
          await writeCachedResponse(
            cacheKey,
            "evaluate",
            responseBody,
            [{
              sourceUrl: targetUrl,
              content: markdown.slice(0, 100_000),
              contentType: "text/markdown"
            }]
          );
        } catch (cacheError) {
          console.error(
            "[procurement] Evaluation cache write failed:",
            cacheError?.message || "unknown error"
          );
        }

        json(res, 200, {
          ...responseBody,
          cacheHit: false,
          cacheAgeMs: 0,
          cacheLayer: "origin"
        });
      } catch (error) {
        const timedOut =
          error?.name === "TimeoutError" ||
          error?.name === "AbortError";

        console.error(
          "[procurement] Provider extraction failed:",
          timedOut ? "timeout" : error?.message || "unknown error"
        );

        json(res, timedOut ? 504 : 502, {
          error: timedOut
            ? "Provider extraction timed out."
            : "Unable to extract the provider page."
        });
      }

      return;
    }

    const query = typeof body?.query === "string"
      ? body.query.trim().replace(/[\u0000-\u001f]/g, " ")
      : "";

    const region = typeof body?.region === "string"
      ? body.region.trim().slice(0, 80)
      : "";

    if (query.length < 3 || query.length > MAX_QUERY_LENGTH) {
      json(res, 400, {
        error: `Search query must be between 3 and ${MAX_QUERY_LENGTH} characters.`,
      });
      return;
    }

    const cacheKey = cacheKeyFor("search", {
      query: query.toLowerCase().replace(/\\s+/g, " "),
      region: region.toLowerCase().replace(/\\s+/g, " ")
    });

    const cached = await readCachedResponse(cacheKey, "search");

    if (cached) {
      const priorEvidence = await getPriorEvidence(query, region);

      json(res, 200, {
        ...cached.value,
        priorEvidence,
        cacheHit: true,
        cacheAgeMs: cached.ageMs,
        cacheLayer: cached.layer
      });
      return;
    }

    if (!apiKey) {
      json(res, 503, {
        error: "Firecrawl is not configured on the procurement server.",
      });
      return;
    }

    const priorEvidence = await getPriorEvidence(query, region);

    const searchQuery = [
      query,
      region ? `Region: ${region}.` : "",
      "Find official service providers, pricing pages, public rates and service terms.",
    ].filter(Boolean).join(" ");

    try {
      const response = await fetchImpl(FIRECRAWL_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query: searchQuery,
          limit: RESULT_LIMIT,
          sources: ["web"],
          scrapeOptions: {
            formats: ["markdown"],
            onlyMainContent: true,
          },
        }),
        signal: AbortSignal.timeout(35_000),
      });

      if (!response.ok) {
        const status = response.status === 429 ? 429 : 502;
        json(res, status, {
          error: response.status === 401
            ? "Firecrawl rejected the server credentials."
            : response.status === 429
              ? "Firecrawl rate limit reached. Try again later."
              : `Firecrawl search failed with HTTP ${response.status}.`,
        });
        return;
      }

      const payload = await response.json();

      if (payload?.success === false) {
        json(res, 502, { error: "Firecrawl could not complete this search." });
        return;
      }

      const sourceArtifacts = [];
      const results = normalizeResults(payload, sourceArtifacts);

      const responseBody = {
        requestId: randomUUID(),
        query,
        retrievedAt: new Date(clock()).toISOString(),
        provider: "Firecrawl",
        resultCount: results.length,
        results,
        disclaimer:
          "Search evidence is not a provider endorsement, binding quote, or vendor allowlist. Verify the source and terms before authorizing a payment channel.",
      };

      try {
        await writeCachedResponse(
          cacheKey, "search", responseBody, sourceArtifacts
        );
      } catch (cacheError) {
        console.error(
          "[procurement] Search cache write failed:",
          cacheError?.message || "unknown error"
        );
      }

      json(res, 200, {
        ...responseBody,
        priorEvidence,
        cacheHit: false,
        cacheAgeMs: 0,
        cacheLayer: "origin"
      });
    } catch (error) {
      const timedOut = error?.name === "TimeoutError"
        || error?.name === "AbortError";

      console.error(
        "[procurement] Search request failed:",
        timedOut ? "timeout" : error?.message || "unknown error"
      );

      json(res, timedOut ? 504 : 502, {
        error: timedOut
          ? "Procurement search timed out. Please retry."
          : "Unable to reach the procurement search provider.",
      });
    }
  }

  const server = createHttpServer((req, res) => {
    void route(req, res).catch((error) => {
      console.error("[procurement] Request handler error:", error?.message);
      if (!res.headersSent) {
        json(res, 500, { error: "Internal procurement service error." });
      } else {
        res.destroy();
      }
    });
  });

  server.requestTimeout = 75_000;
  return server;
}

const entry = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : "";

if (import.meta.url === entry) {
  const port = Number(
    process.env.PORT || process.env.QUORANTA_PROCUREMENT_PORT || 8787
  );

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid procurement API port.");
  }

  const server = createProcurementServer();

  server.listen(port, "0.0.0.0", () => {
    console.log("==============================================");
    console.log(" QUORANTA PROCUREMENT API");
    console.log("==============================================");
    console.log(`Listening on http://0.0.0.0:${port}`);
    console.log(`Firecrawl configured: ${Boolean(process.env.FIRECRAWL_API_KEY)}`);
    console.log("Health: /healthz");
    console.log("Search: POST /v1/procurement/search");
    console.log("==============================================");
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
    });
  }
}
