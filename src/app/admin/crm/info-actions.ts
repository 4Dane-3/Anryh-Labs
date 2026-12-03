"use server";

import { revalidatePath } from "next/cache";
import { isAnryhAdmin } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getInfoEmailSettings, getSettings } from "@/lib/crm/data";
import { appUrl, describeOutcome, sendInfoEmail, unsubscribeUrl } from "@/lib/crm/email";
import { infoEmail, infoVars, usesReference, type InfoVersion } from "@/lib/crm/info-email";
import { infoSentText, tellStaff } from "@/lib/crm/slack";

// The info email ("just send me an email"): its template and booking hours, the preview, and sending it
// to a client from the admin. Staff only.

type Result<T = object> = ({ ok: true; message?: string } & T) | { ok: false; error: string };

async function staff() {
  if (!(await isAnryhAdmin())) return null;
  const { data } = await (await createSupabaseServer()).auth.getUser();
  return data.user?.email ?? "staff";
}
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
  if (!(await staff())) return { ok: false, error: "Staff only." };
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
    id: true,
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
  const saved = await getInfoEmailSettings();
  if (refSubject !== saved.referral.subject || refBody !== saved.referral.body) {
    const ref = await supabaseAdmin.from("crm_settings").update({ info_ref_subject: refSubject, info_ref_body: refBody }).eq("id", true);
    if (noReferenceColumns(ref.error)) return { ok: false, error: `The first version saved. ${NEEDS_REFERENCE_MIGRATION}` };
    if (ref.error) return { ok: false, error: "Couldn't save the referral version." };
  }
  revalidatePath("/admin/clients");
  return { ok: true, message: "Saved." };
}

async function clientFor(id: string | null | undefined) {
  if (!id || !isUuid(id)) return null;
  const { data } = await supabaseAdmin.from("crm_clients").select("*").eq("id", id).maybeSingle();
  return data as { id: string; name: string | null; company: string | null; email: string | null; phone: string | null; status: string; email_token: string; unsubscribed_at: string | null; reference?: string | null } | null;
}

/** The saved subject and body for a version. */
const savedCopy = (saved: Awaited<ReturnType<typeof getInfoEmailSettings>>, version: InfoVersion | undefined) => (version === "referral" ? saved.referral : saved);

/**
 * The email as it would go out: for a client, or a sample clinic. Uses the given subject/body, else the
 * saved ones for the version; `reference` (who referred us) overrides the client's for this preview.
 */
export async function previewInfoEmail(input: { clientId?: string | null; version?: InfoVersion; reference?: string; subject?: string; body?: string }): Promise<Result<{ subject: string; html: string }>> {
  if (!(await staff())) return { ok: false, error: "Staff only." };
  const [settings, saved, client] = await Promise.all([getSettings(), getInfoEmailSettings(), clientFor(input.clientId)]);
  const base = client ?? { name: "Dr. Jane Smith", company: "Example Hair Clinic", email_token: "preview", reference: "Sarah at the front desk" };
  const who = input.reference === undefined ? base : { ...base, reference: cleanReference(input.reference) };
  const copy = savedCopy(saved, input.version);
  const e = infoEmail({
    subject: input.subject?.trim() || copy.subject,
    body: input.body?.trim() || copy.body,
    vars: infoVars(who, settings.from_name, await bookingUrl(who.email_token), input.version ?? "direct"),
    from: settings.from_name,
    unsubscribeUrl: unsubscribeUrl(who.email_token),
  });
  return { ok: true, subject: e.subject, html: e.html };
}

/**
 * Sends the info email to a client from the no-reply address. `to` can fix or add their email (it's saved
 * on the client). Logs a note, moves a lead to Contacted, and pings staff in Slack.
 */
export async function sendInfoEmailToClient(input: { clientId: string; to: string; version?: InfoVersion; reference?: string; subject: string; body: string }): Promise<Result> {
  const who = await staff();
  if (!who) return { ok: false, error: "Staff only." };
  const [client, settings, saved] = await Promise.all([clientFor(input.clientId), getSettings(), getInfoEmailSettings()]);
  if (!client) return { ok: false, error: "That client is gone." };
  if (!saved.ready) return { ok: false, error: NEEDS_MIGRATION };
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
    const { error } = await supabaseAdmin.from("crm_clients").update({ ...changes, updated_at: new Date().toISOString() }).eq("id", client.id);
    if (noReferenceColumns(error)) return { ok: false, error: NEEDS_REFERENCE_MIGRATION };
    if (error) return { ok: false, error: error.code === "23505" ? "Another client already has that email." : "Couldn't save their details." };
  }
  const email = infoEmail({ subject, body, vars: infoVars({ ...client, reference }, settings.from_name, await bookingUrl(client.email_token), input.version ?? "direct"), from: settings.from_name, unsubscribeUrl: unsubscribeUrl(client.email_token) });
  let outcome;
  try {
    outcome = await sendInfoEmail({ clientId: client.id, to, token: client.email_token, email, settings });
  } catch (e) {
    console.error("crm info email failed", client.id, e);
    return { ok: false, error: `The email didn't send: ${e instanceof Error ? e.message : "unknown error"}` };
  }
  if ("skipped" in outcome) return { ok: false, error: outcome.reason };
  const now = new Date().toISOString();
  await Promise.all([
    supabaseAdmin
      .from("crm_clients")
      .update({ info_email_sent_at: now, ...(client.status === "lead" ? { status: "contacted" } : {}), updated_at: now })
      .eq("id", client.id),
    supabaseAdmin.from("crm_notes").insert({ client_id: client.id, body: `Info email${usesReference(subject, body) && reference ? ` (referred by ${reference})` : ""} ${"sent" in outcome ? "sent" : "logged (dev, not sent)"} to ${to}: “${email.subject}”. It links to the booking page.`, author: who }),
  ]);
  await tellStaff(infoSentText(client, to, "sent" in outcome ? "sent" : "logged")).catch((e) => console.error("crm info slack failed", e));
  revalidatePath("/admin/clients");
  revalidatePath(`/admin/clients/${client.id}`);
  return { ok: true, message: describeOutcome(outcome, "Info email") };
}
