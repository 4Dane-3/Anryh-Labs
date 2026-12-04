import { isCronRequest } from "@/lib/cron-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getSettings } from "@/lib/crm/data";
import { getHomeAgency } from "@/lib/crm/agency";
import { sendMeetingEmail } from "@/lib/crm/email";
import type { InviteKind } from "@/lib/crm/invite-email";
import { runDueFollowUps } from "@/lib/crm/followup-send";
import type { CrmMeeting, CrmSettings } from "@/lib/crm/types";
import { callbackSoonText, staffSlackReady, tellStaff } from "@/lib/crm/slack";

export const maxDuration = 60;

const MIN = 60_000;
const HOUR = 60 * MIN;

type Job = {
  kind: InviteKind;
  /** The timestamp column that claims the send, so it goes out once per invite (or per meeting time) */
  claim: "nudge_sent_at" | "reminder_sent_at" | "hour_reminder_sent_at";
  statuses: CrmMeeting["status"][];
  startsAfter: number; // ms from now
  startsBy: number; // ms from now
  invitedBefore: number; // ms before now
};

// Every 15 minutes (pg_cron), the CRM's automatic emails to clients. Email only for now; a texting
// provider would add its own claim column and send next to each of these.
const JOBS: Job[] = [
  // 4 hours after the invite, still unconfirmed: "just checking this reached you", with the Confirm
  // button. Not when the meeting is within 6 hours (the reminders cover that).
  { kind: "nudge", claim: "nudge_sent_at", statuses: ["invited"], startsAfter: 6 * HOUR, startsBy: 365 * 24 * HOUR, invitedBefore: 4 * HOUR },
  // The day before: within 24 hours of the start, unless the invite went out in the last 6 hours (it's
  // fresh in their inbox) or the hour-before reminder is about to go.
  { kind: "reminder", claim: "reminder_sent_at", statuses: ["invited", "confirmed"], startsAfter: 90 * MIN, startsBy: 24 * HOUR, invitedBefore: 6 * HOUR },
  // An hour before, with the link: "we're on at 10:00, running late? just reply". The window is wider
  // than the cron's 15 minutes so a late run still catches it.
  { kind: "hour", claim: "hour_reminder_sent_at", statuses: ["invited", "confirmed"], startsAfter: 20 * MIN, startsBy: 65 * MIN, invitedBefore: 30 * MIN },
];

type Row = CrmMeeting & { client: { name: string | null; email: string | null } };

/** Each agency's settings (name, reply-to, timezone), read once per run. */
function settingsCache() {
  const seen = new Map<string, Promise<CrmSettings>>();
  return (agencyId: string) => {
    if (!seen.has(agencyId)) seen.set(agencyId, getSettings(agencyId));
    return seen.get(agencyId)!;
  };
}

async function runJob(job: Job, now: number, settingsFor: (agencyId: string) => Promise<CrmSettings>) {
  const { data, error } = await supabaseAdmin
    .from("crm_meetings")
    .select("*, client:crm_clients(name, company, email)")
    .in("status", job.statuses)
    .is("outcome", null)
    .is(job.claim, null)
    .gt("starts_at", new Date(now + job.startsAfter).toISOString())
    .lte("starts_at", new Date(now + job.startsBy).toISOString())
    .lt("invited_at", new Date(now - job.invitedBefore).toISOString());
  if (error) throw new Error(`${job.kind}: ${error.message}`);
  let sent = 0;
  for (const m of (data ?? []) as Row[]) {
    if (!m.client.email) continue;
    // Claim it first so an overlapping run can't send it twice
    const { data: claimed } = await supabaseAdmin
      .from("crm_meetings")
      .update({ [job.claim]: new Date().toISOString() })
      .eq("id", m.id)
      .is(job.claim, null)
      .in("status", job.statuses)
      .select("*")
      .maybeSingle();
    if (!claimed) continue;
    try {
      await sendMeetingEmail({ kind: job.kind, meeting: claimed as CrmMeeting, client: { name: m.client.name, email: m.client.email }, settings: await settingsFor(m.agency_id!) });
      sent++;
    } catch (e) {
      console.error(`crm ${job.kind} failed`, m.id, e);
      await supabaseAdmin.from("crm_meetings").update({ [job.claim]: null }).eq("id", m.id);
    }
  }
  return { due: data?.length ?? 0, sent };
}

/**
 * Callbacks due within the hour: one Slack ping to staff each ("Callback in 55 min: …"). The window is a
 * little over an hour so a 15-minute cron always catches it; callback_reminded_at claims it, and moving the
 * callback clears it so the new time gets its own reminder.
 */
async function remindCallbacks(now: number) {
  if (!staffSlackReady()) return { due: 0, sent: 0, skipped: "Slack isn't set up (production, SLACK_BOT_TOKEN and ANRYH_ALERT_SLACK_ID)" };
  // Slack is Anryh Labs' own, so only its callbacks get a ping
  const home = await getHomeAgency();
  const settings = await getSettings(home.id);
  const { data, error } = await supabaseAdmin
    .from("crm_clients")
    .select("id, name, company, phone, callback_at")
    .eq("agency_id", home.id)
    .eq("status", "callback")
    .is("callback_reminded_at", null)
    .gt("callback_at", new Date(now).toISOString())
    .lte("callback_at", new Date(now + 65 * MIN).toISOString());
  if (error) throw new Error(`callbacks: ${error.message}`);
  let sent = 0;
  for (const c of data ?? []) {
    const { data: claimed } = await supabaseAdmin
      .from("crm_clients")
      .update({ callback_reminded_at: new Date().toISOString() })
      .eq("id", c.id)
      .eq("status", "callback")
      .eq("callback_at", c.callback_at)
      .is("callback_reminded_at", null)
      .select("id")
      .maybeSingle();
    if (!claimed) continue;
    try {
      await tellStaff(callbackSoonText(c, c.callback_at!, settings.timezone));
      sent++;
    } catch (e) {
      console.error("crm callback reminder failed", c.id, e);
      await supabaseAdmin.from("crm_clients").update({ callback_reminded_at: null }).eq("id", c.id);
    }
  }
  return { due: data?.length ?? 0, sent };
}

export async function GET(req: Request) {
  if (!isCronRequest(req)) return new Response("Unauthorized", { status: 401 });
  const now = Date.now();
  const settingsFor = settingsCache();
  const out: Record<string, { due: number; sent: number; skipped?: string } | { error: string }> = {};
  for (const job of JOBS) {
    try {
      out[job.kind] = await runJob(job, now, settingsFor);
    } catch (e) {
      out[job.kind] = { error: e instanceof Error ? e.message : String(e) };
    }
  }
  // Slack reminders for callbacks in the next hour
  try {
    out.callbacks = await remindCallbacks(now);
  } catch (e) {
    out.callbacks = { error: e instanceof Error ? e.message : String(e) };
  }
  // Follow-up emails (offer and process recap) that are due
  try {
    out.followups = await runDueFollowUps();
  } catch (e) {
    out.followups = { error: e instanceof Error ? e.message : String(e) };
  }
  return Response.json(out);
}
