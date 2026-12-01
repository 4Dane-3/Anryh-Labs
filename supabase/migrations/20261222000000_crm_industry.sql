-- Which industry an admin CRM client is in (Roofing, Hair transplant clinic, Insurance…), set by hand or from a CSV.
alter table public.crm_clients
  add column if not exists industry text;

alter table public.crm_clients drop constraint if exists crm_clients_industry_check;
alter table public.crm_clients
  add constraint crm_clients_industry_check check (industry is null or length(industry) between 1 and 60);

create index if not exists crm_clients_industry_idx on public.crm_clients (industry);

notify pgrst, 'reload schema';
