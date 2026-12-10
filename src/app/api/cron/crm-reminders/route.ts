import { isCronRequest } from "@/lib/cron-auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getSettings } from "@/lib/crm/data";
import { sendMeetingEmail } from "@/lib/crm/email";
import type { InviteKind } from "@/lib/crm/invite-email";
import { runDueFollowUps } from "@/lib/crm/followup-send";
import type { CrmMeeting, CrmSettings } from "@/lib/crm/types";
import { callbackSoonText, crmSlackReady, taskDueText, tellAgency } from "@/lib/crm/slack";
import { runPendingCallNotes } from "@/lib/crm/call-notes";
import { purgeTrash } from "@/lib/crm/trash";
import { appUrl } from "@/lib/crm/email";
import { digestDay, digestText, type DigestTask } from "@/lib/crm/task-digest-core";

// Transcribing a call that the webhook didn't finish can take a minute or two
export const maxDuration = 300;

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
 * Callbacks due within the hour: one Slack ping from Migz to the agency's team ("Callback in 55 min: …"). The
 * window is a little over an hour so a 15-minute cron always catches it; callback_reminded_at claims it, and
 * moving the callback clears it so the new time gets its own reminder.
 */
async function remindCallbacks(now: number, settingsFor: ReturnType<typeof settingsCache>) {
  if (!crmSlackReady()) return { due: 0, sent: 0, skipped: "Slack isn't set up (production and SLACK_BOT_TOKEN)" };
  const { data, error } = await supabaseAdmin
    .from("crm_clients")
    .select("id, agency_id, name, company, phone, callback_at")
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
      const settings = await settingsFor(c.agency_id);
      if (await tellAgency(c.agency_id, callbackSoonText(c, c.callback_at!, settings.timezone))) sent++;
    } catch (e) {
      console.error("crm callback reminder failed", c.id, e);
      await supabaseAdmin.from("crm_clients").update({ callback_reminded_at: null }).eq("id", c.id);
    }
  }
  return { due: data?.length ?? 0, sent };
}

/**
 * Tasks whose reminder time has come (next steps from a call get one: 15 minutes before a set time, or 9 AM on
 * the day): one Slack ping each. reminded_at claims it. Reminders more than 6 hours late are dropped quietly
 * (marked, not sent) so a Slack outage doesn't end in a burst of stale pings.
 */
async function remindTasks(now: number, settingsFor: ReturnType<typeof settingsCache>) {
  if (!crmSlackReady()) return { due: 0, sent: 0, skipped: "Slack isn't set up (production and SLACK_BOT_TOKEN)" };
  const { data, error } = await supabaseAdmin
    .from("crm_tasks")
    .select("id, agency_id, title, due_at, remind_at, client:crm_clients(id, name, company, phone)")
    .is("done_at", null)
    .is("reminded_at", null)
    .not("remind_at", "is", null)
    .lte("remind_at", new Date(now).toISOString())
    .limit(50);
  if (error) {
    if (/remind_at|reminded_at/.test(error.message)) return { due: 0, sent: 0, skipped: "Run migration 20261229000000_crm_call_notes.sql" };
    throw new Error(`tasks: ${error.message}`);
  }
  type Row = { id: string; agency_id: string; title: string; due_at: string | null; remind_at: string; client: { id: string; name: string | null; company: string | null; phone: string | null } | null };
  let sent = 0;
  for (const t of (data ?? []) as unknown as Row[]) {
    const { data: claimed } = await supabaseAdmin.from("crm_tasks").update({ reminded_at: new Date().toISOString() }).eq("id", t.id).is("reminded_at", null).select("id").maybeSingle();
    if (!claimed || !t.client || now - Date.parse(t.remind_at) > 6 * HOUR) continue;
    try {
      const settings = await settingsFor(t.agency_id);
      if (await tellAgency(t.agency_id, taskDueText(t.client, t.title, t.due_at, settings.timezone))) sent++;
    } catch (e) {
      console.error("crm task reminder failed", t.id, e);
      await supabaseAdmin.from("crm_tasks").update({ reminded_at: null }).eq("id", t.id);
    }
  }
  return { due: data?.length ?? 0, sent };
}

/**
 * At 9 AM Pacific (PST or PDT), one Slack DM per agency listing every open task due today or overdue. The first
 * cron run in the 9 o'clock hour claims the day (task_digest_on), so it goes once; a failed send frees it for the next run.
 */
async function sendTaskDigests(now: number) {
  const today = digestDay(now);
  if (!today) return { due: 0, sent: 0, skipped: "Not 9 AM Pacific" };
  if (!crmSlackReady()) return { due: 0, sent: 0, skipped: "Slack isn't set up (production and SLACK_BOT_TOKEN)" };
  const { data, error } = await supabaseAdmin
    .from("crm_tasks")
    .select("agency_id, title, due_on, due_at, client:crm_clients(id, name, company)")
    .is("done_at", null)
    .lte("due_on", today)
    .limit(2000);
  if (error) throw new Error(`digest: ${error.message}`);
  const byAgency = new Map<string, DigestTask[]>();
  for (const t of (data ?? []) as unknown as (DigestTask & { agency_id: string })[]) byAgency.set(t.agency_id, [...(byAgency.get(t.agency_id) ?? []), t]);
  let sent = 0;
  for (const [agencyId, tasks] of byAgency) {
    const text = digestText(tasks, today, appUrl());
    if (!text) continue;
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from("crm_agencies")
      .update({ task_digest_on: today })
      .eq("id", agencyId)
      .or(`task_digest_on.is.null,task_digest_on.lt.${today}`)
      .select("id")
      .maybeSingle();
    if (claimError) {
      if (/task_digest_on/.test(claimError.message)) return { due: byAgency.size, sent, skipped: "Run migration 20270102000000_crm_voicemails.sql" };
      throw new Error(`digest claim: ${claimError.message}`);
    }
    if (!claimed) continue;
    try {
      if (await tellAgency(agencyId, text)) sent++;
    } catch (e) {
      console.error("crm task digest failed", agencyId, e);
      await supabaseAdmin.from("crm_agencies").update({ task_digest_on: null }).eq("id", agencyId).eq("task_digest_on", today);
    }
  }
  return { due: byAgency.size, sent };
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
    out.callbacks = await remindCallbacks(now, settingsFor);
  } catch (e) {
    out.callbacks = { error: e instanceof Error ? e.message : String(e) };
  }
  // Slack reminders for tasks that are due (next steps from calls)
  try {
    out.tasks = await remindTasks(now, settingsFor);
  } catch (e) {
    out.tasks = { error: e instanceof Error ? e.message : String(e) };
  }
  // The 9 AM Pacific digest of every task due today or overdue
  try {
    out.taskDigest = await sendTaskDigests(now);
  } catch (e) {
    out.taskDigest = { error: e instanceof Error ? e.message : String(e) };
  }
  // Follow-up emails (offer and process recap) that are due
  try {
    out.followups = await runDueFollowUps();
  } catch (e) {
    out.followups = { error: e instanceof Error ? e.message : String(e) };
  }
  // Deleted clients past the undo window: gone for good, and their upcoming Zoom meetings cancelled
  try {
    out.trash = { due: 0, sent: (await purgeTrash()).purged };
  } catch (e) {
    out.trash = { error: e instanceof Error ? e.message : String(e) };
  }
  // Calls whose transcript and notes didn't get written right after the recording (or failed): try again (last, as it's the slowest)
  try {
    out.callNotes = await runPendingCallNotes();
  } catch (e) {
    out.callNotes = { error: e instanceof Error ? e.message : String(e) };
  }
  return Response.json(out);
}
