-- Decouple semantic procurement memory from the short-lived API cache.
-- Evidence is retained for a bounded period and remains tied to its
-- original private source artifact.

create table public.procurement_memory_evidence (
  id uuid primary key default gen_random_uuid(),

  source_url text not null,
  evidence_type text not null,

  content_sha256 text not null
    check (content_sha256 ~ '^[0-9a-f]{64}$'),

  evidence_body jsonb not null,

  observed_at timestamptz not null,

  artifact_id uuid not null
    references public.procurement_source_artifacts(id) on delete restrict,

  origin_cache_key text not null,

  expires_at timestamptz not null,

  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),

  unique (source_url, content_sha256)
);

create index procurement_memory_evidence_expiry_idx
  on public.procurement_memory_evidence (expires_at);

create index procurement_memory_evidence_artifact_idx
  on public.procurement_memory_evidence (artifact_id);

alter table public.procurement_memory_evidence
  enable row level security;

revoke all on public.procurement_memory_evidence
  from public, anon, authenticated;

grant select, insert, update, delete
  on public.procurement_memory_evidence to service_role;

-- Preserve eligible source-backed evidence already captured by the
-- short-lived cache implementation.
insert into public.procurement_memory_evidence (
  source_url,
  evidence_type,
  content_sha256,
  evidence_body,
  observed_at,
  artifact_id,
  origin_cache_key,
  expires_at,
  first_seen_at,
  last_seen_at
)
select
  e.source_url,
  e.evidence_type,
  e.content_sha256,
  e.evidence_body,
  e.observed_at,
  e.artifact_id,
  e.cache_key,
  greatest(e.expires_at, now() + interval '7 days'),
  e.first_seen_at,
  e.last_seen_at
from public.procurement_evidence e
join public.procurement_source_artifacts a
  on a.id = e.artifact_id
where e.artifact_id is not null
on conflict (source_url, content_sha256) do update
set
  evidence_type = excluded.evidence_type,
  evidence_body = excluded.evidence_body,
  observed_at = excluded.observed_at,
  artifact_id = excluded.artifact_id,
  origin_cache_key = excluded.origin_cache_key,
  expires_at = greatest(
    public.procurement_memory_evidence.expires_at,
    excluded.expires_at
  ),
  last_seen_at = greatest(
    public.procurement_memory_evidence.last_seen_at,
    excluded.last_seen_at
  );

-- Keep the underlying private source object eligible for the same
-- retention period as its durable evidence.
update public.procurement_source_artifacts a
set retention_until = greatest(
  a.retention_until,
  m.expires_at
)
from public.procurement_memory_evidence m
where m.artifact_id = a.id;

-- Move vector references from disposable cache evidence to durable evidence.
alter table public.procurement_evidence_embeddings
  drop constraint if exists procurement_evidence_embeddings_evidence_id_fkey;

with mapped_vectors as (
  select
    v.ctid,
    m.id as memory_id,
    v.chunk_index,
    row_number() over (
      partition by m.id, v.chunk_index
      order by v.embedded_at desc, v.ctid
    ) as duplicate_rank
  from public.procurement_evidence_embeddings v
  join public.procurement_evidence old
    on old.id = v.evidence_id
  join public.procurement_memory_evidence m
    on m.source_url = old.source_url
   and m.content_sha256 = old.content_sha256
)
delete from public.procurement_evidence_embeddings v
using mapped_vectors d
where v.ctid = d.ctid
  and d.duplicate_rank > 1;

update public.procurement_evidence_embeddings v
set evidence_id = m.id
from public.procurement_evidence old
join public.procurement_memory_evidence m
  on m.source_url = old.source_url
 and m.content_sha256 = old.content_sha256
where v.evidence_id = old.id;

do $$
begin
  if exists (
    select 1
    from public.procurement_evidence_embeddings v
    left join public.procurement_memory_evidence m
      on m.id = v.evidence_id
    where m.id is null
  ) then
    raise exception
      'Cannot migrate semantic vectors: one or more evidence references lack durable source records.';
  end if;
end;
$$;

alter table public.procurement_evidence_embeddings
  add constraint procurement_evidence_embeddings_evidence_id_fkey
  foreign key (evidence_id)
  references public.procurement_memory_evidence(id)
  on delete cascade;

-- Semantic retrieval now uses the durable evidence table, not the
-- disposable procurement_cache table.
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
  join public.procurement_memory_evidence e
    on e.id = v.evidence_id
  join public.procurement_source_artifacts a
    on a.id = e.artifact_id
  where
    p_match_threshold between 0 and 1
    and e.expires_at > now()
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

create or replace function public.cleanup_expired_procurement_memory_evidence()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  removed_count bigint;
begin
  delete from public.procurement_memory_evidence
  where expires_at <= now();

  get diagnostics removed_count = row_count;
  return removed_count;
end;
$$;

revoke all on function public.cleanup_expired_procurement_memory_evidence()
  from public, anon, authenticated;

grant execute on function public.cleanup_expired_procurement_memory_evidence()
  to service_role;
