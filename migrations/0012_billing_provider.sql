alter table organizations add column if not exists billing_provider text not null default '';
alter table organizations add column if not exists billing_status text not null default '';
alter table organizations add column if not exists billing_customer text not null default '';
alter table organizations add column if not exists billing_subscription text not null default '';
