import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { appUrl } from "@/lib/crm/email";
import { escapeLike, type CrmMember, type CrmMemberRole } from "@/lib/crm/agency";

// Adding people to an agency's CRM. A member row is the access; the login is a Supabase Auth user with the
// same email, which links to the row on their first sign-in (getCrm). Inviting creates that login and
// emails them a sign-in link (Supabase's invite email), unless they already have one.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function listMembers(agencyId: string): Promise<CrmMember[]> {
  const { data } = await supabaseAdmin.from("crm_members").select("*").eq("agency_id", agencyId).order("created_at");
  return (data ?? []) as CrmMember[];
}

/** Emails the invite (live in production, or with CRM_EMAIL_LIVE=1); otherwise just says how they'd get in. */
async function sendInvite(email: string): Promise<string> {
  const signIn = `${appUrl()}/login?next=/crm`;
  const live = process.env.NODE_ENV === "production" || process.env.CRM_EMAIL_LIVE === "1";
  if (!live) {
    console.info(`[crm invite: not emailed in dev] ${email} → ${signIn}`);
    return `Added. Dev: no invite email went out; they'd sign in at ${signIn}.`;
  }
  const { error } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, { redirectTo: `${appUrl()}/auth/callback?next=/crm` });
  if (!error) return `Invite emailed to ${email}.`;
  // They have a login already (an agent, say): the member row is enough, they sign in as usual
  if (/already|registered|exists/i.test(error.message)) return `Added. ${email} already has a login, so they can sign in at ${signIn}.`;
  console.error("crm invite failed", email, error);
  return `Added, but the invite email didn't send (${error.message}). They can sign in at ${signIn}.`;
}

export async function addMember(input: { agencyId: string; email: string; name?: string | null; role: CrmMemberRole; invitedBy: string }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) return { ok: false, error: "That email doesn't look right." };
  const { data: existing } = await supabaseAdmin.from("crm_members").select("id").eq("agency_id", input.agencyId).ilike("email", escapeLike(email)).maybeSingle();
  if (existing) return { ok: false, error: "They're already on the team." };
  const { error } = await supabaseAdmin.from("crm_members").insert({
    agency_id: input.agencyId,
    email,
    name: input.name?.trim().slice(0, 120) || null,
    role: input.role,
    invited_by: input.invitedBy,
  });
  if (error) return { ok: false, error: error.code === "23505" ? "They're already on the team." : "Couldn't add them." };
  return { ok: true, message: await sendInvite(email) };
}
