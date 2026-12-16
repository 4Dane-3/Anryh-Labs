import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { memberNameByEmail } from "@/lib/crm/agency";
import { getFollowUpCopy, getSettings, isHomeAgency } from "@/lib/crm/data";
import { appUrl, sendFollowUpEmail, unsubscribeUrl, type SendOutcome } from "@/lib/crm/email";
import { settleEmailTasks } from "@/lib/crm/auto-update";
import { blockedReason, followUpEmail, isOngoing, nextSendAt, type CrmFollowUp } from "@/lib/crm/followups";
import type { CrmClient } from "@/lib/crm/types";

// Sends a client's next follow-up email: used by the every-15-minutes cron (what's due) and by staff's
// "Send the next one now". Claims the row first (sending_at) so overlapping runs can't double-send.

const CLAIM_STALE_MS = 10 * 60_000;
const RETRY_MS = 60 * 60_000;

export type FollowUpResult = { ok: true; outcome: SendOutcome; step: number } | { ok: false; reason: string };

async function stop(agencyId: string, clientId: string, reason: string, status: "stopped" | "finished" = "stopped") {
  await supabaseAdmin.from("crm_followups").update({ status, stop_reason: reason, next_send_at: null, sending_at: null, updated_at: new Date().toISOString() }).eq("agency_id", agencyId).eq("client_id", clientId);
}

/** `agencyId` is the signed-in agency (staff's "Send the next one now"); the cron passes none and uses the row's own. */
export async function sendNextFollowUp(clientId: string, opts: { due?: boolean; agencyId?: string } = {}): Promise<FollowUpResult> {
  const now = Date.now();
  // Claim: active, not being sent by another run, and (for the cron) due
  let q = supabaseAdmin
    .from("crm_followups")
    .update({ sending_at: new Date(now).toISOString() })
    .eq("client_id", clientId)
    .eq("status", "active")
    .or(`sending_at.is.null,sending_at.lt.${new Date(now - CLAIM_STALE_MS).toISOString()}`);
  if (opts.due) q = q.lte("next_send_at", new Date(now).toISOString());
  if (opts.agencyId) q = q.eq("agency_id", opts.agencyId);
  const { data: claimed } = await q.select("*").maybeSingle();
  const f = claimed as (CrmFollowUp & { sending_at: string; agency_id: string }) | null;
  if (!f) return { ok: false, reason: "Nothing to send: the sequence isn't active, or an email is already going out." };
  const ag = f.agency_id;

  const [{ data: client }, { data: upcoming }, settings, copy, sender, home] = await Promise.all([
    supabaseAdmin.from("crm_clients").select("*").eq("agency_id", ag).eq("id", clientId).maybeSingle(),
    supabaseAdmin.from("crm_meetings").select("id").eq("agency_id", ag).eq("client_id", clientId).neq("status", "cancelled").gte("starts_at", new Date(now).toISOString()).limit(1),
    getSettings(ag),
    getFollowUpCopy(ag),
    // Signed by whoever started the follow-ups
    memberNameByEmail(ag, f.started_by),
    isHomeAgency(ag),
  ]);
  const c = client as CrmClient | null;
  if (!c) return { ok: false, reason: "That client is gone." };
  const blocked = blockedReason(c, (upcoming ?? []).length > 0, f.cadence);
  if (blocked) {
    await stop(ag, clientId, blocked);
    return { ok: false, reason: `Stopped: ${blocked.toLowerCase()}.` };
  }

  const step = f.sent_count + 1;
  // No button link of their own: the client's booking page, the same one the info email links to
  const withCta = copy.ctaUrl ? copy : { ...copy, ctaUrl: `${appUrl()}/book/${c.email_token}` };
  const email = followUpEmail({ step, total: f.max_emails, cadence: f.cadence, from: settings.from_name, client: c, copy: withCta, home, unsubscribeUrl: unsubscribeUrl(c.email_token!), sender });
  let outcome: SendOutcome;
  try {
    outcome = await sendFollowUpEmail({ agencyId: f.agency_id, clientId, step, to: c.email!, token: c.email_token!, email, settings, sender });
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await supabaseAdmin.from("crm_followup_emails").insert({ agency_id: ag, client_id: clientId, step, subject: email.subject, to_email: c.email!, outcome: "failed", error: error.slice(0, 500) });
    // Try again in an hour; the claim is released
    await supabaseAdmin.from("crm_followups").update({ sending_at: null, next_send_at: new Date(now + RETRY_MS).toISOString(), updated_at: new Date().toISOString() }).eq("agency_id", ag).eq("client_id", clientId);
    return { ok: false, reason: `The email didn't go: ${error}` };
  }
  if ("skipped" in outcome) {
    await supabaseAdmin.from("crm_followups").update({ sending_at: null, updated_at: new Date().toISOString() }).eq("agency_id", ag).eq("client_id", clientId);
    return { ok: false, reason: outcome.reason };
  }

  await supabaseAdmin.from("crm_followup_emails").insert({ agency_id: ag, client_id: clientId, step, subject: email.subject, to_email: "sent" in outcome ? outcome.to : c.email!, outcome: "sent" in outcome ? "sent" : "logged" });
  const done = !isOngoing(f.cadence) && step >= f.max_emails;
  await supabaseAdmin
    .from("crm_followups")
    .update({
      sent_count: step,
      last_sent_at: new Date(now).toISOString(),
      next_send_at: done ? null : nextSendAt(now, f.cadence, settings.timezone).toISOString(),
      status: done ? "finished" : "active",
      stop_reason: done ? `All ${f.max_emails} emails sent` : null,
      sending_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("agency_id", ag)
    .eq("client_id", clientId);
  // A first email moves a fresh lead to "Contacted"
  if (c.status === "lead" || c.status === "called") await supabaseAdmin.from("crm_clients").update({ status: "contacted", updated_at: new Date().toISOString() }).eq("agency_id", ag).eq("id", clientId);
  // "Send a follow-up email" is done now
  await settleEmailTasks(ag, clientId, { automatic: !!opts.due });
  return { ok: true, outcome, step };
}

/** The cron's part: every active sequence that's due, oldest first, a batch at a time. */
export async function runDueFollowUps(limit = 40) {
  const { data, error } = await supabaseAdmin
    .from("crm_followups")
    .select("client_id")
    .eq("status", "active")
    .lte("next_send_at", new Date().toISOString())
    .order("next_send_at")
    .limit(limit);
  if (error) {
    if (/crm_followups/.test(error.message) && /does not exist|schema cache/.test(error.message)) return { due: 0, sent: 0, skipped: "migration not run" };
    throw new Error(`follow-ups: ${error.message}`);
  }
  let sent = 0;
  for (const row of data ?? []) {
    const r = await sendNextFollowUp(row.client_id, { due: true });
    if (r.ok) sent++;
  }
  return { due: data?.length ?? 0, sent };
}
