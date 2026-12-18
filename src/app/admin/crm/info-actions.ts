"use server";

import { revalidatePath } from "next/cache";
import { firstNameOf, getCrm, need, senderName } from "@/lib/crm/agency";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getInfoEmailSettings, getSettings } from "@/lib/crm/data";
import { appUrl, describeOutcome, sendInfoEmail, unsubscribeUrl } from "@/lib/crm/email";
import { INFO_CONTACT_EMAIL, infoEmail, infoVars, usesReference, type InfoVersion } from "@/lib/crm/info-email";
import { infoSentText, tellAgency } from "@/lib/crm/slack";
import { startFollowUpsAfterInfo } from "@/lib/crm/followup-start";
import { callingForAgency } from "@/lib/crm/calling";
import { createMessageFor } from "@/lib/crm/call-notes";
import { clientCity, settleEmailTasks } from "@/lib/crm/auto-update";
import type { CustomValue } from "@/lib/crm/types";
import { rewriteForContext } from "@/lib/crm/info-rewrite";
import { allowWithin } from "@/lib/rate-limit";

// The info email ("just send me an email"): its template and booking hours, the preview, and sending it
// to a client from the admin. Staff only.

type Result<T = object> = ({ ok: true; message?: string } & T) | { ok: false; error: string };

/** The signed-in CRM user and their agency (every read and write below is scoped to ctx.agency.id). */
async function crm() {
  return getCrm().catch(() => null);
}
const SIGNED_OUT = "Sign in to the CRM again.";
const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NEEDS_MIGRATION = "Run migration 20261224000000_crm_info_email_booking.sql first.";
const migrationError = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST204" || e.code === "42703") && /info_|booking_/.test(e.message ?? "");
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const NEEDS_REFERENCE_MIGRATION = "Run migration 20261225000000_crm_reference.sql first.";
const noReferenceColumns = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST204" || e.code === "42703") && /reference|info_ref_/.test(e.message ?? "");
const cleanReference = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, 120) : "") || null;

const bookingUrl = async (token: string) => `${appUrl()}/book/${token}`;

export async function saveInfoEmailSettings(input: {
  subject: string;
  body: string;
  refSubject: string;
  refBody: string;
  minutes: number;
  days: number[];
  start: string;
  end: string;
  noticeHours: number;
  daysAhead: number;
}): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "emails");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const subject = input.subject.trim().slice(0, 200);
  const body = input.body.trim().slice(0, 8000);
  if (!subject || !body) return { ok: false, error: "Add a subject and a message." };
  const refSubject = input.refSubject.trim().slice(0, 200);
  const refBody = input.refBody.trim().slice(0, 8000);
  if (!refSubject || !refBody) return { ok: false, error: "Add a subject and a message to the referral version." };
  const minutes = Math.round(Number(input.minutes));
  if (!(minutes >= 10 && minutes <= 120)) return { ok: false, error: "Calls must be 10 to 120 minutes." };
  const days = [...new Set((input.days ?? []).map(Number).filter((d) => d >= 1 && d <= 7))].sort();
  if (!days.length) return { ok: false, error: "Pick at least one day for bookings." };
  if (!HHMM.test(input.start) || !HHMM.test(input.end) || input.start >= input.end) return { ok: false, error: "The booking hours need a start before the end." };
  const noticeHours = Math.max(0, Math.min(168, Math.round(Number(input.noticeHours) || 0)));
  const daysAhead = Math.max(1, Math.min(60, Math.round(Number(input.daysAhead) || 14)));
  const { error } = await supabaseAdmin.from("crm_settings").upsert({
    agency_id: ag,
    info_subject: subject,
    info_body: body,
    booking_minutes: minutes,
    booking_days: days,
    booking_start: input.start,
    booking_end: input.end,
    booking_notice_hours: noticeHours,
    booking_days_ahead: daysAhead,
    updated_at: new Date().toISOString(),
  });
  if (migrationError(error)) return { ok: false, error: NEEDS_MIGRATION };
  if (error) return { ok: false, error: "Couldn't save the email." };
  const saved = await getInfoEmailSettings(ag);
  if (refSubject !== saved.referral.subject || refBody !== saved.referral.body) {
    const ref = await supabaseAdmin.from("crm_settings").update({ info_ref_subject: refSubject, info_ref_body: refBody }).eq("agency_id", ag);
    if (noReferenceColumns(ref.error)) return { ok: false, error: `The first version saved. ${NEEDS_REFERENCE_MIGRATION}` };
    if (ref.error) return { ok: false, error: "Couldn't save the referral version." };
  }
  revalidatePath("/crm/clients");
  return { ok: true, message: "Saved." };
}

async function clientFor(ag: string, id: string | null | undefined) {
  if (!id || !isUuid(id)) return null;
  const { data } = await supabaseAdmin.from("crm_clients").select("*").eq("agency_id", ag).eq("id", id).maybeSingle();
  return data as { id: string; name: string | null; company: string | null; email: string | null; phone: string | null; status: string; email_token: string; unsubscribed_at: string | null; reference?: string | null; custom?: Record<string, CustomValue> | null } | null;
}

