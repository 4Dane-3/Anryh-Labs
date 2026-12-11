-- Each agency's own follow-up emails: a list of { subject, heading, opening, process } that replaces the
-- built-in openers. Empty or null = the built-in ones. The last "keep in touch?" note stays built in.
alter table crm_settings add column if not exists followup_emails jsonb;

notify pgrst, 'reload schema';
