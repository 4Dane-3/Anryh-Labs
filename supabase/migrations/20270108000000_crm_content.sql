-- CRM Content tab: drop in a raw video, pick a style (learned from a link or an uploaded example), say how it
-- should be edited and how it should turn out, and get the finished vertical video back.
-- Everything belongs to one agency. Service role only, like the other crm_ tables: server code checks membership.
-- Files live in the private "creatives" bucket under crm-content/<agency id>/.

-- A style Claude learned: captions, title, cuts, zooms, look, cut-aways and sound, as settings the editor can follow
create table if not exists public.crm_content_styles (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  name text not null default 'New style' check (length(name) between 1 and 80),
  source_url text,
  source_path text, -- an uploaded example, removed once the style is learned
  status text not null default 'learning' check (status in ('learning', 'ready', 'failed')),
  recipe jsonb,
  summary text,
  not_copied text[] not null default '{}', -- what the example does that our editor can't
  thumb_path text,
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists crm_content_styles_agency on public.crm_content_styles (agency_id, created_at desc);

create table if not exists public.crm_content_videos (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  style_id uuid references public.crm_content_styles (id) on delete set null, -- null = the built-in clean style
  parent_id uuid references public.crm_content_videos (id) on delete set null, -- the version this one changes
  title text not null default 'Untitled video' check (length(title) between 1 and 120),
  source_path text not null,
  clip_paths text[] not null default '{}', -- extra clips to cut to
  how text,     -- how to edit it
  outcome text, -- how it should turn out
  change text,  -- what to change from the parent version
  status text not null default 'planning' check (status in ('planning', 'rendering', 'done', 'failed')),
  words jsonb,     -- the transcript with word times, reused by later versions
  direction jsonb, -- every edit decision Claude made
  summary text,
  couldnt text[] not null default '{}', -- what was asked for that the editor can't do
  output_path text,
  error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists crm_content_videos_agency on public.crm_content_videos (agency_id, created_at desc);

-- Notes that became rules: only ever added when a person presses "Always do this"
create table if not exists public.crm_content_rules (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  rule text not null check (length(rule) between 1 and 500),
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists crm_content_rules_agency on public.crm_content_rules (agency_id, created_at);

-- Another agency's own keys for this tab, encrypted (Anryh Labs uses ours). Keys saved under Calling are used first.
create table if not exists public.crm_agency_content (
  agency_id uuid primary key references public.crm_agencies (id) on delete cascade,
  elevenlabs_key_enc text,
  anthropic_key_enc text,
  updated_at timestamptz not null default now()
);

alter table public.crm_content_styles enable row level security;
alter table public.crm_content_videos enable row level security;
alter table public.crm_content_rules enable row level security;
alter table public.crm_agency_content enable row level security;

notify pgrst, 'reload schema';
