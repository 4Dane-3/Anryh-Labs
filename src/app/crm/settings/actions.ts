"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getCrm, need, type CrmMemberRole } from "@/lib/crm/agency";
import { addMember } from "@/lib/crm/team";
import { isOmniEmail } from "@/lib/crm/access";
import { cleanSlackId, crmSlackReady, slackHello } from "@/lib/crm/slack";
import { connectAgencyVoice, disconnectAgencyVoice } from "@/lib/crm/voice";
import { checkCalling, connectTwilio, disconnectTwilio, lookupTwilio, saveCallNotesKeys, saveGreeting, type TwilioNumber } from "@/lib/crm/calling";
import { builtInPlaybook, MAX_PLAYBOOK, PLAYBOOK_MIGRATION } from "@/lib/crm/call-coach-core";
import { allowWithin } from "@/lib/rate-limit";
import { connectResend, disconnectResend, saveFromChoice } from "@/lib/crm/email-sending";

// CRM Settings: your own name (it signs the emails you send), and for owners, the agency's name and team.

type Result = { ok: true; message?: string } | { ok: false; error: string };
const SIGNED_OUT = "Sign in to the CRM again.";
const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

const refresh = () => {
  revalidatePath("/crm/settings");
  revalidatePath("/crm/clients");
};

export async function saveMyName(name: string): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "settings");
  if (denied) return { ok: false, error: denied };
  const clean = name?.trim().replace(/\s+/g, " ").slice(0, 120) || null;
  if (!clean) return { ok: false, error: "Add your name. It signs the emails you send." };
  const { error } = await supabaseAdmin.from("crm_members").update({ name: clean }).eq("id", ctx.member.id);
  if (error) return { ok: false, error: "Couldn't save your name." };
  refresh();
  return { ok: true, message: "Saved. Your emails are signed by " + clean + "." };
}

/** Where Migz DMs you in Slack about this CRM: callbacks, info emails, online bookings. Empty turns it off. */
export async function saveMySlack(raw: string): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "settings");
  if (denied) return { ok: false, error: denied };
  const id = raw?.trim() ? cleanSlackId(raw) : null;
  if (raw?.trim() && !id) return { ok: false, error: "That isn't a Slack member ID. It looks like U04ABCD1234." };
  const changed = id && id !== ctx.member.slack_user_id;
  const problem = changed ? await slackHello(id) : null;
  if (problem) return { ok: false, error: problem };
  const { error } = await supabaseAdmin.from("crm_members").update({ slack_user_id: id }).eq("id", ctx.member.id);
  if (error?.code === "42703" || error?.code === "PGRST204") return { ok: false, error: "Run migration 20261227000000_crm_agency_voice_slack.sql first." };
  if (error) return { ok: false, error: "Couldn't save your Slack ID." };
  refresh();
  if (!id) return { ok: true, message: "Slack pings are off for you." };
  if (!changed) return { ok: true, message: "Saved." };
  return { ok: true, message: crmSlackReady() ? "Saved. Migz just said hi in Slack, and will DM you about callbacks, info emails and bookings." : "Saved. Migz will DM you about callbacks, info emails and bookings." };
}

/** Renames the agency, and the name its emails and booking page go out under. */
export async function saveAgencyName(name: string): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can rename it." };
  const clean = name?.trim().replace(/\s+/g, " ").slice(0, 80);
  if (!clean) return { ok: false, error: "Name the agency." };
  const [a, s] = await Promise.all([
    supabaseAdmin.from("crm_agencies").update(ctx.agency.name_set === false ? { name: clean, name_set: true } : { name: clean }).eq("id", ctx.agency.id),
    supabaseAdmin.from("crm_settings").upsert({ agency_id: ctx.agency.id, from_name: clean, updated_at: new Date().toISOString() }),
  ]);
  if (a.error || s.error) return { ok: false, error: "Couldn't rename the agency." };
  refresh();
  return { ok: true, message: "Saved." };
}

const role = (r: unknown): CrmMemberRole => (r === "owner" ? "owner" : "member");

export async function inviteMember(input: { email: string; name?: string; role: string }): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can add people." };
  const r = await addMember({ agencyId: ctx.agency.id, email: input.email, name: input.name, role: role(input.role), invitedBy: ctx.member.email, inviterName: ctx.member.name, agencyName: ctx.agency.name });
  if (r.ok) refresh();
  return r;
}

/** The Omni-Lord's own row: no one demotes or removes it. */
async function isOmniMember(memberId: string) {
  const { data } = await supabaseAdmin.from("crm_members").select("email").eq("id", memberId).maybeSingle();
  return isOmniEmail(data?.email as string | undefined);
}

