-- CRM: a "Called" status, set by itself after a call from the CRM, and the one-clinic-per-city line in the info email.

alter table public.crm_clients drop constraint if exists crm_clients_status_check;
alter table public.crm_clients
  add constraint crm_clients_status_check check (status in ('lead', 'called', 'contacted', 'callback', 'meeting', 'client', 'lost'));

-- Leads already called from the CRM
update public.crm_clients c
set status = 'called'
where c.status = 'lead'
  and exists (select 1 from public.crm_calls k where k.client_id = c.id and k.status in ('completed', 'no-answer', 'busy'));

-- Anryh Labs' saved info email (both versions) gets the line before "Pick a time". A version that was never
-- changed isn't saved here and uses the built-in text, which has the line already. Safe to run twice.
do $$
declare
  line constant text := E'We only partner with one hair transplant clinic per city. If we work together, we won''t take on another clinic in {city}, so you''ll never compete with another client of ours.\n\n';
  col text;
  mark text;
begin
  foreach col in array array['info_body', 'info_ref_body'] loop
    -- The first place that fits: the "Pick a time" line, else the booking button, else the end
    foreach mark in array array['Pick a time that works for you:', '{booking_button}'] loop
      execute format(
        'update public.crm_settings s set %1$I = overlay(%1$I placing $1 || $2 from position($2 in %1$I) for length($2))
         from public.crm_agencies a
         where a.id = s.agency_id and a.is_home and %1$I <> '''' and position($2 in %1$I) > 0 and %1$I !~* ''(one|1) [a-z ]*clinic per city''',
        col) using line, mark;
    end loop;
    execute format(
      'update public.crm_settings s set %1$I = rtrim(%1$I) || E''\n\n'' || rtrim($1, E''\n'')
       from public.crm_agencies a
       where a.id = s.agency_id and a.is_home and btrim(%1$I) <> '''' and %1$I !~* ''(one|1) [a-z ]*clinic per city''',
      col) using line;
  end loop;
end $$;

notify pgrst, 'reload schema';
