-- Couple wraps: the $2 pages people build at /couple-wraps and send as a private link (/w/<id>).
-- Service role only: the site reads and writes through /api/couple-wraps, and nothing public can touch the rows.

create table if not exists public.couple_wraps (
  id text primary key check (id ~ '^[a-z0-9]{20}$'), -- the private link's ending
  edit_hash text not null, -- sha256 of the key kept in the buyer's browser, which lets them change the page later
  page jsonb, -- the page, cleaned by the server; null until the first save
  paid_at timestamptz, -- the page opens for others only once this is set
  stripe_session_id text unique,
  email text, -- from Stripe, to send them their link
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists couple_wraps_unpaid on public.couple_wraps (updated_at) where paid_at is null;

alter table public.couple_wraps enable row level security;

-- Their photos, songs and short videos, in a folder per page. Private: pages get links that expire.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('couple-wraps', 'couple-wraps', false, 26214400,
  array['image/jpeg','image/png','image/gif','image/webp','audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/aac','audio/wav','audio/x-wav','video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
