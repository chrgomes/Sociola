-- Sociola workspace schema. Tenant rows are always reached through memberships.

create table if not exists organizations (
  id text primary key,
  name text not null,
  slug text not null unique,
  owner_user_id text not null,
  plan text not null default 'trial',
  timezone text not null default 'America/Toronto',
  require_approval boolean not null default true,
  suspended boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists memberships (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  user_id text,
  email text,
  role text not null,
  status text not null default 'active',
  created_at timestamptz not null default now()
);
create unique index if not exists memberships_org_user_uq on memberships (org_id, user_id) where user_id is not null;
create index if not exists memberships_email_idx on memberships (lower(email));

create table if not exists brands (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  name text not null,
  industry text not null default '',
  audience text not null default '',
  voice text not null default '',
  guidelines text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists brands_org_idx on brands (org_id);

create table if not exists social_accounts (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  brand_id text references brands(id) on delete set null,
  provider text not null,
  handle text not null,
  display_name text not null,
  status text not null default 'sandbox',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, provider, handle)
);
create index if not exists social_accounts_org_idx on social_accounts (org_id);

create table if not exists campaigns (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  brand_id text references brands(id) on delete set null,
  name text not null,
  objective text not null default '',
  audience text not null default '',
  starts_on date,
  ends_on date,
  budget_cents integer not null default 0,
  kpi_name text not null default '',
  kpi_target text not null default '',
  kpi_actual text not null default '',
  notes text not null default '',
  status text not null default 'planned',
  is_sample boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists campaigns_org_idx on campaigns (org_id);

create table if not exists media_assets (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  name text not null,
  mime text not null,
  size_bytes integer not null,
  width integer,
  height integer,
  alt text not null default '',
  folder text not null default 'Library',
  tags text not null default '',
  data_url text,
  license_note text not null default '',
  expires_on date,
  storage_note text not null default '',
  is_sample boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index if not exists media_assets_org_idx on media_assets (org_id);

create table if not exists posts (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  brand_id text references brands(id) on delete set null,
  campaign_id text references campaigns(id) on delete set null,
  status text not null,
  master_caption text not null default '',
  notes text not null default '',
  tags text not null default '',
  scheduled_at timestamptz,
  timezone text not null default 'America/Toronto',
  is_sample boolean not null default false,
  created_by text not null,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists posts_org_idx on posts (org_id, status);
create index if not exists posts_schedule_idx on posts (org_id, scheduled_at);

create table if not exists post_variants (
  id text primary key,
  post_id text not null references posts(id) on delete cascade,
  org_id text not null,
  provider text not null,
  account_id text,
  caption text not null default '',
  title text not null default '',
  alt_text text not null default '',
  media_ids text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists post_variants_post_idx on post_variants (post_id);

create table if not exists post_versions (
  id text primary key,
  post_id text not null references posts(id) on delete cascade,
  org_id text not null,
  snapshot text not null,
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists post_comments (
  id text primary key,
  post_id text not null references posts(id) on delete cascade,
  org_id text not null,
  user_id text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists approvals (
  id text primary key,
  post_id text not null references posts(id) on delete cascade,
  org_id text not null,
  status text not null,
  comment text not null default '',
  actor_user_id text,
  created_at timestamptz not null default now()
);
create index if not exists approvals_org_idx on approvals (org_id, status);

create table if not exists publish_attempts (
  id text primary key,
  post_id text not null references posts(id) on delete cascade,
  org_id text not null,
  provider text not null,
  idempotency_key text not null unique,
  outcome text not null,
  detail text not null,
  created_at timestamptz not null default now()
);
create index if not exists publish_attempts_org_idx on publish_attempts (org_id, created_at);

create table if not exists inbox_threads (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  provider text not null,
  author text not null,
  subject text not null default '',
  status text not null default 'open',
  assignee_user_id text,
  labels text not null default '',
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inbox_threads_org_idx on inbox_threads (org_id, status);

create table if not exists inbox_messages (
  id text primary key,
  thread_id text not null references inbox_threads(id) on delete cascade,
  org_id text not null,
  body text not null,
  direction text not null,
  author text not null,
  created_at timestamptz not null default now()
);

create table if not exists saved_replies (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  title text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists content_templates (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  name text not null,
  body text not null,
  providers text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists automations (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  name text not null,
  trigger text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists automation_runs (
  id text primary key,
  automation_id text not null references automations(id) on delete cascade,
  org_id text not null,
  status text not null,
  detail text not null,
  created_at timestamptz not null default now()
);

create table if not exists notifications (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  user_id text not null,
  title text not null,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications (org_id, user_id, read);

create table if not exists audit_logs (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  user_id text not null,
  action text not null,
  entity text not null,
  entity_id text not null default '',
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_org_idx on audit_logs (org_id, created_at);

create table if not exists ai_runs (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  user_id text not null,
  kind text not null,
  prompt text not null,
  output text not null,
  created_at timestamptz not null default now()
);

create table if not exists usage_counters (
  org_id text not null references organizations(id) on delete cascade,
  metric text not null,
  period text not null,
  amount integer not null default 0,
  primary key (org_id, metric, period)
);

create table if not exists listening_queries (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  keyword text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