/** The saved subject and body for a version. */
const savedCopy = (saved: Awaited<ReturnType<typeof getInfoEmailSettings>>, version: InfoVersion | undefined) => (version === "referral" ? saved.referral : saved);

/** Where the info email's footer sends questions: Anryh Labs' inbox, else the agency's reply-to, else the sender. */
function contactEmail(ctx: { agency: { is_home: boolean }; member: { email: string } }, replyTo: string | null) {
  return ctx.agency.is_home ? INFO_CONTACT_EMAIL : replyTo?.trim() || ctx.member.email;
}

/**
 * The email as it would go out: for a client, or a sample clinic. Uses the given subject/body, else the
 * saved ones for the version; `reference` (who referred us) overrides the client's for this preview.
 */
export async function previewInfoEmail(input: { clientId?: string | null; version?: InfoVersion; reference?: string; subject?: string; body?: string }): Promise<Result<{ subject: string; html: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const [settings, saved, client] = await Promise.all([getSettings(ag), getInfoEmailSettings(ag), clientFor(ag, input.clientId)]);
  const base = client ? { ...client, city: await clientCity(ag, client) } : { name: "Dr. Jane Smith", company: "Example Hair Clinic", city: "Austin", email_token: "preview", reference: "Sarah at the front desk" };
  const who = input.reference === undefined ? base : { ...base, reference: cleanReference(input.reference) };
  const copy = savedCopy(saved, input.version);
  const e = infoEmail({
    subject: input.subject?.trim() || copy.subject,
    body: input.body?.trim() || copy.body,
    // Signed with your name from Settings, else the agency's
    vars: infoVars(who, senderName(ctx.member, settings.from_name), await bookingUrl(who.email_token), input.version ?? "direct"),
    from: settings.from_name,
    unsubscribeUrl: unsubscribeUrl(who.email_token),
    contact: contactEmail(ctx, settings.reply_to),
  });
  return { ok: true, subject: e.subject, html: e.html };
}

/** The summary of the last call with this client (in the past two weeks), to start the context from. */
export async function lastCallNotes(clientId: string): Promise<Result<{ notes: string | null }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "clients", "calendar");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(clientId)) return { ok: true, notes: null };
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data } = await supabaseAdmin.from("crm_calls").select("summary").eq("agency_id", ctx.agency.id).eq("client_id", clientId).not("summary", "is", null).gte("started_at", since).order("started_at", { ascending: false }).limit(1).maybeSingle();
  return { ok: true, notes: (data?.summary as string | undefined)?.trim() || null };
}

/**
 * The subject and message reworded for what happened on the call (Claude, with the agency's own Anthropic key;
 * Anryh Labs uses ours). Nothing is saved or sent: the send form shows the result to check and edit.
 */
export async function rewriteInfoEmail(input: { clientId: string; version: InfoVersion; reference: string; context: string; subject: string; body: string }): Promise<Result<{ subject: string; body: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "emails");
  if (denied) return { ok: false, error: denied };
  const context = input.context.trim().slice(0, 2000);
  if (!context) return { ok: false, error: "Write what happened on the call first." };
  if (!input.subject.trim() || !input.body.trim()) return { ok: false, error: "The email is empty." };
  if (!(await allowWithin(`crm-info-rewrite:${ctx.member.id}`, 60, 10))) return { ok: false, error: "That's a lot of rewrites. Try again in a minute." };
  const [cfg, settings, client] = await Promise.all([callingForAgency(ctx.agency.id), getSettings(ctx.agency.id), clientFor(ctx.agency.id, input.clientId)]);
  if (!client) return { ok: false, error: "That client is gone." };
  if (!cfg?.writeUp) return { ok: false, error: ctx.agency.is_home ? "Claude isn't set up here (ANTHROPIC_API_KEY)." : "Add your Anthropic key in Settings → Calling to rewrite emails with Claude." };
  const reference = cleanReference(input.reference);
  const greets = infoVars({ ...client, reference }, "", "", input.version).firstName;
  try {
    const out = await rewriteForContext({ greets: greets === "there" ? null : greets, reference, subject: input.subject, body: input.body.slice(0, 8000), context, agency: settings.from_name, createMessage: createMessageFor(cfg) });
    return { ok: true, ...out };
  } catch (e) {
    console.error("crm info rewrite failed", e);
    const msg = e instanceof Error ? e.message : "unknown error";
    if (/401|invalid x-api-key|authentication/i.test(msg)) return { ok: false, error: ctx.agency.is_home ? "Claude rejected our API key (ANTHROPIC_API_KEY)." : "Claude rejected your Anthropic key. Check it in Settings → Calling." };
    return { ok: false, error: `Couldn't rewrite it: ${msg.slice(0, 200)}` };
  }
}

/**
 * Sends the info email to a client from the agency's address (replies come back to it). `to` can fix or add their email (it's saved
 * on the client). Logs a note, moves a lead to Contacted, and pings staff in Slack.
 */
