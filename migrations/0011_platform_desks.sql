create table if not exists platform_incidents (
  id text primary key,
  title text not null,
  severity text not null,
  status text not null,
  owner_name text not null default '',
  detail text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists platform_incident_notes (
  id text primary key,
  incident_id text not null references platform_incidents(id) on delete cascade,
  body text not null,
  actor_id text not null,
  created_at timestamptz not null default now()
);

create table if not exists platform_tickets (
  id text primary key,
  title text not null,
  org_id text references organizations(id) on delete set null,
  requester text not null,
  priority text not null,
  status text not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists platform_ticket_notes (
  id text primary key,
  ticket_id text not null references platform_tickets(id) on delete cascade,
  body text not null,
  actor_id text not null,
  created_at timestamptz not null default now()
);

create table if not exists platform_backups (
  id text primary key,
  kind text not null,
  status text not null,
  integrity text not null,
  note text not null default '',
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists platform_data_requests (
  id text primary key,
  org_id text not null references organizations(id) on delete cascade,
  kind text not null,
  requester text not null,
  status text not null,
  detail text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
