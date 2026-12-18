import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isAnryhAdmin, isOmniLord } from "@/lib/auth";
import { fullAccess, NO_ACCESS, resolveAccess, type Access, type Perm } from "@/lib/crm/access";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { createSupabaseServer } from "@/lib/supabase-server";

// Who is using the CRM, and for which agency. Every CRM read and write is scoped to ctx.agency.id.
// - Anryh Labs staff (ANRYH_ADMIN_EMAILS) belong to the home agency (Anryh Labs), and can open another
//   agency's CRM from /admin/agencies to help them (the crm_agency cookie).
// - Everyone else is a crm_members row: invited by email, linked to their login on first sign-in.

export type CrmAgency = {
  id: string;
  name: string;
  is_home: boolean;
  created_at: string;
  /** When its owner finished /crm/setup; null = still to do (undefined before migration 20270104000000) */
  setup_completed_at?: string | null;
  /** false while it has the placeholder name staff gave it */
  name_set?: boolean;
};
export type CrmMemberRole = "owner" | "member";
export type CrmMember = {
  id: string;
  agency_id: string;
  email: string;
  user_id: string | null;
  name: string | null;
  /** Where Migz DMs them in Slack (U…), once migration 20261227000000 has run */
  slack_user_id?: string | null;
  role: CrmMemberRole;
  invited_by: string | null;
  created_at: string;
  joined_at: string | null;
  /** Switches that differ from the role's defaults (lib/crm/access.ts), once migration 20270112000000 has run */
  access?: Partial<Access> | null;
  /** Owners: may set their members' access (the Omni-Lord can take it away). Default true. */
  can_set_access?: boolean;
  /** Their profile picture's public URL, once migration 20270113000000 has run */
  avatar_url?: string | null;
  /** Their dashboard layout (lib/crm/dashboard-core.ts) */
  dashboard?: unknown;
};
export type CrmContext = {
  agency: CrmAgency;
  /** The person signed in. For staff helping another agency, this is their own (home agency) member row. */
  member: CrmMember;
  staff: boolean;
  /** Staff looking at an agency that isn't theirs */
  visiting: boolean;
  /** Can manage the team and the agency's settings (access.manage) */
  canManage: boolean;
  /** The Uni-Dimensional Omni-Lord: everything, everywhere */
  omni: boolean;
  /** Which tabs they open and which risky things they do */
  access: Access;
  /** May set access in this agency: the Omni-Lord, or an owner who has the right (for their members) */
  canSetAccess: boolean;
  /** Staff seeing the CRM as the agency's team does (the "View as agency" switch). Never set for anyone else. */
  agencyView: boolean;
};

/** Staff-only: the agency staff opened from /admin/agencies. */
export const CRM_AGENCY_COOKIE = "crm_agency";
/** Staff switched to seeing the CRM as the agency's own team does: its top bar, no staff-only parts */
export const CRM_AGENCY_VIEW_COOKIE = "crm_agency_view";

/** The CRM migration with agencies (20261226000000) hasn't run yet. */
export class CrmNotReady extends Error {}

const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703" || e.code === "PGRST204");

export async function getHomeAgency(): Promise<CrmAgency> {
  const { data, error } = await supabaseAdmin.from("crm_agencies").select("*").eq("is_home", true).maybeSingle();
  if (missing(error) || (!error && !data)) throw new CrmNotReady("Run migration 20261226000000_crm_agencies.sql");
  if (error) throw new Error(error.message);
  return data as CrmAgency;
}

/** Local development with DEV_ADMIN=1 has no login: act as this email. */
const devEmail = () => (process.env.NODE_ENV === "development" && process.env.DEV_ADMIN === "1" ? (process.env.DEV_CRM_EMAIL || "dev@localhost").toLowerCase() : null);

/** Finds or adds a staff member's row in the home agency (staff are owners there). */
async function staffMember(home: CrmAgency, email: string, userId: string | null): Promise<CrmMember> {
  const { data: found } = await supabaseAdmin.from("crm_members").select("*").eq("agency_id", home.id).ilike("email", escapeLike(email)).maybeSingle();
  if (found) {
    if (userId && found.user_id !== userId) await supabaseAdmin.from("crm_members").update({ user_id: userId, joined_at: found.joined_at ?? new Date().toISOString() }).eq("id", found.id);
    return { ...(found as CrmMember), user_id: userId ?? found.user_id };
  }
  const { data, error } = await supabaseAdmin
    .from("crm_members")
    .insert({ agency_id: home.id, email, user_id: userId, role: "owner", joined_at: new Date().toISOString() })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as CrmMember;
}

