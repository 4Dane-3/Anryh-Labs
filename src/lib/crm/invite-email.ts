import { DateTime } from "luxon";
import { openWith, plainEmail, type PlainBlock } from "@/lib/crm/plain-email";
import { meetingPhone } from "@/lib/crm/phone-meeting";
import { clientFirstName } from "@/lib/crm/types";

// The CRM's emails to a client: the meeting invite (with a confirm link), a nudge when it sits
// unconfirmed, the reminder the day before and the hour before, the cancellation, and the rebook email
// after a no-show. Pure: subject, HTML and text; email.ts sends them.

export type InviteKind = "invite" | "update" | "reminder" | "cancel" | "nudge" | "hour" | "rebook";

export type InviteInput = {
  kind: InviteKind;
  from: string; // the name it goes out under
  client: { name: string | null };
  meeting: { title: string; starts_at: string; ends_at: string; timezone: string; meeting_url: string | null; meeting_details: string | null; description: string | null; status: string };
  confirmUrl: string;
};

export function whenText(m: { starts_at: string; ends_at: string; timezone: string }) {
  const start = DateTime.fromISO(m.starts_at).setZone(m.timezone);
  const end = DateTime.fromISO(m.ends_at).setZone(m.timezone);
  return { day: start.toFormat("cccc, LLLL d"), time: `${start.toFormat("h:mm")}–${end.toFormat("h:mm a")} ${start.toFormat("ZZZZ")}`, short: `${start.toFormat("ccc, LLL d")} at ${start.toFormat("h:mm a ZZZZ")}` };
}

export function inviteEmail(input: InviteInput) {
  const { meeting: m, kind } = input;
  const first = clientFirstName(input.client) ?? "there";
  const w = whenText(m);
  const confirmed = m.status === "confirmed";
  const phone = meetingPhone(m.meeting_url); // we call them, so there's nothing to join
  const meeting = phone ? "call" : "meeting";
  const startTime = DateTime.fromISO(m.starts_at).setZone(m.timezone).toFormat("h:mm a");
  const when = `${m.title} · ${w.short}`;
  const subject = {
    invite: confirmed ? `Booked: ${when}` : `${when} · please confirm`,
    update: `Updated: ${when}`,
    reminder: `Reminder: ${when}`,
    nudge: `Did this reach you? ${when}`,
    hour: `Starting at ${startTime}: ${m.title}`,
    cancel: `Cancelled: ${when}`,
    rebook: "Sorry we missed each other: let's find another time",
  }[kind];

  const lead = {
    invite: confirmed ? `Hi ${first}, thanks for booking a time with ${input.from}. You're all set; the calendar invite is attached.` : `Hi ${first}, ${input.from} would like to ${phone ? "set up a call" : "meet"} with you. Please confirm below to lock in the time.`,
    update: `Hi ${first}, the details of your ${meeting} with ${input.from} have changed. Here's the latest.${confirmed ? "" : " Please confirm it still works for you."}`,
    reminder: confirmed
      ? `Hi ${first}, a reminder about your ${meeting} with ${input.from}.`
      : `Hi ${first}, your ${meeting} with ${input.from} is coming up. Please confirm below so we know ${phone ? "you'll be free" : "you'll be there"}.`,
    nudge: `Hi ${first}, just checking this reached you. Please confirm below so ${input.from} knows ${w.day} at ${startTime} still works for you.`,
    hour: phone ? `Hi ${first}, ${input.from} will call you at ${startTime}. Bad time? Just reply to this email.` : `Hi ${first}, here's the link for your meeting with ${input.from}. Running late? Just reply to this email.`,
    cancel: `Hi ${first}, ${input.from} cancelled the ${meeting} below. Reply to this email if you'd like to find another time.`,
    rebook: `Hi ${first}, we were set to ${phone ? "talk" : "meet"} ${w.short}. No worries, it happens. Ask for another time and ${input.from} will reach out to set it up.`,
  }[kind];
  // Past the meeting (hour reminder, rebook) there's nothing to confirm; the other emails ask until they do
  const showConfirm = (kind === "invite" || kind === "update" || kind === "reminder" || kind === "nudge") && !confirmed;
  const past = kind === "rebook";
  const details = kind !== "cancel" && !past;

  const blocks: PlainBlock[] = [
    ...openWith(first, lead),
    { p: [m.title, `When: ${w.day}, ${w.time}`, details && m.meeting_url ? (phone ? `Phone call: we'll call you at ${phone}` : `Join: ${m.meeting_url}`) : "", details && m.meeting_details ? m.meeting_details : ""].filter(Boolean).join("\n") },
    ...(details && m.description && kind !== "hour" ? [{ p: m.description }] : []),
    ...(showConfirm
      ? [{ link: phone ? "Confirm the call" : "Confirm I'll be there", url: input.confirmUrl }, { p: "Can't make it? Use the same link or reply to this email. The calendar invite is attached." }]
      : kind === "rebook"
        ? [{ link: "Ask for another time", url: input.confirmUrl }, { p: "Or just reply to this email with a few times that suit you." }]
        : kind === "cancel" || kind === "hour"
          ? []
          : [{ p: "Need to change it? Reply to this email." }]),
    { p: `Best,\n${input.from}` },
  ];
  return plainEmail({ subject, blocks });
}
