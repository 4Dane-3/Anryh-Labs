"use server";

import { revalidatePath } from "next/cache";
import { isAnryhAdmin } from "@/lib/auth";
import { createSupabaseServer } from "@/lib/supabase-server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getInfoEmailSettings, getSettings } from "@/lib/crm/data";
import { appUrl, describeOutcome, sendInfoEmail, unsubscribeUrl } from "@/lib/crm/email";
import { infoEmail, infoVars } from "@/lib/crm/info-email";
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

const bookingUrl = async (token: string) => `${appUrl()}/book/${token}`;

export async function saveInfoEmailSettings(input: {
  subject: string;
  body: string;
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
  revalidatePath("/admin/clients");
  return { ok: true, message: "Saved." };
}

async function clientFor(id: string | null | undefined) {
  if (!id || !isUuid(id)) return null;
  const { data } = await supabaseAdmin.from("crm_clients").select("id, name, company, email, phone, status, email_token, unsubscribed_at").eq("id", id).maybeSingle();
  return data as { id: string; name: string | null; company: string | null; email: string | null; phone: string | null; status: string; email_token: string; unsubscribed_at: string | null } | null;
}

/** The email as it would go out: for a client, or a sample clinic. Uses the given subject/body, else the saved ones. */
export async function previewInfoEmail(input: { clientId?: string | null; subject?: string; body?: string }): Promise<Result<{ subject: string; html: string }>> {
  if (!(await staff())) return { ok: false, error: "Staff only." };
  const [settings, saved, client] = await Promise.all([getSettings(), getInfoEmailSettings(), clientFor(input.clientId)]);
  const who = client ?? { name: "Dr. Jane Smith", company: "Example Hair Clinic", email_token: "preview" };
  const e = infoEmail({
    subject: input.subject?.trim() || saved.subject,
    body: input.body?.trim() || saved.body,
    vars: infoVars(who, settings.from_name, await bookingUrl(who.email_token)),
    from: settings.from_name,
    unsubscribeUrl: unsubscribeUrl(who.email_token),
  });
  return { ok: true, subject: e.subject, html: e.html };
}

/**
 * Sends the info email to a client from the no-reply address. `to` can fix or add their email (it's saved
 * on the client). Logs a note, moves a lead to Contacted, and pings staff in Slack.
 */
export async function sendInfoEmailToClient(input: { clientId: string; to: string; subject: string; body: string }): Promise<Result> {
  const who = await staff();
  if (!who) return { ok: false, error: "Staff only." };
  const [client, settings, saved] = await Promise.all([clientFor(input.clientId), getSettings(), getInfoEmailSettings()]);
  if (!client) return { ok: false, error: "That client is gone." };
  if (!saved.ready) return { ok: false, error: NEEDS_MIGRATION };
  if (client.unsubscribed_at) return { ok: false, error: "They unsubscribed from emails." };
  const to = input.to.trim().toLowerCase();
  if (!EMAIL.test(to)) return { ok: false, error: "Add a valid email address." };
  const subject = input.subject.trim().slice(0, 200) || saved.subject;
  const body = input.body.trim().slice(0, 8000) || saved.body;
  if (to !== client.email) {
    const { error } = await supabaseAdmin.from("crm_clients").update({ email: to, updated_at: new Date().toISOString() }).eq("id", client.id);
    if (error) return { ok: false, error: error.code === "23505" ? "Another client already has that email." : "Couldn't save their email." };
  }
  const email = infoEmail({ subject, body, vars: infoVars(client, settings.from_name, await bookingUrl(client.email_token)), from: settings.from_name, unsubscribeUrl: unsubscribeUrl(client.email_token) });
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
    supabaseAdmin.from("crm_notes").insert({ client_id: client.id, body: `Info email ${"sent" in outcome ? "sent" : "logged (dev, not sent)"} to ${to}: “${email.subject}”. It links to the booking page.`, author: who }),
  ]);
  await tellStaff(infoSentText(client, to, "sent" in outcome ? "sent" : "logged")).catch((e) => console.error("crm info slack failed", e));
  revalidatePath("/admin/clients");
  revalidatePath(`/admin/clients/${client.id}`);
  return { ok: true, message: describeOutcome(outcome, "Info email") };
}