/** "_" and "%" are wildcards in ilike, so jane_doe@ must not match jane.doe@ */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const getCrm = cache(async (): Promise<CrmContext | null> => {
  const staff = await isAnryhAdmin();
  const supabase = await createSupabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const email = user?.email?.toLowerCase() ?? (staff ? devEmail() : null);

  if (staff) {
    if (!email) return null;
    const home = await getHomeAgency();
    const member = await staffMember(home, email, user?.id ?? null);
    const omni = await isOmniLord();
    const access = omni ? fullAccess() : resolveAccess(member.role, member.access);
    const ownerRight = member.role === "owner" && member.can_set_access !== false;
    const jar = await cookies();
    const agencyView = jar.get(CRM_AGENCY_VIEW_COOKIE)?.value === "1";
    // Helping another agency?
    const visitId = jar.get(CRM_AGENCY_COOKIE)?.value;
    if (visitId && visitId !== home.id && /^[0-9a-f-]{36}$/i.test(visitId)) {
      const { data: other } = await supabaseAdmin.from("crm_agencies").select("*").eq("id", visitId).maybeSingle();
      if (other) return { agency: other as CrmAgency, member, staff, visiting: true, canManage: access.manage, agencyView, omni, access, canSetAccess: omni };
    }
    return { agency: home, member, staff, visiting: false, canManage: access.manage, agencyView, omni, access, canSetAccess: omni || ownerRight };
  }

  if (!user || !user.email || !user.email_confirmed_at) return null;
  // Linked already, else claim an invite to this email (first sign-in)
  let { data: member } = await supabaseAdmin.from("crm_members").select("*").eq("user_id", user.id).order("created_at").limit(1).maybeSingle();
  if (!member) {
    const { data: claimed, error } = await supabaseAdmin
      .from("crm_members")
      .update({ user_id: user.id, joined_at: new Date().toISOString() })
      .ilike("email", escapeLike(user.email))
      .is("user_id", null)
      .select("*")
      .order("created_at")
      .limit(1)
      .maybeSingle();
    if (missing(error)) return null;
    member = claimed;
  }
  if (!member) return null;
  const { data: agency } = await supabaseAdmin.from("crm_agencies").select("*").eq("id", member.agency_id).maybeSingle();
  if (!agency) return null;
  const m = member as CrmMember;
  const access = resolveAccess(m.role, m.access);
  return { agency: agency as CrmAgency, member: m, staff: false, visiting: false, canManage: access.manage, agencyView: false, omni: false, access, canSetAccess: m.role === "owner" && m.can_set_access !== false };
});

/** Why they can't do this (to show them), or null when they can. Any one of the perms is enough. */
export function need(ctx: Pick<CrmContext, "access">, ...perms: Perm[]): string | null {
  return perms.some((p) => ctx.access[p]) ? null : NO_ACCESS[perms[0]];
}

/** For a CRM page: on to the first tab they can open when they can't open this one. */
export async function requireTab(perm: Perm): Promise<CrmContext> {
  const ctx = await requireCrm();
  if (!ctx.access[perm]) redirect("/crm");
  return ctx;
}

/** The agency's owner hasn't finished /crm/setup yet (staff aren't held up by it). */
export const agencySetupPending = (agency: CrmAgency) => !agency.is_home && agency.setup_completed_at === null;

/** This person still has setup to do: the agency's (owners and members wait for it) or their own name. */
export const needsSetup = (ctx: CrmContext) => !ctx.staff && (agencySetupPending(ctx.agency) || !ctx.member.name?.trim());

/** For CRM pages: the context, or off to sign in, or to /crm/setup until it's done. */
export async function requireCrm(opts: { setup?: boolean } = {}): Promise<CrmContext> {
  const ctx = await getCrm();
  if (!ctx) redirect("/login?next=/crm");
  if (!opts.setup && needsSetup(ctx)) redirect("/crm/setup");
  return ctx;
}

/** What signs a person's emails: their name, else the agency's sending name. */
/** The first name people sign emails with: "Dane Smith" → "Dane". Null when there's no name. */
export const firstNameOf = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

/** Who signs an email ("Best, Dane") and names it ("Dane at Anryh Labs"): the member's first name, else the agency. */
export const senderName = (member: Pick<CrmMember, "name"> | null | undefined, fallback: string) => firstNameOf(member?.name) || fallback;

/** A member's first name by email within an agency (who started a follow-up), to sign automated sends. */
export async function memberNameByEmail(agencyId: string, email: string | null | undefined) {
  if (!email) return null;
  const { data } = await supabaseAdmin.from("crm_members").select("name").eq("agency_id", agencyId).ilike("email", escapeLike(email)).maybeSingle();
  return firstNameOf(data?.name as string | null | undefined);
}
