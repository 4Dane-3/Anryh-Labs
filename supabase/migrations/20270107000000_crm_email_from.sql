-- Which address each kind of CRM email comes from. An agency has a professional address (crm_agency_email.from_email,
-- or Anryh Labs' dane@anryhlabs.com), where replies come back, and can add a no-reply address on the same domain.
-- email_from_modes: { "info" | "followups" | "meetings": "professional" | "noreply" }. Missing keys = professional.
alter table public.crm_agencies add column if not exists email_noreply text
  check (email_noreply is null or email_noreply ~* '^[^@\s<>"]+@[a-z0-9.-]+\.[a-z]{2,}$');
alter table public.crm_agencies add column if not exists email_from_modes jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