/** Owners can't remove or demote the last owner, so an agency always has someone who can manage it. */
async function ownersLeft(agencyId: string, without: string) {
  const { count } = await supabaseAdmin.from("crm_members").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).eq("role", "owner").neq("id", without);
  return count ?? 0;
}

export async function setMemberRole(memberId: string, next: string): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can change roles." };
  if (!isUuid(memberId)) return { ok: false, error: "That person is gone." };
  if (await isOmniMember(memberId)) return { ok: false, error: "No one can change the Uni-Dimensional Omni-Lord." };
  if (role(next) === "member" && (await ownersLeft(ctx.agency.id, memberId)) === 0) return { ok: false, error: "The agency needs at least one owner." };
  const { error } = await supabaseAdmin.from("crm_members").update({ role: role(next) }).eq("agency_id", ctx.agency.id).eq("id", memberId);
  if (error) return { ok: false, error: "Couldn't change that." };
  refresh();
  return { ok: true };
}

export async function removeMember(memberId: string): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can remove people." };
  if (!isUuid(memberId)) return { ok: false, error: "That person is gone." };
  if (memberId === ctx.member.id) return { ok: false, error: "You can't remove yourself." };
  const { data: m } = await supabaseAdmin.from("crm_members").select("role, email").eq("agency_id", ctx.agency.id).eq("id", memberId).maybeSingle();
  if (!m) return { ok: false, error: "That person is gone." };
  if (isOmniEmail(m.email as string)) return { ok: false, error: "No one can remove the Uni-Dimensional Omni-Lord." };
  if (m.role === "owner" && (await ownersLeft(ctx.agency.id, memberId)) === 0) return { ok: false, error: "The agency needs at least one owner." };
  const { error } = await supabaseAdmin.from("crm_members").delete().eq("agency_id", ctx.agency.id).eq("id", memberId);
  if (error) return { ok: false, error: "Couldn't remove them." };
  refresh();
  return { ok: true, message: "Removed. They can't open this CRM anymore." };
}

/** Connects the agency's own ElevenLabs agent and number for demo calls. Owners only; Anryh Labs uses Emma. */
export async function connectVoice(input: { apiKey: string; agentId: string; phoneNumberId: string }): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can connect ElevenLabs." };
  if (ctx.agency.is_home) return { ok: false, error: "Anryh Labs' demo calls use Emma, already set up: press Demo call in the sidebar." };
  const r = await connectAgencyVoice({ agencyId: ctx.agency.id, apiKey: input.apiKey ?? "", agentId: input.agentId ?? "", phoneNumberId: input.phoneNumberId ?? "", by: ctx.member.email });
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: `Connected${r.voice.agentName ? ` to ${r.voice.agentName}` : ""}. The Demo call button is on every client's page.` };
}

export async function disconnectVoice(): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can disconnect ElevenLabs." };
  if (!(await disconnectAgencyVoice(ctx.agency.id))) return { ok: false, error: "Couldn't disconnect." };
  refresh();
  return { ok: true, message: "Disconnected. Your API key was deleted." };
}

// ---------------------------------------------------------------- Calling (an agency's own Twilio account)

async function callingOwner(verb: string) {
  const ctx = await getCrm();
  if (!ctx) return { error: SIGNED_OUT } as const;
  if (!ctx.canManage) return { error: `Only the agency's owners can ${verb}.` } as const;
  if (ctx.agency.is_home) return { error: "Anryh Labs' calling is set up in Vercel (docs/crm-calling.md)." } as const;
  if (!(await allowWithin(`crm-calling:${ctx.member.id}`, 60, 20))) return { error: "Too many tries. Wait a minute." } as const;
  return { ctx } as const;
}

/** Step 1: checks the Account SID and Auth Token (read-only) and lists the account's numbers to pick from. */
export async function lookupCalling(input: { accountSid: string; authToken: string }): Promise<{ ok: true; trial: boolean; name: string; numbers: TwilioNumber[] } | { ok: false; error: string }> {
  const o = await callingOwner("connect Twilio");
  if ("error" in o) return { ok: false, error: o.error! };
  return lookupTwilio(input.accountSid ?? "", input.authToken ?? "");
}

/** Step 2: connects the account with the chosen number (creates the API key and calling app in their Twilio). */
export async function connectCalling(input: { accountSid: string; authToken: string; phoneSid: string }): Promise<Result> {
  const o = await callingOwner("connect Twilio");
  if ("error" in o) return { ok: false, error: o.error! };
  const r = await connectTwilio({ agencyId: o.ctx.agency.id, accountSid: input.accountSid ?? "", authToken: input.authToken ?? "", phoneSid: input.phoneSid ?? "", by: o.ctx.member.email });
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: "Connected. The Call button is on every client's page, and callbacks to your number go to voicemail." };
}

