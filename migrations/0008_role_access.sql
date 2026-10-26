create table if not exists role_access (
  org_id text not null references organizations(id) on delete cascade,
  role text not null,
  permission text not null,
  allowed boolean not null,
  primary key (org_id, role, permission)
);
