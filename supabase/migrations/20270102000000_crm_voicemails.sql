-- Voicemail on the CRM caller ID: when a client calls back the number our CRM calls come from, Twilio plays a
-- greeting and records a message. We keep the recording (it stays in Twilio), transcribe it, match the caller to a
-- client by phone, add a note to their page and DM the team on Slack.
-- Plus the 9 AM Pacific Slack digest of tasks due, sent once a day per agency (task_digest_on claims the day).
-- Needs 20261228000000_crm_calls.sql first.

create table if not exists public.crm_voicemails (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  client_id uuid references public.crm_clients (id) on delete set null, -- null when the number isn't a client's
  from_phone text not null,           -- who called, as Twilio gave it
  call_sid text unique,               -- Twilio's id for the incoming call
  recording_sid text,
  recording_url text,                 -- Twilio's URL (needs our credentials; played through /api/crm/voicemails/[id]/audio)
  recording_seconds int,
  transcript text,
  status text not null default 'ringing', -- ringing, then recorded (a message came in) or notified (Slack sent)
  created_at timestamptz not null default now()
);

create index if not exists crm_voicemails_agency_idx on public.crm_voicemails (agency_id, created_at desc);
create index if not exists crm_voicemails_client_idx on public.crm_voicemails (client_id, created_at desc) where client_id is not null;

-- Service role only, like the other crm_ tables
alter table public.crm_voicemails enable row level security;

alter table public.crm_agencies
  add column if not exists task_digest_on date; -- the Pacific date the last 9 AM tasks digest went out
