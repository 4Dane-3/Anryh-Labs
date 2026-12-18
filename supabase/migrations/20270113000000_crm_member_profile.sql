-- CRM: each person's profile picture (stored in the public agent-media bucket under crm-members/<id>/),
-- and their own dashboard layout (which widgets, in which order).
alter table public.crm_members
  add column if not exists avatar_url text,
  add column if not exists dashboard jsonb;

notify pgrst, 'reload schema';