export async function disconnectCalling(): Promise<Result> {
  const o = await callingOwner("disconnect Twilio");
  if ("error" in o) return { ok: false, error: o.error! };
  if (!(await disconnectTwilio(o.ctx.agency.id))) return { ok: false, error: "Couldn't disconnect." };
  refresh();
  return { ok: true, message: "Disconnected. We removed the API key and calling app from your Twilio account and deleted your keys here. Past recordings stay in your Twilio account." };
}

/** Step 3: transcription keys ("" keeps a key, "-" removes it). */
export async function saveCallingKeys(input: { elevenlabs: string; anthropic: string; useVoiceKey?: boolean }): Promise<Result> {
  const o = await callingOwner("change the transcription keys");
  if ("error" in o) return { ok: false, error: o.error! };
  const r = await saveCallNotesKeys({ agencyId: o.ctx.agency.id, elevenlabs: input.elevenlabs ?? "", anthropic: input.anthropic ?? "", useVoiceKey: !!input.useVoiceKey });
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: "Saved. Calls from now on get transcribed." };
}

export async function saveCallingGreeting(text: string): Promise<Result> {
  const o = await callingOwner("change the voicemail greeting");
  if ("error" in o) return { ok: false, error: o.error! };
  const r = await saveGreeting(o.ctx.agency.id, text ?? "");
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: text?.trim() ? "Saved. Callers hear it from the next call." : "Back to the standard greeting." };
}

/** How the live coach answers objections on this agency's calls. Empty, or unchanged from ours, goes back to the built-in answers. */
export async function saveObjectionPlaybook(text: string): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can change how the coach answers objections." };
  const { agency } = ctx;
  const own = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (own.length > MAX_PLAYBOOK) return { ok: false, error: `That's too long for the coach to use during a call. Keep it under ${MAX_PLAYBOOK.toLocaleString("en-US")} characters.` };
  const { error } = await supabaseAdmin.from("crm_settings").upsert({ agency_id: agency.id, objection_playbook: own && own !== builtInPlaybook(agency.is_home) ? own : null, updated_at: new Date().toISOString() });
  if (error) {
    console.error("objection playbook didn't save", error);
    return { ok: false, error: /objection_playbook/.test(error.message) ? `Run migration ${PLAYBOOK_MIGRATION} first.` : "Couldn't save it. Try again." };
  }
  refresh();
  return { ok: true };
}

/** Checks the whole setup with Twilio (read-only). */
export async function testCalling(): Promise<{ ok: true; healthy: boolean; items: { label: string; ok: boolean; detail: string }[] } | { ok: false; error: string }> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!(await allowWithin(`crm-calling-test:${ctx.member.id}`, 60, 10))) return { ok: false, error: "Too many checks. Wait a minute." };
  const r = await checkCalling(ctx.agency.id);
  return { ok: true, healthy: r.ok, items: r.items };
}

// ---------------------------------------------------------------- Email (an agency's own Resend account)

/** Connects Resend: checks the domain and sends a test email to you before saving. Owners only. */
export async function connectEmail(input: { apiKey: string; fromEmail: string; replyTo: string }): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can connect email." };
  if (ctx.agency.is_home) return { ok: false, error: "Anryh Labs sends through its own Resend account, set up in Vercel." };
  if (!(await allowWithin(`crm-email:${ctx.member.id}`, 60, 10))) return { ok: false, error: "Too many tries. Wait a minute." };
  const r = await connectResend({ agencyId: ctx.agency.id, apiKey: input.apiKey ?? "", fromEmail: input.fromEmail ?? "", replyTo: input.replyTo ?? "", testTo: ctx.member.email, agencyName: ctx.agency.name, by: ctx.member.email });
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: r.message };
}

/** The no-reply address, and which address each kind of CRM email comes from. Owners (and staff for Anryh Labs). */
export async function saveEmailFrom(input: { noreply: string; modes: Record<string, string> }): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can change which address sends emails." };
  const r = await saveFromChoice({ agencyId: ctx.agency.id, isHome: ctx.agency.is_home, noreply: input.noreply ?? "", modes: input.modes });
  if (!r.ok) return r;
  refresh();
  return { ok: true, message: r.message };
}

export async function disconnectEmail(): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can disconnect email." };
  if (!(await disconnectResend(ctx.agency.id))) return { ok: false, error: "Couldn't disconnect." };
  refresh();
  return { ok: true, message: "Disconnected. Your Resend key was deleted here. Info emails, follow-ups and invites won't send until you connect again." };
}