export async function sendInfoEmailToClient(input: { clientId: string; to: string; version?: InfoVersion; reference?: string; subject: string; body: string; /** What it was rewritten for, kept in the note */ context?: string }): Promise<Result<{ sent: { to: string | null; detail: string; followUps: string } }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "emails");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  const who = ctx.member.email;
  const [client, settings, saved] = await Promise.all([clientFor(ag, input.clientId), getSettings(ag), getInfoEmailSettings(ag)]);
  if (!client) return { ok: false, error: "That client is gone." };
  if (!saved.ready) return { ok: false, error: NEEDS_MIGRATION };
  // The built-in email is Anryh Labs' own pitch; another agency writes theirs first
  if (!ctx.agency.is_home && !saved.custom) return { ok: false, error: "Write your agency's info email first: Clients → Info email. The one shown is Anryh Labs' sample." };
  if (!ctx.agency.is_home && input.version === "referral" && !saved.referral.custom) return { ok: false, error: "Write your agency's referral version first: Clients → Info email → Someone referred me. The one shown is Anryh Labs' sample." };
  if (client.unsubscribed_at) return { ok: false, error: "They unsubscribed from emails." };
  const to = input.to.trim().toLowerCase();
  if (!EMAIL.test(to)) return { ok: false, error: "Add a valid email address." };
  const copy = savedCopy(saved, input.version);
  const subject = input.subject.trim().slice(0, 200) || copy.subject;
  const body = input.body.trim().slice(0, 8000) || copy.body;
  // Who referred us: given with the send (and saved on the client), else what's on the client
  const reference = input.reference === undefined ? cleanReference(client.reference) : cleanReference(input.reference);
  if (usesReference(subject, body) && !reference) return { ok: false, error: "Add who referred you, or take {reference} out of the email." };
  const changes: Record<string, unknown> = {};
  if (to !== client.email) changes.email = to;
  if (input.reference !== undefined && reference !== cleanReference(client.reference)) changes.reference = reference;
  if (Object.keys(changes).length) {
    const { error } = await supabaseAdmin.from("crm_clients").update({ ...changes, updated_at: new Date().toISOString() }).eq("agency_id", ag).eq("id", client.id);
    if (noReferenceColumns(error)) return { ok: false, error: NEEDS_REFERENCE_MIGRATION };
    if (error) return { ok: false, error: error.code === "23505" ? "Another client already has that email." : "Couldn't save their details." };
  }
  const sender = senderName(ctx.member, settings.from_name);
  const email = infoEmail({ subject, body, vars: infoVars({ ...client, city: await clientCity(ag, client), reference }, sender, await bookingUrl(client.email_token), input.version ?? "direct"), from: settings.from_name, unsubscribeUrl: unsubscribeUrl(client.email_token), contact: contactEmail(ctx, settings.reply_to) });
  let outcome;
  try {
    outcome = await sendInfoEmail({ agencyId: ag, clientId: client.id, to, token: client.email_token, email, settings, sender: firstNameOf(ctx.member.name) });
  } catch (e) {
    console.error("crm info email failed", client.id, e);
    return { ok: false, error: `The email didn't send: ${e instanceof Error ? e.message : "unknown error"}` };
  }
  if ("skipped" in outcome) return { ok: false, error: outcome.reason };
  const now = new Date().toISOString();
  const fresh = client.status === "lead" || client.status === "called";
  await Promise.all([
    supabaseAdmin
      .from("crm_clients")
      .update({ info_email_sent_at: now, ...(fresh ? { status: "contacted" } : {}), updated_at: now }).eq("agency_id", ag)
      .eq("id", client.id),
    supabaseAdmin.from("crm_notes").insert({ agency_id: ag, client_id: client.id, body: `Info email${usesReference(subject, body) && reference ? ` (referred by ${reference})` : ""} ${"sent" in outcome ? "sent" : "logged (dev, not sent)"} to ${to}: “${email.subject}”. It links to the booking page.${input.context?.trim() ? ` Written for: ${input.context.trim().replace(/\s+/g, " ").slice(0, 300)}` : ""}`, author: who }),
  ]);
  await tellAgency(ag, infoSentText(client, to, "sent" in outcome ? "sent" : "logged")).catch((e) => console.error("crm info slack failed", e));
  // Then the follow-ups start on their own (the client's email may have just been added or fixed)
  const followUps = await startFollowUpsAfterInfo({ agencyId: ag, home: ctx.agency.is_home, client: { ...client, email: to, status: fresh ? "contacted" : client.status }, by: who, zone: settings.timezone });
  // "Send a follow-up email" is done now
  const settled = await settleEmailTasks(ag, client.id);
  const tasks = settled.length ? ` Marked done: ${settled.map((t) => `“${t}”`).join(", ")}.` : "";
  revalidatePath("/crm/clients");
  revalidatePath(`/crm/clients/${client.id}`);
  return { ok: true, sent: { to: "sent" in outcome ? outcome.to : null, detail: describeOutcome(outcome, "Info email"), followUps: followUps + tasks } };
}
