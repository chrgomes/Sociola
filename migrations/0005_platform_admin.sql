create table if not exists platform_admins (
  user_id text primary key,
  created_at timestamptz not null default now()
);
