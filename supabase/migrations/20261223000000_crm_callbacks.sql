-- Callbacks: a client marked "Callback" gets a date and time, shows on the admin calendar, and staff get a
-- Slack ping when it's set and an hour before (the crm-reminders cron claims callback_reminded_at).
alter table public.crm_clients drop constraint if exists crm_clients_status_check;
alter table public.crm_clients
  add constraint crm_clients_status_check check (status in ('lead', 'contacted', 'callback', 'meeting', 'client', 'lost'));

alter table public.crm_clients
  add column if not exists callback_at timestamptz,
  add column if not exists callback_reminded_at timestamptz;

create index if not exists crm_clients_callback_idx on public.crm_clients (callback_at) where callback_at is not null;

-- Clean up columns from earlier CSV imports:
-- 1. A custom "Industry" column moves into the built-in Industry field, then goes.
update public.crm_clients c
set industry = coalesce(c.industry, nullif(left(trim(c.custom ->> col.id::text), 60), '')),
    custom = c.custom - col.id::text
from public.crm_columns col
where lower(col.label) = 'industry' and c.custom ? col.id::text;
delete from public.crm_columns where lower(label) = 'industry';

-- 2. "City (if listed)" merges into "City" (a City value already there wins), then goes. With no "City"
--    column it's just renamed.
update public.crm_clients c
set custom = (c.custom - src.id::text)
  || case when c.custom ? dst.id::text then '{}'::jsonb else jsonb_build_object(dst.id::text, c.custom -> src.id::text) end
from public.crm_columns src, public.crm_columns dst
where src.label = 'City (if listed)' and dst.label = 'City' and c.custom ? src.id::text;
delete from public.crm_columns
where label = 'City (if listed)' and exists (select 1 from public.crm_columns where label = 'City');
update public.crm_columns set label = 'City' where label = 'City (if listed)';

-- 3. Website, City and State are free text, not choice lists (a choice list drops any value not in it).
update public.crm_columns set type = 'text', options = '[]'::jsonb
where lower(label) in ('website', 'city', 'state') and type = 'select';

notify pgrst, 'reload schema';
