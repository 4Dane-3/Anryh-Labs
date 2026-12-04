import "server-only";
import { DateTime } from "luxon";
import { sendSlackMessage } from "@/lib/slack";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { clientLabel } from "@/lib/crm/types";
import { appUrl } from "@/lib/crm/email";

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
  if (!crmSlackReady()) return false;
  const to = await slackRecipients(agencyId);
  if (!to.length) return false;
  const results = await Promise.allSettled(to.map((id) => sendSlackMessage(id, text)));
  const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  for (const f of failed) console.error("crm slack ping failed", f.reason);
  if (failed.length === to.length) throw failed[0].reason;
  return true;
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
