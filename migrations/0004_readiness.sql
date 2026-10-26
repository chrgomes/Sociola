create table if not exists publish_jobs (
  id text primary key,
  org_id text not null,
  post_id text not null,
  provider text not null,
  idempotency_key text not null unique,
  state text not null,
  attempts integer not null default 0,
  lock_token text,
  locked_at timestamptz,
  detail text not null default '',
  provider_ref text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists publish_jobs_org_idx on publish_jobs (org_id, state, updated_at);

alter table organizations add column if not exists ai_budget_cents integer not null default 2000;

create table if not exists ai_ledger (
  id text primary key,
  org_id text not null,
  user_id text not null,
  feature text not null,
  provider text not null,
  estimated_cents integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_ledger_org_idx on ai_ledger (org_id, created_at);

create table if not exists product_events (
  id text primary key,
  org_id text not null,
  user_id text not null,
  name text not null,
  created_at timestamptz not null default now()
);
create index if not exists product_events_org_idx on product_events (org_id, name);
