create table if not exists ai_spend_alerts (
  id text primary key,
  org_id text references organizations(id) on delete cascade,
  run_limit integer not null,
  note text not null default '',
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists retention_policies (
  org_id text primary key references organizations(id) on delete cascade,
  days integer not null,
  note text not null default '',
  updated_by text not null,
  updated_at timestamptz not null default now()
);
