-- Each agency gets what Anryh Labs has: Slack pings from Migz (callbacks, info emails, online bookings,
-- meeting answers) and its own ElevenLabs voice agent for live demo calls.
-- Service role only, like the other crm_ tables.

-- Where Migz DMs a member in Slack (their member ID: U… or W…). Empty = no Slack pings for them.
alter table public.crm_members add column if not exists slack_user_id text
  check (slack_user_id is null or slack_user_id ~ '^[UW][A-Z0-9]{6,20}$');

-- An agency's own ElevenLabs agent and phone number, for demo calls from the CRM.
-- The API key is encrypted by the app (AES-256-GCM) before it's stored, and never sent to the browser.
create table if not exists public.crm_agency_voice (
  agency_id uuid primary key references public.crm_agencies (id) on delete cascade,
  api_key_enc text not null,
  agent_id text not null check (agent_id ~ '^agent_[A-Za-z0-9]+$'),
  agent_name text,
  phone_number_id text not null check (phone_number_id ~ '^phnum_[A-Za-z0-9]+$'),
  phone_number text, -- the number the call comes from, as ElevenLabs reports it
  provider text not null default 'twilio' check (provider in ('twilio', 'sip_trunk')),
  connected_by text,
  updated_at timestamptz not null default now()
);
alter table public.crm_agency_voice enable row level security;

notify pgrst, 'reload schema';
