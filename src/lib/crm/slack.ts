import "server-only";
import { DateTime } from "luxon";
import { sendSlackMessage } from "@/lib/slack";
import { clientLabel } from "@/lib/crm/types";
import { appUrl } from "@/lib/crm/email";

/** Can the CRM ping staff in Slack? Production only, with a bot token and ANRYH_ALERT_SLACK_ID. */
export const staffSlackReady = () => process.env.NODE_ENV === "production" && !!process.env.ANRYH_ALERT_SLACK_ID && !!process.env.SLACK_BOT_TOKEN;

/** A Slack DM to Anryh Labs staff. Throws when Slack refuses, so a caller can retry. */
export async function tellStaff(text: string) {
  if (!staffSlackReady()) return false;
  await sendSlackMessage(process.env.ANRYH_ALERT_SLACK_ID!, text);
  return true;
}

type CallbackClient = { id: string; name: string | null; company: string | null; phone: string | null };

/** "Fri, Dec 4 at 3:00 PM PST" in the staff timezone. */
export const callbackWhen = (iso: string, zone: string) => DateTime.fromISO(iso).setZone(zone).toFormat("ccc, LLL d 'at' h:mm a ZZZZ");

/** The client line in a callback ping: company, contact, phone and a link to their page. */
function who(c: CallbackClient) {
  const title = c.company?.trim() || clientLabel(c);
  const contact = c.company?.trim() && c.name?.trim() ? ` (${c.name.trim()})` : "";
  return `*${title}*${contact}${c.phone ? ` · ${c.phone}` : ""} · <${appUrl()}/admin/clients/${c.id}|Open>`;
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
