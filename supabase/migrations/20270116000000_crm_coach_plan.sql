-- How the agency wants its sales calls to go, for the live coach in the video room. Empty = the built-in plan.
alter table public.crm_settings add column if not exists coach_plan text;

notify pgrst, 'reload schema';
