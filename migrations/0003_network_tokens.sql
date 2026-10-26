alter table social_accounts add column if not exists access_token text;
alter table social_accounts add column if not exists refresh_token text;
alter table social_accounts add column if not exists external_id text;
alter table social_accounts add column if not exists scopes text;

create table if not exists oauth_states (
  state text primary key,
  org_id text not null,
  user_id text not null,
  provider text not null,
  code_verifier text,
  created_at timestamptz not null default now()
);
