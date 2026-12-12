-- Which days a CRM client can be cold called: any day, weekdays only, weekends, or just Saturday or Sunday.
-- Null means nobody has set it yet.
alter table public.crm_clients
  add column if not exists availability text;

alter table public.crm_clients drop constraint if exists crm_clients_availability_check;
alter table public.crm_clients
  add constraint crm_clients_availability_check
  check (availability is null or availability in ('any', 'weekdays', 'weekends', 'saturday', 'sunday'));

notify pgrst, 'reload schema';
