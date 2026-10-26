create table if not exists chat_hooks (
  org_id text not null references organizations(id) on delete cascade,
  provider text not null,
  webhook_url text not null,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (org_id, provider)
);
