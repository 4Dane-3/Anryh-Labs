-- The "for agencies" page: agency owners waiting for the community to open.
-- Service role only: the site writes through /api/waitlist, and nothing public can read or add rows.

create table if not exists public.agency_waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and length(email) between 3 and 254),
  name text not null check (length(name) between 1 and 100),
  agency text check (length(agency) <= 120),
  wants text check (length(wants) <= 500), -- what they'd like help with first
  created_at timestamptz not null default now()
);

alter table public.agency_waitlist enable row level security;

notify pgrst, 'reload schema';
