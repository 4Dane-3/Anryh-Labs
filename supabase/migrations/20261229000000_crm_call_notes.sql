-- Call notes: after a recorded CRM call, the recording is transcribed (one channel per side), Claude writes a
-- summary (saved as a note) and the next steps it heard (saved as tasks, with a time when one was said), and
-- Migz DMs a reminder in Slack when each of those tasks is due. Needs 20261228000000_crm_calls.sql first.

alter table public.crm_calls
  add column if not exists transcript jsonb, -- [{ "who": 0 | 1, "start": seconds, "text": "…" }], 0 = caller, 1 = client
  add column if not exists summary text,
  add column if not exists notes_status text check (notes_status in ('working', 'done', 'failed', 'skipped')),
  add column if not exists notes_attempts int not null default 0,
  add column if not exists notes_at timestamptz; -- when the current or last attempt started

create index if not exists crm_calls_notes_idx on public.crm_calls (notes_status, notes_at) where recording_url is not null;

alter table public.crm_tasks
  add column if not exists due_at timestamptz, -- a time of day, when one was given ("call back at 3")
  add column if not exists remind_at timestamptz, -- when Migz pings Slack about it; null = no ping
  add column if not exists reminded_at timestamptz,
  add column if not exists call_id uuid references public.crm_calls (id) on delete set null;

create index if not exists crm_tasks_remind_idx on public.crm_tasks (remind_at) where reminded_at is null and done_at is null and remind_at is not null;

notify pgrst, 'reload schema';
