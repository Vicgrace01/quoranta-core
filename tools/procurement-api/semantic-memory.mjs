import { createHash } from "node:crypto";

export const EMBEDDING_MODEL = "gemini-embedding-2";
export const EMBEDDING_DIMENSIONS = 768;

const DEFAULT_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta";

const BUCKET_ID = "quoranta-procurement-evidence";
const MAX_CHUNK_CHARS = 5_500;
const CHUNK_OVERLAP = 350;
const MAX_CHUNKS_PER_EVIDENCE = 3;
const MAX_SUMMARY_CHARS = 1_500;

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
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
  return sha256(canonicalJson(value));
}

function isSha256(value) {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function makeChunks(text) {
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Source artifact contains no usable text.");
  }

  const ranges = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + MAX_CHUNK_CHARS, text.length);

    if (end < text.length) {
      const boundary = text.lastIndexOf("\n\n", end);
      if (boundary > start + Math.floor(MAX_CHUNK_CHARS * 0.55)) {
        end = boundary;
      }
    }

    if (end <= start) {
      end = Math.min(start + MAX_CHUNK_CHARS, text.length);
    }

    ranges.push({ start, end });

    if (end >= text.length) break;

    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }

  if (ranges.length <= MAX_CHUNKS_PER_EVIDENCE) {
    return ranges;
  }

  // Sample the document from beginning to end instead of indexing
  // only the first section of long supplier pages.
  const selected = [];

  for (let i = 0; i < MAX_CHUNKS_PER_EVIDENCE; i += 1) {
    const position = Math.round(
      i * (ranges.length - 1) / (MAX_CHUNKS_PER_EVIDENCE - 1)
    );

    selected.push(ranges[position]);
  }

  return selected;
}

function validateVector(values) {
  if (
    !Array.isArray(values) ||
    values.length !== EMBEDDING_DIMENSIONS ||
    !values.every(Number.isFinite)
  ) {
    throw new Error(
      `Gemini returned an invalid embedding; expected ${EMBEDDING_DIMENSIONS} finite values.`
    );
  }

  const norm = Math.sqrt(
    values.reduce((sum, value) => sum + value * value, 0)
  );

  if (!Number.isFinite(norm) || norm < 1e-12) {
    throw new Error("Gemini returned a zero-length embedding.");
  }

  return values;
}

function validDate(value, now) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed > now;
}

