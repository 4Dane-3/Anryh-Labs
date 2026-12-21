-- After a recorded CRM call: the coach's review of how it went and what could have been done, shown on the call.
alter table public.crm_calls add column if not exists coaching jsonb;

notify pgrst, 'reload schema';
