import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { CrmContext, CrmMember } from "@/lib/crm/agency";
import { fullAccess, isOmniEmail, mayGrantAccessControl, maySetAccess, resolveAccess, type Access, type Actor, type Target } from "@/lib/crm/access";

// What the Team list and the Omni-Lord's Access page show for each person: their access, and what the
// person looking may change about it.

export type MemberAccessView = {
  id: string;
  email: string;
  name: string | null;
  role: "owner" | "member";
  joined: boolean;
  /** Their profile picture, if they added one */
  avatar: string | null;
  omni: boolean;
  access: Access;
  /** Owners: may set their members' access */
  setsAccess: boolean;
  /** The viewer may change this person's switches */
  canEdit: boolean;
  /** The viewer (the Omni-Lord) may give or take this owner's right to set access */
  canGrant: boolean;
};

export const actorOf = (ctx: CrmContext): Actor => ({ omni: ctx.omni, agencyId: ctx.agency.id, memberId: ctx.member.id, role: ctx.visiting ? null : ctx.member.role, canSetAccess: ctx.canSetAccess });
export const targetOf = (m: Pick<CrmMember, "id" | "agency_id" | "role" | "email">): Target => ({ id: m.id, agencyId: m.agency_id, role: m.role, omni: isOmniEmail(m.email) });

export function memberViews(actor: Actor, members: CrmMember[]): MemberAccessView[] {
  return members.map((m) => {
    const t = targetOf(m);
    return {
      id: m.id,
      email: m.email,
      name: m.name,
      role: m.role,
      joined: !!m.joined_at || !!m.user_id,
      avatar: m.avatar_url ?? null,
      omni: t.omni,
      access: t.omni ? fullAccess() : resolveAccess(m.role, m.access),
      setsAccess: m.role === "owner" && m.can_set_access !== false,
      canEdit: maySetAccess(actor, t),
      canGrant: mayGrantAccessControl(actor, t),
    };
  });
}

/** Every agency and its people, for the Omni-Lord's Access page. */
export async function everyoneByAgency(actor: Actor) {
  const [{ data: agencies }, { data: members }] = await Promise.all([
    supabaseAdmin.from("crm_agencies").select("id, name, is_home").order("is_home", { ascending: false }).order("name"),
    supabaseAdmin.from("crm_members").select("*").order("created_at"),
  ]);
  const all = (members ?? []) as CrmMember[];
  return (agencies ?? []).map((a) => ({ id: a.id as string, name: a.name as string, home: !!a.is_home, members: memberViews(actor, all.filter((m) => m.agency_id === a.id)) }));
}
