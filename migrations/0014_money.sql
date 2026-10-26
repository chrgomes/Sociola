alter table ai_ledger add column if not exists model text not null default '';
alter table ai_ledger add column if not exists input_tokens integer not null default 0;
alter table ai_ledger add column if not exists output_tokens integer not null default 0;
alter table ai_ledger add column if not exists cost_micros integer not null default 0;
alter table ai_ledger add column if not exists priced boolean not null default false;

create table if not exists ai_rates (
  provider text not null,
  model text not null,
  input_micros_per_mtok integer not null,
  output_micros_per_mtok integer not null,
  updated_at timestamptz not null default now(),
  primary key (provider, model)
);

alter table ai_spend_alerts add column if not exists cost_limit_cents integer not null default 0;

create table if not exists provider_payments (
  id text primary key,
  provider text not null,
  provider_ref text not null unique,
  org_id text,
  amount_cents integer not null,
  currency text not null default 'usd',
  created_at timestamptz not null default now()
);
