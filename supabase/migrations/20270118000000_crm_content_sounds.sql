-- CRM Content tab: an agency's own sound effects, each with a note saying when it should play.
-- Service role only, like the other crm_ tables. Files live in the "creatives" bucket under crm-content/<agency id>/sounds/.
create table if not exists public.crm_content_sounds (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  use_when text not null check (length(use_when) between 1 and 300), -- "When I make a mistake on the call"
  path text not null,
  seconds real not null,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists crm_content_sounds_agency on public.crm_content_sounds (agency_id, created_at);
alter table public.crm_content_sounds enable row level security;

-- The sounds picked for a video. Ones deleted since are skipped.
alter table public.crm_content_videos add column if not exists sound_ids uuid[] not null default '{}';

notify pgrst, 'reload schema';
