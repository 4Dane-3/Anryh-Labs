import "server-only";
import { DateTime } from "luxon";
import { sendSlackMessage } from "@/lib/slack";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { clientLabel } from "@/lib/crm/types";
import { appUrl } from "@/lib/crm/email";

// Every agency's pings come from Migz in the Anryh Labs Slack, the same workspace client agents join from
// the dashboard (SLACK_INVITE_URL). Migz DMs each person, so nobody sees anyone else's pings.

/** Where members join the Anryh Labs Slack, when it's set. */
export const slackInvite = () => {
  const url = process.env.SLACK_INVITE_URL?.trim();
  return url && /^https:\/\//.test(url) ? url : null;
};

/** Can the CRM send Slack pings? Production only, with Migz's bot token. */
export const crmSlackReady = () => process.env.NODE_ENV === "production" && !!process.env.SLACK_BOT_TOKEN;

/** A Slack member ID as people paste it: "U04ABCD1234". Null when it isn't one. */
export function cleanSlackId(raw: string | null | undefined) {
  const v = (raw ?? "").trim().toUpperCase();
  return /^[UW][A-Z0-9]{6,20}$/.test(v) ? v : null;
}

/** Who hears about an agency's CRM in Slack: its members with a Slack ID, plus ANRYH_ALERT_SLACK_ID for Anryh Labs. */
export async function slackRecipients(agencyId: string) {
  const [{ data: members }, { data: agency }] = await Promise.all([
    supabaseAdmin.from("crm_members").select("slack_user_id").eq("agency_id", agencyId).not("slack_user_id", "is", null),
    supabaseAdmin.from("crm_agencies").select("is_home").eq("id", agencyId).maybeSingle(),
  ]);
  const ids = new Set<string>();
  if (agency?.is_home && process.env.ANRYH_ALERT_SLACK_ID) ids.add(process.env.ANRYH_ALERT_SLACK_ID);
  for (const m of (members ?? []) as { slack_user_id: string | null }[]) if (m.slack_user_id) ids.add(m.slack_user_id);
  return [...ids];
}

/**
 * A Migz DM to everyone on the agency's team who added their Slack ID. False when nobody heard (Slack
 * isn't set up, or no one has an ID). Throws only when every send failed, so a caller can retry.
 */
export async function tellAgency(agencyId: string, text: string) {
  const to = await slackRecipients(agencyId);
  if (!crmSlackReady() || !to.length) return false;
  const results = await Promise.allSettled(to.map((id) => sendSlackMessage(id, text)));
  const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  for (const f of failed) console.error("crm slack ping failed", f.reason);
  if (failed.length === to.length) throw failed[0].reason;
  return true;
}

/**
 * A hello from Migz when someone saves their Slack ID, so a wrong ID (or not having joined the workspace yet)
 * shows up right away instead of as missing pings. Null when it went through or can't be checked (not production).
 */
export async function slackHello(id: string): Promise<string | null> {
  if (!crmSlackReady()) return null;
  try {
    await sendSlackMessage(id, "👋 Hi, it's Migz. I'll DM you here about your CRM: callbacks, info emails, bookings and meeting answers. Only you see these.");
    return null;
  } catch (e) {
    const code = e instanceof Error ? e.message : "";
    if (/channel_not_found|user_not_found|cannot_dm_bot|user_disabled/.test(code))
      return "Migz can't message that ID. Make sure you've joined the Anryh Labs Slack, then copy your own member ID from your profile there.";
    console.error("crm slack hello failed", e);
    return "Couldn't reach Slack to check that ID. Try again in a minute.";
  }
}

type CallbackClient = { id: string; name: string | null; company: string | null; phone: string | null };

/** "Fri, Dec 4 at 3:00 PM PST" in the staff timezone. */
export const callbackWhen = (iso: string, zone: string) => DateTime.fromISO(iso).setZone(zone).toFormat("ccc, LLL d 'at' h:mm a ZZZZ");

/** The client line in a callback ping: company, contact, phone and a link to their page. */
function who(c: CallbackClient) {
  const title = c.company?.trim() || clientLabel(c);
  const contact = c.company?.trim() && c.name?.trim() ? ` (${c.name.trim()})` : "";
  return `*${title}*${contact}${c.phone ? ` · ${c.phone}` : ""} · <${appUrl()}/crm/clients/${c.id}|Open>`;
}

export const callbackSetText = (c: CallbackClient, at: string, zone: string, changed: boolean) =>
  `📅 Callback ${changed ? "moved" : "added to the calendar"}: ${who(c)}\n${callbackWhen(at, zone)}`;

export const callbackSoonText = (c: CallbackClient, at: string, zone: string) => {
  const mins = Math.max(1, Math.round((Date.parse(at) - Date.now()) / 60_000));
  return `⏰ Callback in ${mins} min: ${who(c)}\n${callbackWhen(at, zone)}`;
};

export const infoSentText = (c: CallbackClient, to: string, outcome: string) => `✉️ Info email ${outcome === "sent" ? "sent" : "logged (not sent)"}: ${who(c)}\nTo ${to}. They can book a call from it.`;

export const bookedText = (c: CallbackClient, startsAt: string, zone: string, minutes: number) =>
  `🗓️ Call booked online: ${who(c)}\n${callbackWhen(startsAt, zone)} · ${minutes} min · on your calendar`;

/** "⏰ Due at 2:00 PM: Call back about pricing" with the client line, when a task's reminder time comes. */
export const taskDueText = (c: CallbackClient, title: string, dueAt: string | null, zone: string) =>
  `⏰ ${dueAt ? `Due at ${DateTime.fromISO(dueAt).setZone(zone).toFormat("h:mm a ZZZZ")}` : "Due today"}: ${title}\n${who(c)}`;

/** The DM after a call is written up: what happened and the tasks it added. */
export const callNotesText = (c: CallbackClient, summary: string, tasks: { title: string; when: string }[]) =>
  [
    `📞 Call notes: ${who(c)}`,
    summary.split("\n").slice(0, 3).join("\n"),
    tasks.length ? `*Next steps added to Tasks* (I'll remind you when each is due):\n${tasks.map((t) => `• ${t.title} · ${t.when}`).join("\n")}` : "No next steps came up.",
  ].join("\n\n");
