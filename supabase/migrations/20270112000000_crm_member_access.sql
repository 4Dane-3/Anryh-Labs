-- CRM access control (lib/crm/access.ts): per person, which tabs they open and which risky things they do.
-- access: only the switches that differ from their role's defaults (null = the defaults).
-- can_set_access: an owner may set their members' access; the Uni-Dimensional Omni-Lord can take it away.
alter table public.crm_members
  add column if not exists access jsonb,
  add column if not exists can_set_access boolean not null default true;

notify pgrst, 'reload schema';
