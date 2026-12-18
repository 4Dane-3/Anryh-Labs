// Who can open which CRM tab and do which risky thing. Pure: the rules and the defaults.
//
// - The Uni-Dimensional Omni-Lord (ANRYH_OMNI_EMAILS) can do everything in every agency's CRM and sets
//   anyone's access, staff and owners included. No one can change theirs.
// - Owners can do everything by default; members everything but managing the team and agency settings.
//   A person's switches (crm_members.access) override their role's defaults, one by one.
// - Owners set their own members' access, unless the Omni-Lord took that right away (crm_members.can_set_access).
// - Staff (ANRYH_ADMIN_EMAILS) keep the admin area; in the CRM their access is their Anryh Labs row's, like anyone's.

export const OMNI_TITLE = "Uni-Dimensional Omni-Lord";

export const TABS = [
  { perm: "clients", href: "/crm/clients", label: "Clients" },
  { perm: "calendar", href: "/crm/calendar", label: "Calendar" },
  { perm: "content", href: "/crm/content", label: "Content" },
  { perm: "settings", href: "/crm/settings", label: "Settings" },
] as const;

export const ACTIONS = [
  { perm: "delete_clients", label: "Delete clients" },
  { perm: "import_export", label: "Import and export clients" },
  { perm: "calls", label: "Make calls" },
  { perm: "emails", label: "Send emails" },
  { perm: "manage", label: "Manage the team and agency settings" },
] as const;

export type Perm = (typeof TABS)[number]["perm"] | (typeof ACTIONS)[number]["perm"];
export const PERMS: Perm[] = [...TABS.map((t) => t.perm), ...ACTIONS.map((a) => a.perm)];
export type Access = Record<Perm, boolean>;
export type Role = "owner" | "member";

const ALL: Access = Object.fromEntries(PERMS.map((p) => [p, true])) as Access;

export function roleDefaults(role: Role): Access {
  return role === "owner" ? { ...ALL } : { ...ALL, manage: false };
}

/** The person's access: their role's defaults, with any switches set for them on top. */
export function resolveAccess(role: Role, overrides: unknown): Access {
  const out = roleDefaults(role);
  if (overrides && typeof overrides === "object") {
    for (const p of PERMS) {
      const v = (overrides as Record<string, unknown>)[p];
      if (typeof v === "boolean") out[p] = v;
    }
  }
  return out;
}

export const fullAccess = (): Access => ({ ...ALL });

/** Only the switches that differ from the role's defaults are stored, so a role change still means something. */
export function overridesFor(role: Role, access: Partial<Record<string, unknown>>): Partial<Access> | null {
  const base = roleDefaults(role);
  const out: Partial<Access> = {};
  for (const p of PERMS) {
    const v = access[p];
    if (typeof v === "boolean" && v !== base[p]) out[p] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** Where to land: the first tab they can open, or null when they can open none. */
export const firstTab = (a: Access) => TABS.find((t) => a[t.perm])?.href ?? null;

export const NO_ACCESS: Record<Perm, string> = {
  clients: "You don't have access to Clients.",
  calendar: "You don't have access to the Calendar.",
  content: "You don't have access to Content.",
  settings: "You don't have access to Settings.",
  delete_clients: "You don't have access to delete clients.",
  import_export: "You don't have access to import or export clients.",
  calls: "You don't have access to make calls.",
  emails: "You don't have access to send emails.",
  manage: "Only people who manage the team can do that.",
};

export type Actor = { omni: boolean; agencyId: string; memberId: string; role: Role | null; canSetAccess: boolean };
export type Target = { agencyId: string; id: string; role: Role; omni: boolean };

/**
 * May this person change that person's access? The Omni-Lord: anyone but an Omni-Lord. An owner with the
 * right: their own agency's members (not other owners, not themselves). No one else.
 */
export function maySetAccess(actor: Actor, target: Target): boolean {
  if (target.omni) return false;
  if (actor.omni) return true;
  if (actor.memberId === target.id) return false;
  return actor.role === "owner" && actor.canSetAccess && actor.agencyId === target.agencyId && target.role === "member";
}

/** Only the Omni-Lord gives or takes away an owner's right to set access. */
export const mayGrantAccessControl = (actor: Pick<Actor, "omni">, target: Target) => actor.omni && !target.omni && target.role === "owner";

/** The emails that are Omni-Lords (comma-separated env). */
export const omniEmails = (raw = process.env.ANRYH_OMNI_EMAILS) =>
  (raw ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
export const isOmniEmail = (email: string | null | undefined, raw?: string) => !!email && omniEmails(raw).includes(email.trim().toLowerCase());
