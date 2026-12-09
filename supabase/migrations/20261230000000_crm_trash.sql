-- Deleted CRM clients, kept for a few minutes so a delete can be undone. Each row is one delete
-- (one client or a bulk selection) with the clients and everything that cascaded from them.
-- The crm-reminders cron purges rows past the undo window and cancels their Zoom meetings then.
create table if not exists public.crm_trash (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  payload jsonb not null,
  client_count int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists crm_trash_created_idx on public.crm_trash (created_at);

alter table public.crm_trash enable row level security;

notify pgrst, 'reload schema';
