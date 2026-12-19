-- CRM Content tab: several clips per video, played in order, and the built-in editing styles.

-- The clips in the order they play. Empty = a one-clip video, which is just source_path (also always the first clip).
alter table public.crm_content_videos add column if not exists source_paths text[] not null default '{}';

-- Which built-in style, when style_id is null. Null = Natural.
alter table public.crm_content_videos add column if not exists built_in text;
alter table public.crm_content_videos drop constraint if exists crm_content_videos_built_in_check;
alter table public.crm_content_videos add constraint crm_content_videos_built_in_check check (built_in in ('quick', 'trim'));

notify pgrst, 'reload schema';
