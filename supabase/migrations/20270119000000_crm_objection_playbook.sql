-- How the agency answers objections on cold calls, for the live coach on CRM calls. Empty = the built-in answers.
alter table public.crm_settings add column if not exists objection_playbook text;

notify pgrst, 'reload schema';
