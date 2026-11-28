import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createProcurementSemanticMemory,
  EMBEDDING_DIMENSIONS
} from "./semantic-memory.mjs";

const BUCKET = "quoranta-procurement-evidence";
const SOURCE = "# GPU Pricing\n\nH100 compute at $2.40 per hour.";
const SOURCE_BYTES = Buffer.from(SOURCE);
const SOURCE_HASH = createHash("sha256").update(SOURCE_BYTES).digest("hex");
const ARTIFACT_ID = "00000000-0000-4000-8000-000000000001";
const EVIDENCE_ID = "00000000-0000-4000-8000-000000000002";
const VECTOR = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
  i === 0 ? 1 : 0
);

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

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

const TEST_EVIDENCE_BODY = {
  providerName: "Example GPU",
  priceEvidence: ["$2.40 per hour"]
};

const EVIDENCE_HASH = hash(
  Buffer.from(canonicalJson(TEST_EVIDENCE_BODY))
);

function makeFetch(capture = {}) {
  return async (url, options) => {
    capture.url = url;
    capture.request = JSON.parse(options.body);

    return new Response(JSON.stringify({
      embedding: { values: VECTOR }
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };
}

function makeSupabase({
  markdown = SOURCE,
  rpcRows = []
} = {}) {
  const state = {
    downloads: [],
    upserts: [],
    rpcName: null,
    rpcArgs: null
  };

  const client = {
    storage: {
      from(bucket) {
        return {
          async download(path) {
            state.downloads.push({ bucket, path });

            return {
              data: new Blob([markdown]),
              error: null
            };
          }
        };
      }
    },

    from(table) {
      return {
        async upsert(rows, options) {
          state.upserts.push({ table, rows, options });
          return { error: null };
        }
      };
    },

    async rpc(name, args) {
      state.rpcName = name;
      state.rpcArgs = args;
      return { data: rpcRows, error: null };
    }
  };

  return { client, state };
}

function makeMemory({ supabase, fetchImpl = makeFetch(), clock } = {}) {
  return createProcurementSemanticMemory({
    apiKey: "test-gemini-key-not-real",
    supabaseClient: supabase,
    fetchImpl,
    clock,
    logger: { warn() {}, error() {} }
  });
}

function indexArguments() {
  return {
    evidenceId: EVIDENCE_ID,
    evidenceSha256: EVIDENCE_HASH,
    evidenceType: "search_result",
    evidenceBody: TEST_EVIDENCE_BODY,
    sourceUrl: "https://provider.example/pricing",
    artifactId: ARTIFACT_ID,
    artifact: {
      bucketId: BUCKET,
      objectPath: "sha256/ab/example.md",
      contentSha256: SOURCE_HASH,
      contentBytes: SOURCE_BYTES.length
    }
  };
}

function matchRow(overrides = {}) {
  const future = new Date(Date.now() + 60_000).toISOString();

  return {
    evidence_id: EVIDENCE_ID,
    source_url: "https://provider.example/pricing",
    evidence_type: "search_result",
    evidence_body: TEST_EVIDENCE_BODY,
    evidence_sha256: EVIDENCE_HASH,
    observed_at: new Date().toISOString(),
    expires_at: future,
    artifact_id: ARTIFACT_ID,
    artifact_bucket_id: BUCKET,
    artifact_object_path: "sha256/ab/example.md",
    artifact_sha256: SOURCE_HASH,
    artifact_content_bytes: SOURCE_BYTES.length,
    artifact_retention_until: future,
    chunk_index: 0,
    chunk_start: 0,
    chunk_end: SOURCE.length,
    chunk_sha256: hash(SOURCE),
    similarity: 0.91,
    ...overrides
  };
}

test("Gemini embedding request uses the verified model and 768 dimensions", async () => {
  const { client } = makeSupabase();
  const capture = {};
  const memory = makeMemory({
    supabase: client,
    fetchImpl: makeFetch(capture)
  });

  const result = await memory.embed("GPU compute provider pricing", "query");

  assert.equal(result.length, 768);
  assert.equal(capture.url.endsWith(
    "/models/gemini-embedding-2:embedContent"
  ), true);
  assert.equal(capture.request.output_dimensionality, 768);
  assert.match(
    capture.request.content.parts[0].text,
    /^task: search result \| query:/
  );
});

test("Gemini invalid vectors are rejected", async () => {
  const { client } = makeSupabase();
  const memory = makeMemory({
    supabase: client,
    fetchImpl: async () => new Response(JSON.stringify({
      embedding: { values: [0.1, 0.2] }
    }), { status: 200 })
  });

  await assert.rejects(
    memory.embed("GPU providers"),
    /invalid embedding/
  );
});

test("indexing verifies private artifact integrity before writing vectors", async () => {
  const { client, state } = makeSupabase();
  const memory = makeMemory({ supabase: client });

  const result = await memory.indexEvidence(indexArguments());

  assert.equal(result.indexed, true);
  assert.equal(result.chunksIndexed, 1);
  assert.equal(state.downloads.length, 1);
  assert.equal(state.upserts.length, 1);
  assert.equal(
    state.upserts[0].table,
    "procurement_evidence_embeddings"
  );
  assert.equal(
    state.upserts[0].options.onConflict,
    "evidence_id,chunk_index"
  );

  const row = state.upserts[0].rows[0];
  assert.equal(row.evidence_id, EVIDENCE_ID);
  assert.equal(row.artifact_id, ARTIFACT_ID);
  assert.equal(row.artifact_sha256, SOURCE_HASH);
  assert.equal(row.chunk_sha256, hash(SOURCE));
  assert.equal(row.embedding.length, 768);
});

test("indexing rejects a modified source artifact", async () => {
  const { client, state } = makeSupabase({
    markdown: SOURCE + "\nTampered"
  });
  const memory = makeMemory({ supabase: client });

  await assert.rejects(
    memory.indexEvidence(indexArguments()),
    /byte count|SHA-256/
  );

  assert.equal(state.upserts.length, 0);
});

test("semantic retrieval returns only the verified original source excerpt", async () => {
  const { client, state } = makeSupabase({
    rpcRows: [matchRow()]
  });
  const capture = {};
  const memory = makeMemory({
    supabase: client,
    fetchImpl: makeFetch(capture)
  });

  const result = await memory.search("H100 GPU hourly pricing");

  assert.equal(result.available, true);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].sourceExcerpt, SOURCE);
  assert.equal(state.rpcName, "match_procurement_evidence");
  assert.equal(state.rpcArgs.p_match_threshold, 0.68);
  assert.match(
    capture.request.content.parts[0].text,
    /^task: search result \| query:/
  );
});

test("expired evidence is excluded even if returned by the database", async () => {
  const { client, state } = makeSupabase({
    rpcRows: [
      matchRow({
        expires_at: new Date(Date.now() - 60_000).toISOString()
      })
    ]
  });
  const memory = makeMemory({ supabase: client });

  const result = await memory.search("GPU compute");

  assert.equal(result.matches.length, 0);
  assert.equal(state.downloads.length, 0);
});
