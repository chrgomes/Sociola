create table if not exists login_status (
  user_id text primary key,
  suspended boolean not null default false,
  reason text not null default '',
  updated_by text,
  updated_at timestamptz not null default now()
);