export function createProcurementSemanticMemory({
  apiKey,
  supabaseClient,
  fetchImpl = globalThis.fetch,
  endpoint = DEFAULT_ENDPOINT,
  clock = Date.now,
  logger = console
} = {}) {
  const configured =
    typeof apiKey === "string" &&
    apiKey.length >= 10 &&
    Boolean(supabaseClient) &&
    typeof fetchImpl === "function";

  async function embed(text, purpose = "document") {
    if (!configured) {
      throw new Error("Semantic memory is not configured.");
    }

    if (typeof text !== "string" || !text.trim() || text.length > 8_000) {
      throw new Error("Embedding input must contain 1–8000 characters.");
    }

    const preparedText = purpose === "query"
      ? `task: search result | query: ${text}`
      : text;

    const url =
      `${endpoint.replace(/\/+$/, "")}/models/` +
      `${EMBEDDING_MODEL}:embedContent`;

    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        content: {
          parts: [{ text: preparedText }]
        },
        output_dimensionality: EMBEDDING_DIMENSIONS
      }),
      signal: AbortSignal.timeout(45_000)
    });

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      const message = String(payload?.error?.message ?? "Unknown API error")
        .slice(0, 300);

      throw new Error(
        `Gemini embedding failed with HTTP ${response.status}: ${message}`
      );
    }

    return validateVector(payload?.embedding?.values);
  }

  async function downloadArtifact({
    bucketId,
    objectPath,
    expectedSha256,
    expectedBytes
  }) {
    if (
      bucketId !== BUCKET_ID ||
      typeof objectPath !== "string" ||
      !objectPath.startsWith("sha256/") ||
      !isSha256(expectedSha256) ||
      !Number.isSafeInteger(Number(expectedBytes)) ||
      Number(expectedBytes) < 0
    ) {
      throw new Error("Invalid private source-artifact reference.");
    }

    const { data, error } = await supabaseClient
      .storage
      .from(bucketId)
      .download(objectPath);

    if (error) throw error;
    if (!data || typeof data.arrayBuffer !== "function") {
      throw new Error("Private source-artifact download returned no file.");
    }

    const bytes = Buffer.from(await data.arrayBuffer());

    if (bytes.length !== Number(expectedBytes)) {
      throw new Error("Source-artifact byte count does not match metadata.");
    }

    if (sha256(bytes) !== expectedSha256) {
      throw new Error("Source-artifact SHA-256 verification failed.");
    }

    return bytes.toString("utf8");
  }

  async function indexEvidence({
    evidenceId,
    evidenceSha256,
    evidenceType,
    evidenceBody,
    sourceUrl,
    artifactId,
    artifact
  }) {
    if (!configured) {
      return { indexed: false, reason: "not_configured" };
    }

    if (
      typeof evidenceId !== "string" ||
      !isSha256(evidenceSha256) ||
      typeof evidenceType !== "string" ||
      !isSha256(artifact?.contentSha256) ||
      typeof artifactId !== "string" ||
      !evidenceBody ||
      typeof evidenceBody !== "object"
    ) {
      throw new Error("Evidence indexing metadata is incomplete.");
    }

    if (hashJson(evidenceBody) !== evidenceSha256) {
      throw new Error("Evidence JSON SHA-256 verification failed.");
    }

    const markdown = await downloadArtifact({
      bucketId: artifact.bucketId,
      objectPath: artifact.objectPath,
      expectedSha256: artifact.contentSha256,
      expectedBytes: artifact.contentBytes
    });

    const ranges = makeChunks(markdown);
    const summary = JSON.stringify(evidenceBody ?? {})
      .slice(0, MAX_SUMMARY_CHARS);

    let title = "Supplier source";

    try {
      title =
        evidenceBody?.providerName ||
        evidenceBody?.title ||
        new URL(sourceUrl).hostname;
    } catch {
      // The original source URL is validated by the procurement service.
    }

    title = String(title).slice(0, 180);

    const rows = [];

    for (let chunkIndex = 0; chunkIndex < ranges.length; chunkIndex += 1) {
      const range = ranges[chunkIndex];
      const excerpt = markdown.slice(range.start, range.end);

      const documentText =
        `title: ${title} | text: ${summary}\n` +
        `source excerpt:\n${excerpt}`;

      const embedding = await embed(documentText, "document");

      rows.push({
        evidence_id: evidenceId,
        artifact_id: artifactId,
        chunk_index: chunkIndex,
        chunk_start: range.start,
        chunk_end: range.end,
        evidence_sha256: evidenceSha256,
        artifact_sha256: artifact.contentSha256,
        chunk_sha256: sha256(Buffer.from(excerpt, "utf8")),
        model: EMBEDDING_MODEL,
        dimensions: EMBEDDING_DIMENSIONS,
        embedding
      });
    }

    const { error } = await supabaseClient
      .from("procurement_evidence_embeddings")
      .upsert(rows, {
        onConflict: "evidence_id,chunk_index"
      });

    if (error) throw error;

    return {
      indexed: true,
      evidenceId,
      chunksIndexed: rows.length,
      artifactSha256: artifact.contentSha256
    };
  }

  async function search(query, {
    threshold = 0.68,
    limit = 8
  } = {}) {
    if (!configured) {
      return { available: false, matches: [] };
    }

    if (
      typeof query !== "string" ||
      query.trim().length < 3 ||
      query.length > 1_000
    ) {
      throw new Error("Semantic search query must contain 3–1000 characters.");
    }

    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
      throw new Error("Semantic similarity threshold must be between 0 and 1.");
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      throw new Error("Semantic search limit must be between 1 and 20.");
    }

    const queryEmbedding = await embed(query.trim(), "query");

    const { data, error } = await supabaseClient.rpc(
      "match_procurement_evidence",
      {
        p_query_embedding: queryEmbedding,
        p_match_threshold: threshold,
        p_match_count: limit
      }
    );

    if (error) throw error;

    const matches = [];
    const artifactCache = new Map();
    const now = clock();

    for (const row of data ?? []) {
      if (
        !row ||
        !isSha256(row.evidence_sha256) ||
        !isSha256(row.artifact_sha256) ||
        !isSha256(row.chunk_sha256) ||
        !row.evidence_body ||
        typeof row.evidence_body !== "object" ||
        hashJson(row.evidence_body) !== row.evidence_sha256 ||
        row.artifact_id == null ||
        Number(row.similarity) < threshold ||
        !Number.isFinite(Number(row.similarity)) ||
        !validDate(row.expires_at, now) ||
        !validDate(row.artifact_retention_until, now) ||
        !Number.isInteger(row.chunk_start) ||
        !Number.isInteger(row.chunk_end) ||
        row.chunk_end <= row.chunk_start
      ) {
        continue;
      }

      const cacheKey = [
        row.artifact_bucket_id,
        row.artifact_object_path,
        row.artifact_sha256
      ].join("|");

      try {
        let markdown = artifactCache.get(cacheKey);

        if (markdown === undefined) {
          markdown = await downloadArtifact({
            bucketId: row.artifact_bucket_id,
            objectPath: row.artifact_object_path,
            expectedSha256: row.artifact_sha256,
            expectedBytes: row.artifact_content_bytes
          });

          artifactCache.set(cacheKey, markdown);
        }

        const excerpt = markdown.slice(row.chunk_start, row.chunk_end);

        if (
          !excerpt ||
          sha256(Buffer.from(excerpt, "utf8")) !== row.chunk_sha256
        ) {
          continue;
        }

        matches.push({
          ...row,
          sourceExcerpt: excerpt
        });
      } catch (error) {
        logger.warn?.(
          "[procurement-semantic] Skipped unverified artifact:",
          error?.message || "integrity verification failed"
        );
      }
    }

    return {
      available: true,
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      matches
    };
  }

  return {
    configured,
    embed,
    indexEvidence,
    search
  };
}
