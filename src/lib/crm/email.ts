import "server-only";
import type { CrmMeeting, CrmSettings } from "@/lib/crm/types";
import { inviteEmail, type InviteKind } from "@/lib/crm/invite-email";
import { meetingIcs } from "@/lib/crm/ics";
import { senderFor } from "@/lib/crm/email-sending";
import { addressFor } from "@/lib/crm/email-from";

// Sends the CRM's emails with Resend: Anryh Labs through ours (RESEND_API_KEY, BOOKING_EMAIL_FROM), every
// other agency through its own Resend account and domain (email-sending.ts). Each kind of email comes from the
// agency's professional address (replies come back) or its no-reply address (email-from.ts), and every real
// send BCCs the agency's own inbox.
//
// Outside production nothing reaches a real client: the email is logged to the server console instead,
// or, when CRM_EMAIL_TEST_TO is set, sent to that address. Set CRM_EMAIL_LIVE=1 to send for real in dev.

export const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
export const confirmUrl = (token: string) => `${appUrl()}/meet/${token}`;

export type SendOutcome = { sent: true; to: string } | { logged: true; reason: string } | { skipped: true; reason: string };

export async function sendMeetingEmail(input: {
  kind: InviteKind;
  meeting: CrmMeeting;
  client: { name: string | null; email: string };
  settings: CrmSettings;
}): Promise<SendOutcome> {
  const { meeting, client, settings, kind } = input;
  const email = inviteEmail({ kind, from: settings.from_name, client, meeting, confirmUrl: confirmUrl(meeting.token) });
  // The calendar file goes with the emails about a meeting that's still ahead; the rebook email is about a
  // missed one, so it has none
  const ics = kind === "rebook" ? null : meetingIcs(meeting, { name: settings.from_name, email: settings.reply_to }, kind === "cancel" ? "CANCEL" : "PUBLISH");

  const via = await senderFor(meeting.agency_id);
  if (!via.ok) return { skipped: true, reason: via.reason };
  const live = process.env.NODE_ENV === "production" || process.env.CRM_EMAIL_LIVE === "1";
  const testTo = process.env.CRM_EMAIL_TEST_TO?.trim();
  if (!live && !testTo) {
    console.info(`[crm email: logged, not sent] ${kind} → ${client.email}\n  Subject: ${email.subject}\n  Confirm link: ${confirmUrl(meeting.token)}\n${email.text.replace(/^/gm, "  | ")}`);
    return { logged: true, reason: "Dev: the email was logged to the server console, not sent. Set CRM_EMAIL_TEST_TO to send it to yourself." };
  }
  const to = live ? client.email : testTo!;
  const addr = addressFor(via.sender, "meetings", settings.reply_to);

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${via.sender.apiKey}`,
      // A retried request never sends the same email twice
      "Idempotency-Key": `crm-${kind}/${meeting.id}/${meeting.sequence}/${Date.parse(meeting.starts_at)}`,
    },
    body: JSON.stringify({
      from: `${settings.from_name.replace(/[<>"]/g, "")} <${addr.from}>`,
      to: [to],
      ...(addr.replyTo ? { reply_to: addr.replyTo } : {}),
      ...copyFor(addr.copyTo, to, live),
      subject: live ? email.subject : `[test → ${client.email}] ${email.subject}`,
      html: email.html,
      text: email.text,
      ...(ics ? { attachments: [{ filename: kind === "cancel" ? "cancelled.ics" : "invite.ics", content: Buffer.from(ics).toString("base64"), content_type: "text/calendar" }] } : {}),
      headers: { "X-Entity-Ref-ID": `${meeting.id}-${kind}` },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { sent: true, to };
}

export const unsubscribeUrl = (token: string) => `${appUrl()}/unsubscribe/${token}`;

/** The From name: "Dane Martinez at Anryh Labs" when a person sends it, else just the agency. */
export const fromDisplay = (agencyName: string, sender?: string | null) => {
  const s = sender?.trim();
  return (s && s.toLowerCase() !== agencyName.trim().toLowerCase() ? `${s} at ${agencyName}` : agencyName).replace(/[<>"]/g, "");
};

/**
 * A hidden copy of every CRM email (info email, follow-ups, meeting invites and reminders) for the agency: it goes
 * out through Resend, not Gmail, so it lands in the inbox, not the Sent folder. Sent to the inbox replies go to
 * (Anryh Labs: dane@anryhlabs.com), only on real sends, and never to the client themselves. A Gmail filter (from and delivered to that address) can label these.
 */
export const copyFor = (replyTo: string | null | undefined, to: string, live: boolean) => {
  const r = replyTo?.trim().toLowerCase();
  return live && r && r !== to.trim().toLowerCase() ? { bcc: [r] } : {};
};

/**
 * A follow-up email (offer and process recap). Same rules as the meeting emails: logged in dev unless
 * CRM_EMAIL_TEST_TO or CRM_EMAIL_LIVE=1. Carries one-click unsubscribe headers.
 */
export async function sendFollowUpEmail(input: {
  agencyId: string;
  clientId: string;
  step: number;
  to: string;
  token: string;
  email: { subject: string; html: string; text: string };
  settings: CrmSettings;
  /** The person it's from (their name in the CRM), for the From line */
  sender?: string | null;
}): Promise<SendOutcome> {
  const { email, settings } = input;
  const via = await senderFor(input.agencyId);
  if (!via.ok) return { skipped: true, reason: via.reason };
  const live = process.env.NODE_ENV === "production" || process.env.CRM_EMAIL_LIVE === "1";
  const testTo = process.env.CRM_EMAIL_TEST_TO?.trim();
  if (!live && !testTo) {
    console.info(`[crm follow-up: logged, not sent] #${input.step} → ${input.to}\n  Subject: ${email.subject}\n${email.text.replace(/^/gm, "  | ")}`);
    return { logged: true, reason: "Dev: the email was logged to the server console, not sent. Set CRM_EMAIL_TEST_TO to send it to yourself." };
  }
  const to = live ? input.to : testTo!;
  const unsub = `${appUrl()}/api/crm/unsubscribe?t=${input.token}`;
  const addr = addressFor(via.sender, "followups", settings.reply_to);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${via.sender.apiKey}`,
      "Idempotency-Key": `crm-followup/${input.clientId}/${input.step}`,
    },
    body: JSON.stringify({
      from: `${fromDisplay(settings.from_name, input.sender)} <${addr.from}>`,
      to: [to],
      ...copyFor(addr.copyTo, to, live),
      ...(addr.replyTo ? { reply_to: addr.replyTo } : {}),
      subject: live ? email.subject : `[test → ${input.to}] ${email.subject}`,
      html: email.html,
      text: email.text,
      headers: { "X-Entity-Ref-ID": `${input.clientId}-followup-${input.step}`, "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { sent: true, to };
}

/**
 * The info email, from the agency's address (Anryh Labs: Dane's inbox), replies to its reply-to. Same rules as the other CRM emails: logged
 * in dev unless CRM_EMAIL_TEST_TO or CRM_EMAIL_LIVE=1. Carries one-click unsubscribe headers.
 */
export async function sendInfoEmail(input: { agencyId: string; clientId: string; to: string; token: string; email: { subject: string; html: string; text: string }; settings: CrmSettings; sender?: string | null }): Promise<SendOutcome> {
  const { email, settings } = input;
  const via = await senderFor(input.agencyId);
  if (!via.ok) return { skipped: true, reason: via.reason };
  const live = process.env.NODE_ENV === "production" || process.env.CRM_EMAIL_LIVE === "1";
  const testTo = process.env.CRM_EMAIL_TEST_TO?.trim();
  if (!live && !testTo) {
    console.info(`[crm info email: logged, not sent] → ${input.to}\n  From: ${fromDisplay(settings.from_name, input.sender)} <${addressFor(via.sender, "info", settings.reply_to).from}>\n  Subject: ${email.subject}\n${email.text.replace(/^/gm, "  | ")}`);
    return { logged: true, reason: "Dev: the email was logged to the server console, not sent. Set CRM_EMAIL_TEST_TO to send it to yourself." };
  }
  const to = live ? input.to : testTo!;
  const addr = addressFor(via.sender, "info", settings.reply_to);
  const unsub = `${appUrl()}/api/crm/unsubscribe?t=${input.token}`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${via.sender.apiKey}`,
      // One send per client per minute, so a double click doesn't send twice
      "Idempotency-Key": `crm-info/${input.clientId}/${Math.floor(Date.now() / 60_000)}`,
    },
    body: JSON.stringify({
      from: `${fromDisplay(settings.from_name, input.sender)} <${addr.from}>`,
      to: [to],
      ...copyFor(addr.copyTo, to, live),
      ...(addr.replyTo ? { reply_to: addr.replyTo } : {}),
      subject: live ? email.subject : `[test → ${input.to}] ${email.subject}`,
      html: email.html,
      text: email.text,
      headers: { "X-Entity-Ref-ID": `${input.clientId}-info-${Date.now()}`, "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { sent: true, to };
}

export function describeOutcome(o: SendOutcome, verb = "Invite") {
  if ("sent" in o) return `${verb} emailed to ${o.to}.`;
  return o.reason;
}
