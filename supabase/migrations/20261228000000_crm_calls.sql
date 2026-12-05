-- Calls placed from the CRM in the browser (Twilio Voice), each recorded both sides for replay.
-- One row per call: who placed it, which client, how it ended, and the Twilio recording.
-- Service role only, like the other crm_ tables. The audio stays in Twilio; the app streams it to signed-in members.

create table if not exists public.crm_calls (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  client_id uuid not null references public.crm_clients (id) on delete cascade,
  member_id uuid references public.crm_members (id) on delete set null,
  caller text,                       -- who placed it (name or email), kept if they leave the team
  to_phone text not null,            -- the number dialed, +1XXXXXXXXXX
  from_phone text,                   -- the caller ID used
  call_sid text unique,              -- Twilio's id for the browser leg
  status text not null default 'started', -- started, then Twilio's: completed, busy, no-answer, failed, canceled
  duration_seconds int,              -- time talking (from answer)
  recording_sid text,
  recording_url text,                -- Twilio's URL (needs our credentials; never sent to the browser)
  recording_seconds int,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists crm_calls_client_idx on public.crm_calls (agency_id, client_id, started_at desc);
alter table public.crm_calls enable row level security;

notify pgrst, 'reload schema';
