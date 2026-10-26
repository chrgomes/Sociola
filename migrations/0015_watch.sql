alter table platform_data_requests add column if not exists due_at timestamptz;
update platform_data_requests
set due_at = created_at + interval '30 days'
where kind = 'deletion' and due_at is null;
