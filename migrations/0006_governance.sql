alter table platform_admins add column if not exists role text not null default 'super';

create table if not exists platform_audit (
  id text primary key,
  actor_id text not null,
  action text not null,
  target text not null default '',
  reason text not null default '',
  result text not null default 'ok',
  created_at timestamptz not null default now()
);

create table if not exists support_sessions (
  id text primary key,
  actor_id text not null,
  org_id text not null references organizations(id) on delete cascade,
  reason text not null,
  expires_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists feature_flags (
  key text primary key,
  enabled boolean not null default true,
  updated_by text,
  updated_at timestamptz not null default now()
);

create table if not exists billing_adjustments (
  id text primary key,
  actor_id text not null,
  org_id text not null,
  kind text not null,
  amount_cents integer,
  reason text not null,
  result text not null,
  created_at timestamptz not null default now()
);
