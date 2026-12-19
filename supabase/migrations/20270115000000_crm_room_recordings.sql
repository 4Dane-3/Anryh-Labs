-- Recordings of calls in the CRM's video room, and whether each guest said their call may be shared.
-- Our browser records the call and uploads it when the call ends. Service role only, like the other crm_ tables.

-- Off unless they ticked the box themselves when joining
alter table public.crm_room_guests add column if not exists share_ok boolean not null default false;

create table if not exists public.crm_room_recordings (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  client_id uuid not null references public.crm_clients (id) on delete cascade,
  meeting_id uuid not null references public.crm_meetings (id) on delete cascade,
  status text not null default 'recording' check (status in ('recording', 'ready')),
  path text unique, -- in the private "room-recordings" bucket, under <agency id>/<client id>/; null once ready = kept on the computer that recorded it
  mime text,
  size_bytes bigint not null default 0,
  seconds integer not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists crm_room_recordings_agency on public.crm_room_recordings (agency_id, created_at desc);
create index if not exists crm_room_recordings_client on public.crm_room_recordings (client_id);
create index if not exists crm_room_recordings_meeting on public.crm_room_recordings (meeting_id);

alter table public.crm_room_recordings enable row level security;

-- No size limit of its own, so the project's limit applies (Supabase → Storage → Settings)
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('room-recordings', 'room-recordings', false, array['video/mp4', 'video/webm'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
