import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { appUrl } from "@/lib/crm/email";
import { senderFor } from "@/lib/crm/email-sending";
import { joinUrl, teamInviteEmail, type JoinType } from "@/lib/crm/team-invite-email";
import { escapeLike, type CrmMember, type CrmMemberRole } from "@/lib/crm/agency";

// Adding people to an agency's CRM. A member row is the access; the login is a Supabase Auth user with the
// same email, which links to the row on their first sign-in (getCrm). Inviting creates that login and
// emails them a sign-in link (team-invite-email.ts), through the agency's own email, or ours until it has one.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function listMembers(agencyId: string): Promise<CrmMember[]> {
  const { data } = await supabaseAdmin.from("crm_members").select("*").eq("agency_id", agencyId).order("created_at");
  return (data ?? []) as CrmMember[];
}

/** A one-time sign-in link: an invite (which makes their login), or a sign-in link when they have one already. */
async function joinLink(email: string): Promise<{ url: string } | { error: string }> {
  let type: JoinType = "invite";
  let { data, error } = await supabaseAdmin.auth.admin.generateLink({ type: "invite", email });
  if (error && /already|registered|exists/i.test(error.message)) {
    type = "magiclink";
    ({ data, error } = await supabaseAdmin.auth.admin.generateLink({ type: "magiclink", email }));
  }
  const hash = data?.properties?.hashed_token;
  if (error || !hash) return { error: error?.message ?? "no link came back" };
  return { url: joinUrl(appUrl(), hash, type) };
}

type InviteFor = { email: string; name?: string | null; agencyId: string; agency?: string | null; inviter?: string | null };

/**
 * Emails the invite (live in production, or with CRM_EMAIL_LIVE=1; CRM_EMAIL_TEST_TO sends it to you instead).
 * Otherwise just says how they'd get in, and makes no login.
 */
async function sendInvite(input: InviteFor): Promise<string> {
  const signIn = `${appUrl()}/login?next=/crm`;
  const live = process.env.NODE_ENV === "production" || process.env.CRM_EMAIL_LIVE === "1";
  const testTo = process.env.CRM_EMAIL_TEST_TO?.trim();
  if (!live && !testTo) {
    console.info(`[crm invite: not emailed in dev] ${input.email} → ${signIn}`);
    return `Added. Dev: no invite email went out; they'd sign in at ${signIn}.`;
  }
  const fallback = `They can sign in at ${signIn} with this email.`;
  // The agency's own email, else ours (a new agency has none connected yet)
  const own = await senderFor(input.agencyId);
  const via = own.ok ? own : await senderFor(null);
  if (!via.ok) return `Added, but no invite email went out (${via.reason}) ${fallback}`;
  const link = await joinLink(input.email);
  if ("error" in link) {
    console.error("crm invite link failed", input.email, link.error);
    return `Added, but the invite email didn't send (${link.error}). ${fallback}`;
  }
  const email = teamInviteEmail({ name: input.name, inviter: input.inviter, agency: input.agency, joinUrl: link.url, loginUrl: signIn });
  const fromName = own.ok ? input.agency || "Your CRM" : "Anryh Labs";
  const to = live ? input.email : testTo!;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${via.sender.apiKey}` },
      body: JSON.stringify({
        from: `${fromName.replace(/[<>"]/g, "")} <${via.sender.from}>`,
        to: [to],
        ...(via.sender.replyTo ? { reply_to: via.sender.replyTo } : {}),
        subject: live ? email.subject : `[test → ${input.email}] ${email.subject}`,
        html: email.html,
        text: email.text,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  } catch (e) {
    console.error("crm invite email failed", input.email, e);
    return `Added, but the invite email didn't send. ${fallback}`;
  }
  return live ? `Invite emailed to ${input.email}.` : `Added. Dev: the invite went to ${testTo}.`;
}

export async function addMember(input: {
  agencyId: string;
  email: string;
  name?: string | null;
  role: CrmMemberRole;
  invitedBy: string;
  /** For the invite email: who added them and the agency's name (none while it's unnamed) */
  inviterName?: string | null;
  agencyName?: string | null;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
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
  return { ok: true, message: await sendInvite({ email, name: input.name, agencyId: input.agencyId, agency: input.agencyName, inviter: input.inviterName }) };
}
