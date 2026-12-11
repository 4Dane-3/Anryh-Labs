-- Calling from the CRM for every agency, on its own Twilio account. An owner pastes their Twilio Account SID and
-- Auth Token and picks one of their numbers; the app creates a Twilio API key and a TwiML App pointing at our
-- call webhooks, and points the number's incoming calls at our voicemail. Transcripts run on the agency's own
-- ElevenLabs key and the call write-up (summary, tasks) on its own Anthropic key. Anryh Labs keeps its env setup.
-- Secrets are encrypted by the app (AES-256-GCM, like crm_agency_voice) and never sent to the browser.
-- Service role only, like the other crm_ tables.

create table if not exists public.crm_agency_calling (
  agency_id uuid primary key references public.crm_agencies (id) on delete cascade,
  account_sid text not null unique check (account_sid ~ '^AC[0-9a-f]{32}$'),
  auth_token_enc text not null,
  api_key_sid text not null check (api_key_sid ~ '^SK[0-9a-f]{32}$'),
  api_secret_enc text not null,
  twiml_app_sid text not null check (twiml_app_sid ~ '^AP[0-9a-f]{32}$'),
  phone_number_sid text not null check (phone_number_sid ~ '^PN[0-9a-f]{32}$'),
  caller_id text not null check (caller_id ~ '^\+1[2-9][0-9]{9}$'),
  trial boolean not null default false,       -- a Twilio trial account (can only call verified numbers)
  elevenlabs_key_enc text,                    -- transcripts; null = calls are recorded but not transcribed
  anthropic_key_enc text,                     -- summary and tasks from the transcript; null = transcript only
  voicemail_greeting text check (voicemail_greeting is null or length(voicemail_greeting) between 10 and 500),
  connected_by text,
  updated_at timestamptz not null default now()
);
alter table public.crm_agency_calling enable row level security;

-- Calls and voicemails are looked up by Twilio's call id; scope those updates to the agency too
create index if not exists crm_calls_agency_sid_idx on public.crm_calls (agency_id, call_sid);

notify pgrst, 'reload schema';
