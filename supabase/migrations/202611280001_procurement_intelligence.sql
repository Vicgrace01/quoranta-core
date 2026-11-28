create table if not exists public.procurement_cache (
  cache_key text primary key
    check (cache_key ~ '^[0-9a-f]{64}$'),
  namespace text not null
    check (namespace in ('search', 'evaluate')),
  schema_version smallint not null default 1
    check (schema_version = 1),
  response_body jsonb not null
    check (jsonb_typeof(response_body) = 'object'),
  content_sha256 text not null
    check (content_sha256 ~ '^[0-9a-f]{64}$'),
  cached_at timestamptz not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at > cached_at)
);

create index if not exists procurement_cache_expiry_idx
  on public.procurement_cache (expires_at);

create table if not exists public.procurement_evidence (
  id uuid primary key default gen_random_uuid(),
  cache_key text not null
    references public.procurement_cache(cache_key)
    on delete cascade,
  source_url text not null
    check (source_url ~ '^https?://'),
  evidence_type text not null
    check (evidence_type in ('search_result', 'provider_evaluation')),
  content_sha256 text not null
    check (content_sha256 ~ '^[0-9a-f]{64}$'),
  evidence_body jsonb not null
    check (jsonb_typeof(evidence_body) = 'object'),
  observed_at timestamptz not null,
  expires_at timestamptz not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (cache_key, source_url, content_sha256)
);

create index if not exists procurement_evidence_source_idx
  on public.procurement_evidence (source_url, observed_at desc);

create index if not exists procurement_evidence_expiry_idx
  on public.procurement_evidence (expires_at);

alter table public.procurement_cache enable row level security;
alter table public.procurement_evidence enable row level security;

revoke all on public.procurement_cache from anon, authenticated;
revoke all on public.procurement_evidence from anon, authenticated;

grant usage on schema public to service_role;

grant select, insert, update, delete
  on public.procurement_cache to service_role;

grant select, insert, update, delete
  on public.procurement_evidence to service_role;

create or replace function public.cleanup_expired_procurement_cache()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  removed_count bigint;
begin
  delete from public.procurement_cache
  where expires_at <= now();

  get diagnostics removed_count = row_count;
  return removed_count;
end;
$$;

revoke all on function public.cleanup_expired_procurement_cache()
  from public, anon, authenticated;

grant execute on function public.cleanup_expired_procurement_cache()
  to service_role;
