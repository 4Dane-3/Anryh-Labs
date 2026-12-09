-- The founder footage studio: a clinic's shot list (what to film: the look, framing, vibe, setting, the line to
-- say, tips) and the clips they upload for each shot, which staff mark usable or ask to retake.
-- Made once per client (6 to 8 shots). The clip files live in the private "creatives" bucket under <agent_id>/.
-- Service role only, like the other tables: the app reads and writes through supabaseAdmin.

create table if not exists public.founder_shots (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete cascade,
  position int not null,                     -- order in the list, from 1
  title text not null,                       -- "The welcome", "Why I do this"
  look text not null,                        -- what to wear
  framing text not null,                     -- seated at desk, standing in consult room, walking hallway, close-up…
  vibe text not null,                        -- warm and reassuring, confident, candid…
  setting text not null,                     -- where to film it
  line text not null,                        -- what to say on camera
  tips text[] not null default '{}',         -- practical tips (vertical 9:16, light facing a window…)
  status text not null default 'todo',       -- todo, received (a clip is in), approved (a usable clip), retake
  staff_note text,                           -- staff's note on the shot, shown to the client
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint founder_shots_status_check check (status in ('todo', 'received', 'approved', 'retake'))
);
create unique index if not exists founder_shots_agent_position_idx on public.founder_shots (agent_id, position);
alter table public.founder_shots enable row level security;

create table if not exists public.founder_clips (
  id uuid primary key default gen_random_uuid(),
  shot_id uuid not null references public.founder_shots (id) on delete cascade,
  agent_id uuid not null references public.agents (id) on delete cascade,
  storage_path text not null,                -- in the "creatives" bucket, <agent_id>/…
  mime text not null,
  size bigint not null default 0,
  status text not null default 'received',   -- received, usable, retake
  staff_note text,                           -- why it needs a retake, or a note on it
  created_at timestamptz not null default now(),
  constraint founder_clips_status_check check (status in ('received', 'usable', 'retake'))
);
create index if not exists founder_clips_shot_idx on public.founder_clips (shot_id, created_at desc);
create index if not exists founder_clips_agent_idx on public.founder_clips (agent_id, created_at desc);
alter table public.founder_clips enable row level security;

notify pgrst, 'reload schema';
