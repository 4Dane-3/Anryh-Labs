-- The scripts the live coach feeds line by line: coach_script on video calls, call_script on phone calls from the CRM.
-- Each is {"name": the file's name, "text": what it says}. Empty = no script.
alter table public.crm_settings add column if not exists coach_script jsonb;
alter table public.crm_settings add column if not exists call_script jsonb;

notify pgrst, 'reload schema';
