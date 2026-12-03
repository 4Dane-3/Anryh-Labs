-- Who referred us to a client ("Sarah at the front desk"), and a second version of the info email for
-- when we're writing to someone we haven't spoken to: it opens with "{reference} suggested I reach out".
-- Staff set the reference on the client's page and pick the version when they send the info email.
alter table public.crm_clients
  add column if not exists reference text;

alter table public.crm_settings
  add column if not exists info_ref_subject text,
  add column if not exists info_ref_body text;

notify pgrst, 'reload schema';
