-- A new agency's first stop is /crm/setup: its owner names the agency (when staff left the name blank), adds
-- their own name, connects Twilio and adds the transcription keys before the rest of the CRM opens.
-- setup_completed_at: when the owner finished it (null = setup still to do). Agencies that already exist,
-- Anryh Labs included, count as set up.
-- name_set: false while the agency still has the placeholder name staff gave it.
-- crm_agency_email (below): the agency's own Resend account for its CRM emails.

alter table public.crm_agencies add column if not exists setup_completed_at timestamptz;
alter table public.crm_agencies add column if not exists name_set boolean not null default true;

update public.crm_agencies set setup_completed_at = coalesce(created_at, now()) where setup_completed_at is null;

-- Each agency sends its CRM emails (info email, follow-ups, meeting invites) from its own Resend account and
-- verified domain. Anryh Labs keeps RESEND_API_KEY / BOOKING_EMAIL_FROM. The key is encrypted by the app.
create table if not exists public.crm_agency_email (
  agency_id uuid primary key references public.crm_agencies (id) on delete cascade,
  api_key_enc text not null,
  from_email text not null check (from_email ~* '^[^@\s<>"]+@[a-z0-9.-]+\.[a-z]{2,}$'),
  reply_to text check (reply_to is null or reply_to ~* '^[^@\s<>"]+@[a-z0-9.-]+\.[a-z]{2,}$'),
  verified_at timestamptz,   -- a test email went out through it
  connected_by text,
  updated_at timestamptz not null default now()
);
alter table public.crm_agency_email enable row level security;

notify pgrst, 'reload schema';
