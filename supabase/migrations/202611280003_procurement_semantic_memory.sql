-- Persistent semantic memory for verified procurement evidence.
-- Embeddings are tied to exact evidence and private artifact hashes.

create table public.procurement_evidence_embeddings (
  evidence_id uuid not null
    references public.procurement_evidence(id) on delete cascade,

  artifact_id uuid not null
    references public.procurement_source_artifacts(id) on delete cascade,

  chunk_index integer not null check (chunk_index >= 0),
  chunk_start integer not null check (chunk_start >= 0),
  chunk_end integer not null check (chunk_end > chunk_start),

  evidence_sha256 text not null
    check (evidence_sha256 ~ '^[0-9a-f]{64}$'),

  artifact_sha256 text not null
    check (artifact_sha256 ~ '^[0-9a-f]{64}$'),

  chunk_sha256 text not null
    check (chunk_sha256 ~ '^[0-9a-f]{64}$'),

  model text not null
    check (model = 'gemini-embedding-2'),

  dimensions smallint not null
    check (dimensions = 768),

  embedding extensions.vector(768) not null,
  embedded_at timestamptz not null default now(),

  primary key (evidence_id, chunk_index)
);

create index procurement_evidence_embeddings_hnsw_idx
  on public.procurement_evidence_embeddings
  using hnsw (embedding extensions.vector_cosine_ops)
  with (m = 16, ef_construction = 64);

create index procurement_evidence_embeddings_artifact_idx
  on public.procurement_evidence_embeddings (artifact_id);

alter table public.procurement_evidence_embeddings
  enable row level security;

revoke all on public.procurement_evidence_embeddings
  from public, anon, authenticated;

grant select, insert, update, delete
  on public.procurement_evidence_embeddings to service_role;

create or replace function public.match_procurement_evidence(
  p_query_embedding extensions.vector(768),
  p_match_threshold real default 0.68,
  p_match_count integer default 8
)
returns table (
  evidence_id uuid,
  source_url text,
  evidence_type text,
  evidence_body jsonb,
  evidence_sha256 text,
  observed_at timestamptz,
  expires_at timestamptz,
  artifact_id uuid,
  artifact_bucket_id text,
  artifact_object_path text,
  artifact_sha256 text,
  artifact_content_bytes bigint,
  artifact_retention_until timestamptz,
  chunk_index integer,
  chunk_start integer,
  chunk_end integer,
  chunk_sha256 text,
  similarity double precision
)
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select
    e.id,
    e.source_url,
    e.evidence_type,
    e.evidence_body,
    e.content_sha256,
    e.observed_at,
    e.expires_at,
    a.id,
    a.bucket_id,
    a.object_path,
    a.content_sha256,
    a.content_bytes,
    a.retention_until,
    v.chunk_index,
    v.chunk_start,
    v.chunk_end,
    v.chunk_sha256,
    (1 - (v.embedding <=> p_query_embedding))::double precision
  from public.procurement_evidence_embeddings v
  join public.procurement_evidence e
    on e.id = v.evidence_id
  join public.procurement_cache c
    on c.cache_key = e.cache_key
  join public.procurement_source_artifacts a
    on a.id = e.artifact_id
  where
    p_match_threshold between 0 and 1
    and e.expires_at > now()
    and c.expires_at > now()
    and a.retention_until > now()
    and a.bucket_id = 'quoranta-procurement-evidence'
    and v.artifact_id = e.artifact_id
    and v.evidence_sha256 = e.content_sha256
    and v.artifact_sha256 = a.content_sha256
    and (1 - (v.embedding <=> p_query_embedding))
      >= p_match_threshold
  order by v.embedding <=> p_query_embedding
  limit least(greatest(coalesce(p_match_count, 8), 1), 20);
$$;

revoke all on function public.match_procurement_evidence(
  extensions.vector, real, integer
) from public, anon, authenticated;

grant execute on function public.match_procurement_evidence(
  extensions.vector, real, integer
) to service_role;
