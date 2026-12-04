-- The CRM for more than one agency. Each agency has its own members (people who sign in), clients,
-- columns, meetings, tasks, follow-ups and settings. Everything that exists today becomes the
-- "Anryh Labs" agency (is_home), which Anryh Labs staff (ANRYH_ADMIN_EMAILS) always belong to.
-- A member's name signs the emails they send ({sender}).
-- Service role only, like the other crm_ tables: server code checks membership before every read/write.

create table if not exists public.crm_agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  is_home boolean not null default false, -- Anryh Labs: staff belong to it, and only it gets Slack alerts and Zoom
  created_at timestamptz not null default now()
);
create unique index if not exists crm_agencies_one_home on public.crm_agencies (is_home) where is_home;

create table if not exists public.crm_members (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.crm_agencies (id) on delete cascade,
  email text not null check (position('@' in email) > 1),
  user_id uuid references auth.users (id) on delete set null, -- linked on their first sign-in
  name text check (name is null or length(name) between 1 and 120), -- signs their emails
  role text not null default 'member' check (role in ('owner', 'member')),
  invited_by text,
  created_at timestamptz not null default now(),
  joined_at timestamptz
);
create unique index if not exists crm_members_agency_email on public.crm_members (agency_id, lower(email));
create index if not exists crm_members_user on public.crm_members (user_id);
create index if not exists crm_members_email on public.crm_members (lower(email));

-- Today's CRM becomes Anryh Labs
insert into public.crm_agencies (name, is_home)
select coalesce((select from_name from public.crm_settings limit 1), 'Anryh Labs'), true
where not exists (select 1 from public.crm_agencies where is_home);

-- Every CRM row belongs to an agency
alter table public.crm_clients add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;
alter table public.crm_columns add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;
alter table public.crm_notes add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;
alter table public.crm_meetings add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;
alter table public.crm_tasks add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;
alter table public.crm_followups add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;
alter table public.crm_followup_emails add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;
alter table public.crm_settings add column if not exists agency_id uuid references public.crm_agencies (id) on delete cascade;

update public.crm_clients set agency_id = (select id from public.crm_agencies where is_home) where agency_id is null;
update public.crm_columns set agency_id = (select id from public.crm_agencies where is_home) where agency_id is null;
update public.crm_settings set agency_id = (select id from public.crm_agencies where is_home) where agency_id is null;
update public.crm_notes n set agency_id = c.agency_id from public.crm_clients c where n.client_id = c.id and n.agency_id is null;
update public.crm_meetings m set agency_id = c.agency_id from public.crm_clients c where m.client_id = c.id and m.agency_id is null;
update public.crm_tasks t set agency_id = c.agency_id from public.crm_clients c where t.client_id = c.id and t.agency_id is null;
update public.crm_followups f set agency_id = c.agency_id from public.crm_clients c where f.client_id = c.id and f.agency_id is null;
update public.crm_followup_emails e set agency_id = c.agency_id from public.crm_clients c where e.client_id = c.id and e.agency_id is null;

alter table public.crm_clients alter column agency_id set not null;
alter table public.crm_columns alter column agency_id set not null;
alter table public.crm_notes alter column agency_id set not null;
alter table public.crm_meetings alter column agency_id set not null;
alter table public.crm_tasks alter column agency_id set not null;
alter table public.crm_followups alter column agency_id set not null;
alter table public.crm_followup_emails alter column agency_id set not null;

-- A note, meeting, task or follow-up takes its client's agency, and can never point at another agency's client
create or replace function public.crm_fill_agency() returns trigger
language plpgsql as $$
declare
  client_agency uuid;
begin
  select agency_id into client_agency from public.crm_clients where id = new.client_id;
  if new.agency_id is null then
    new.agency_id := client_agency;
  elsif client_agency is distinct from new.agency_id then
    raise exception 'crm: that client belongs to another agency' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- A client, column or settings row written without an agency is Anryh Labs'. That's what the code live
-- before this release does, so it keeps working between running this migration and deploying.
create or replace function public.crm_default_home_agency() returns trigger
language plpgsql as $$
begin
  if new.agency_id is null then
    select id into new.agency_id from public.crm_agencies where is_home;
  end if;
  return new;
end;
$$;

drop trigger if exists crm_clients_home_agency on public.crm_clients;
create trigger crm_clients_home_agency before insert on public.crm_clients for each row execute function public.crm_default_home_agency();
drop trigger if exists crm_columns_home_agency on public.crm_columns;
create trigger crm_columns_home_agency before insert on public.crm_columns for each row execute function public.crm_default_home_agency();
drop trigger if exists crm_settings_home_agency on public.crm_settings;
create trigger crm_settings_home_agency before insert on public.crm_settings for each row execute function public.crm_default_home_agency();

drop trigger if exists crm_notes_agency on public.crm_notes;
create trigger crm_notes_agency before insert on public.crm_notes for each row execute function public.crm_fill_agency();
drop trigger if exists crm_meetings_agency on public.crm_meetings;
create trigger crm_meetings_agency before insert on public.crm_meetings for each row execute function public.crm_fill_agency();
drop trigger if exists crm_tasks_agency on public.crm_tasks;
create trigger crm_tasks_agency before insert on public.crm_tasks for each row execute function public.crm_fill_agency();
drop trigger if exists crm_followups_agency on public.crm_followups;
create trigger crm_followups_agency before insert on public.crm_followups for each row execute function public.crm_fill_agency();
drop trigger if exists crm_followup_emails_agency on public.crm_followup_emails;
create trigger crm_followup_emails_agency before insert on public.crm_followup_emails for each row execute function public.crm_fill_agency();

-- One client per email and per phone within an agency (two agencies can both have the same clinic)
drop index if exists public.crm_clients_email_key;
drop index if exists public.crm_clients_phone_key;
create unique index if not exists crm_clients_agency_email_key on public.crm_clients (agency_id, lower(email)) where email is not null;
create unique index if not exists crm_clients_agency_phone_key on public.crm_clients (agency_id, regexp_replace(phone, '\D', '', 'g')) where phone is not null;

create index if not exists crm_clients_agency_created on public.crm_clients (agency_id, created_at desc);
create index if not exists crm_columns_agency on public.crm_columns (agency_id, position);
create index if not exists crm_meetings_agency_starts on public.crm_meetings (agency_id, starts_at);
create index if not exists crm_tasks_agency_due on public.crm_tasks (agency_id, due_on) where done_at is null;

-- Settings: one row per agency instead of one row in all. The old boolean id stays (nullable) so the
-- code that's live while this runs still finds Anryh Labs' row.
alter table public.crm_settings drop constraint if exists crm_settings_pkey;
alter table public.crm_settings drop constraint if exists crm_settings_id_check;
alter table public.crm_settings alter column id drop default;
alter table public.crm_settings alter column id drop not null;
alter table public.crm_settings alter column agency_id set not null;
alter table public.crm_settings add primary key (agency_id);

alter table public.crm_agencies enable row level security;
alter table public.crm_members enable row level security;

notify pgrst, 'reload schema';
