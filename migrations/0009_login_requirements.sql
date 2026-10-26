create table if not exists login_requirements (
  user_id text primary key,
  must_change_password boolean not null default true
);
