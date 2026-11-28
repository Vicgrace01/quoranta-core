-- Private, content-addressed source artifacts.
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'quoranta-procurement-evidence',
  'quoranta-procurement-evidence',
  false,
  524288,
  array['text/markdown', 'text/plain']
)
on conflict (id) do update
set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.procurement_source_artifacts (
  id uuid primary key default gen_random_uuid(),

  bucket_id text not null default 'quoranta-procurement-evidence'
    check (bucket_id = 'quoranta-procurement-evidence'),

  object_path text not null unique,
  content_sha256 text not null
    check (content_sha256 ~ '^[0-9a-f]{64}$'),

  content_bytes bigint not null
    check (content_bytes >= 0),

  content_type text not null
    check (content_type in ('text/markdown', 'text/plain')),

  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  retention_until timestamptz not null
);

create index if not exists procurement_source_artifacts_retention_idx
  on public.procurement_source_artifacts (retention_until);

create index if not exists procurement_source_artifacts_hash_idx
  on public.procurement_source_artifacts (content_sha256);

alter table public.procurement_source_artifacts
  enable row level security;

revoke all on public.procurement_source_artifacts
  from anon, authenticated;

grant select, insert, update, delete
  on public.procurement_source_artifacts to service_role;

alter table public.procurement_evidence
  add column if not exists artifact_id uuid
  references public.procurement_source_artifacts(id)
  on delete set null;

create index if not exists procurement_evidence_artifact_idx
  on public.procurement_evidence (artifact_id);
