-- The CRM's own video room: who asked to join a meeting's call (and what they agreed to), and the documents
-- shown in it. The room itself lives in LiveKit; a meeting uses it when its meeting_url is /meet/<token>/room.
-- Service role only, like the other crm_ tables: server code checks the CRM member or the guest's link.

-- A guest waits here until someone on our side lets them in. The id is the guest's key, so it's only told to them.
create table if not exists public.crm_room_guests (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  client_id uuid not null references public.crm_clients (id) on delete cascade,
  meeting_id uuid not null references public.crm_meetings (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  status text not null default 'waiting' check (status in ('waiting', 'admitted', 'denied', 'removed', 'left')),
  consent_text text not null, -- the exact notice they agreed to when they pressed Join
  consented_at timestamptz not null default now(),
  seen_at timestamptz not null default now(), -- last time their browser checked in while waiting
  admitted_at timestamptz,
  admitted_by text
);
create index if not exists crm_room_guests_meeting on public.crm_room_guests (meeting_id, status, seen_at desc);
create index if not exists crm_room_guests_client on public.crm_room_guests (client_id);

-- Documents belong to the client, so one uploaded for a call can be shown again on the next
create table if not exists public.crm_room_files (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  client_id uuid not null references public.crm_clients (id) on delete cascade,
  name text not null check (length(name) between 1 and 160),
  path text not null unique, -- in the private "room-files" bucket, under <agency id>/<client id>/
  mime text not null,
  size_bytes bigint not null default 0,
  shown_at timestamptz, -- guests can only open a document once it has been shown to them
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists crm_room_files_client on public.crm_room_files (client_id, created_at desc);

alter table public.crm_room_guests enable row level security;
alter table public.crm_room_files enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('room-files', 'room-files', false, 41943040, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
