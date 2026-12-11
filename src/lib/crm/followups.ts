import { DateTime } from "luxon";
import { clientFirstName } from "@/lib/crm/types";

// CRM follow-up emails: a check-in sequence staff start for a client. Pure (schedule and email content),
// shared by the server actions, the cron and the preview. Sending is in email.ts.

export const CADENCES = {
  daily: { label: "Daily", days: 1, months: 0 },
  every_2_days: { label: "Every 48 hours", days: 2, months: 0 },
  twice_monthly: { label: "Twice a month", days: 15, months: 0 },
  // No end: one a month until they unsubscribe or staff stop it (a prospect who went with someone else)
  monthly: { label: "Monthly retainer", days: 0, months: 1 },
} as const;
export type Cadence = keyof typeof CADENCES;
/** A cadence that runs until the client opts out or staff stop it, ignoring the email count. */
export const isOngoing = (c: Cadence) => c === "monthly";
export const isCadence = (v: unknown): v is Cadence => typeof v === "string" && v in CADENCES;

export type FollowUpStatus = "active" | "paused" | "stopped" | "finished";
export type CrmFollowUp = {
  client_id: string;
  cadence: Cadence;
  status: FollowUpStatus;
  stop_reason: string | null;
  max_emails: number;
  sent_count: number;
  next_send_at: string | null;
  last_sent_at: string | null;
  started_by: string | null;
  created_at: string;
};
export type CrmFollowUpEmail = { id: number; client_id: string; step: number; subject: string; to_email: string; outcome: "sent" | "logged" | "failed"; error: string | null; sent_at: string };

/** One of an agency's own follow-up emails. {first_name}, {company} and {agency} are filled in. */
export type FollowUpEmailDraft = { subject: string; heading: string; opening: string; process: boolean };
export const MAX_CUSTOM_EMAILS = 8;
export const EMAIL_PLACEHOLDERS = ["{first_name}", "{company}", "{agency}"] as const;

export type FollowUpCopy = {
  /** The agency's own emails, in order; empty = the built-in ones */
  emails?: FollowUpEmailDraft[];
  offer: string;
  process: string; // one step a line: "Title: what happens"
  ctaUrl: string | null;
  ctaLabel: string;
  postalAddress: string | null;
};

// Anryh Labs' own pitch, in line with the info email (info-email.ts): hair transplant clinics, Meta ads under
// the clinic's name, a steady flow of new ads for Andromeda, health ad rules, and a call back within a minute.
export const DEFAULT_OFFER = `Anryh Labs helps hair transplant clinics bring more of the right people to their consultation calendar from Facebook and Instagram, under the clinic's own name.

We build and test a steady flow of new ads for your clinic, stay inside Meta's health ad rules, and follow up with every new inquiry within a minute so it turns into a booked consultation.`;

export const DEFAULT_PROCESS = `Look at your numbers: a 15-minute call on how many consultations you see, where they come from, and what a new patient is worth
Launch: a steady flow of new image and video ads under your clinic's name
Stay compliant: every ad written within Meta's health ad rules
Learn and cut: ads that don't bring consultations are paused, and budget moves to the ones that do
Call within a minute: every new inquiry gets a call back right away
Book the consultation: interested patients land on your calendar`;

export const DEFAULT_CTA_LABEL = "Book a 15-minute call";

/** Emails go out at this local hour (the CRM's timezone), on weekdays. */
export const SEND_HOUR = 9;

/**
 * When the next email goes: `days` after `from` (by the cadence), at 9:00 in the CRM's timezone, moved
 * to Monday when it lands on a weekend.
 */
export function nextSendAt(from: Date | number, cadence: Cadence, zone: string): Date {
  let d = DateTime.fromMillis(+from, { zone }).plus({ days: CADENCES[cadence].days, months: CADENCES[cadence].months }).set({ hour: SEND_HOUR, minute: 0, second: 0, millisecond: 0 });
  while (d.weekday > 5) d = d.plus({ days: 1 });
  return d.toJSDate();
}

/** The first send when staff don't send one right away: the next weekday morning at 9:00. */
export function firstMorning(now: Date | number, zone: string): Date {
  let d = DateTime.fromMillis(+now, { zone }).set({ hour: SEND_HOUR, minute: 0, second: 0, millisecond: 0 });
  if (d.toMillis() <= +now) d = d.plus({ days: 1 });
  while (d.weekday > 5) d = d.plus({ days: 1 });
  return d.toJSDate();
}

/** Why a sequence can't (or shouldn't) send to this client right now, or null when it can. */
export function blockedReason(c: { email: string | null; status: string; unsubscribed_at?: string | null }, hasUpcomingMeeting = false, cadence?: Cadence): string | null {
  if (!c.email) return "No email address";
  if (c.unsubscribed_at) return "They unsubscribed";
  if (c.status === "client") return "They're a client now";
  // Someone who went with another company is exactly who the monthly retainer is for
  if (c.status === "lost" && !(cadence && isOngoing(cadence))) return "Marked lost (only the Monthly retainer can run)";
  // A meeting still ahead; once it's passed, follow-ups can run again
  if (hasUpcomingMeeting) return "They have a meeting coming up";
  return null;
}

// Each email in the sequence opens differently, so a daily cadence doesn't send the same thing twice.
// The first (right after the info email) is a short intro: who we are, no process. The rest carry the offer and
// the process; the last one asks whether to keep in touch.
type Opener = { subject: (co: string, from: string) => string; heading: string; lead: (first: string, from: string) => string; short?: boolean };
const STEPS: Opener[] = [
  {
    subject: (_co, from) => `A quick intro from ${from}`,
    heading: "Who we are",
    lead: (first: string) => `Hi ${first}, following up on my email with a short note on who we are. We work only with hair transplant clinics.`,
    short: true,
  },
  {
    subject: (co: string) => `How we'd fill ${co}'s consultation calendar`,
    heading: "How it works",
    lead: (first: string) => `Hi ${first}, following up with the step-by-step: from the first ad to a booked consultation.`,
  },
  {
    subject: () => "Why one or two ads stop working on Meta",
    heading: "Why fresh ads matter",
    lead: (first: string) =>
      `Hi ${first}, one thing we see at most clinics: Meta's ad system, Andromeda, now matches many different ads to many different people. A clinic running the same one or two ads for months gets shown to fewer of the right people, so we keep new ones coming.`,
  },
  {
    subject: () => "How fast does a new inquiry get a call back?",
    heading: "Speed to the first call",
    lead: (first: string) => `Hi ${first}, someone who asks about a hair transplant is usually comparing a few clinics, and the one that calls back first tends to get the consultation. That's why we follow up with every new inquiry within a minute.`,
  },
  {
    subject: (co: string) => `Still looking for more consultations at ${co}?`,
    heading: "Still a fit?",
    lead: (first: string) => `Hi ${first}, checking in. If more booked consultations would help in the next few months, a 15-minute look at your numbers is the easiest place to start.`,
  },
];
// The monthly retainer: a lighter "still here when you need us" note, rotating, never a last one
const MONTHLY: Opener[] = [
  {
    subject: (co: string) => `Your monthly check-in from us, ${co}`,
    heading: "Still here when you need us",
    lead: (first: string, from: string) => `Hi ${first}, a quick monthly note from ${from}. No pressure; here's what we do, in case it's useful now or down the road.`,
  },
  {
    subject: () => "Is your consultation calendar as full as you want it?",
    heading: "A quick monthly check",
    lead: (first: string) => `Hi ${first}, if your current ads aren't filling the consultation calendar the way you'd like, we're an easy switch, and a 15-minute look at your numbers costs nothing.`,
  },
  {
    subject: () => "Are your Meta ads still reaching new patients?",
    heading: "Fresh ads, more reach",
    lead: (first: string) => `Hi ${first}, ads that have run for months tend to reach fewer of the right people on Meta. If yours have slowed down, a steady flow of new ones usually fixes it.`,
  },
  {
    subject: (co: string) => `How are consultations going at ${co}?`,
    heading: "Checking in",
    lead: (first: string) => `Hi ${first}, hope the clinic's busy. If you ever want a second opinion on your ads or a backup plan for consultations, here's how we work.`,
  },
];
// Other agencies: openers with no claims of their own (no niche). Their offer and process, written in
// Clients → Follow-up email, carry the pitch. The ones above are Anryh Labs' hair clinic sequence.
const GENERIC_STEPS: Opener[] = [
  {
    subject: (_co, from) => `A quick intro from ${from}`,
    heading: "Who we are",
    lead: (first: string, from: string) => `Hi ${first}, a short note so you know who we are at ${from}.`,
    short: true,
  },
  {
    subject: () => "How we'd work together",
    heading: "How it works",
    lead: (first: string) => `Hi ${first}, following up with the short version of how we work, step by step.`,
  },
  {
    subject: (co: string) => `Still a fit for ${co}?`,
    heading: "Still a fit?",
    lead: (first: string) => `Hi ${first}, checking in. If the timing's right, here's where we'd start.`,
  },
];
const GENERIC_MONTHLY: Opener[] = [
  {
    subject: (co: string) => `Your monthly check-in from us, ${co}`,
    heading: "Still here when you need us",
    lead: (first: string, from: string) => `Hi ${first}, a quick monthly note from ${from}. No pressure; here's what we do, in case it's useful now or down the road.`,
  },
  {
    subject: (co: string) => `How are things going at ${co}?`,
    heading: "Checking in",
    lead: (first: string) => `Hi ${first}, hope things are going well. If you ever want a hand, here's how we work.`,
  },
];
const LAST: Opener = {
  subject: () => "Should I keep in touch?",
  heading: "One last check-in",
  lead: (first: string) => `Hi ${first}, I don't want to crowd your inbox, so this is my last note for now. If the timing's better later, just reply "later" and I'll reach back out.`,
};

/** The built-in emails as editable drafts, with placeholders: the starting point for an agency's own. */
export function builtInEmails(home: boolean): FollowUpEmailDraft[] {
  return (home ? STEPS : GENERIC_STEPS).map((s) => ({ subject: s.subject("{company}", "{agency}"), heading: s.heading, opening: s.lead("{first_name}", "{agency}"), process: !s.short }));
}

/** Whatever was saved or typed, trimmed to what the email can use; drops emails with no subject or opening. */
export function cleanEmails(raw: unknown): FollowUpEmailDraft[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
    .map((e) => ({
      subject: String(e.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 150),
      heading: String(e.heading ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
      opening: String(e.opening ?? "").trim().slice(0, 1500),
      process: e.process !== false,
    }))
    .filter((e) => e.subject && e.opening)
    .slice(0, MAX_CUSTOM_EMAILS);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const nl2br = (s: string) => esc(s).replace(/\r?\n/g, "<br />");
const INK = "#0f172a";
const BODY = "#334155";
const MUTED = "#64748b";
const LINE = "#e2e8f0";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function processSteps(process: string) {
  return process
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[-•*\d.)\s]+/, ""))
    .filter(Boolean)
    .slice(0, 10)
    .map((l) => {
      const i = l.indexOf(":");
      return i > 0 && i < 60 ? { title: l.slice(0, i).trim(), body: l.slice(i + 1).trim() } : { title: l, body: "" };
    });
}

/**
 * Follow-up email number `step` (1-based) of `total`. The last one in the sequence is the "keep in touch?"
 * note; the others rotate through the openers above.
 */
export function followUpEmail(input: {
  step: number;
  total: number;
  cadence?: Cadence;
  from: string;
  client: { name: string | null; company: string | null };
  copy: FollowUpCopy;
  /** Anryh Labs' own sequence (its hair clinic openers); every other agency gets the neutral one */
  home: boolean;
  unsubscribeUrl: string;
  /** Who signs it: the person who started the follow-ups (their name in the CRM). None = no sign-off. */
  sender?: string | null;
}) {
  const { step, total, from, copy } = input;
  const sender = input.sender?.trim() || null;
  const first = clientFirstName(input.client) ?? "there";
  const co = input.client.company?.trim() || "your team";
  const fill = (t: string) => t.replace(/\{first_name\}/g, first).replace(/\{company\}/g, co).replace(/\{agency\}/g, from);
  // The agency's own emails, when it wrote them, in place of the built-in openers
  const own = cleanEmails(copy.emails);
  const openers: Opener[] = own.length ? own.map((d) => ({ subject: () => fill(d.subject), heading: fill(d.heading || d.subject), lead: () => fill(d.opening), short: !d.process })) : input.home ? STEPS : GENERIC_STEPS;
  const monthlies = input.home ? MONTHLY : GENERIC_MONTHLY;
  const s = input.cadence && isOngoing(input.cadence) ? monthlies[(step - 1) % monthlies.length] : step >= total && total > 1 ? LAST : openers[(step - 1) % openers.length];
  const subject = s.subject(co, from);
  const lead = s.lead(first, from);
  // The intro right after the info email just says who we are; the process comes in the next ones
  const steps = s.short ? [] : processSteps(copy.process);
  const offerParas = copy.offer.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const monthly = !!input.cadence && isOngoing(input.cadence);
  const ask = monthly ? "Whenever the timing's right, we'd love to talk." : "Would it make sense to talk this week?";
  const replyLine = copy.ctaUrl ? `Or just reply to this email with a good time.` : `Just reply to this email and we'll find a time.`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light only" />
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(offerParas[0]?.slice(0, 140) ?? lead)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:16px;">
        <tr>
          <td style="padding:28px 28px 0;">
            <div style="font:600 14px/1 ${FONT};color:${MUTED};">${esc(from)}</div>
            <h1 style="margin:14px 0 0;font:700 26px/1.2 ${FONT};color:${INK};letter-spacing:-0.02em;">${esc(s.heading)}</h1>
            <p style="margin:12px 0 0;font:400 16px/1.6 ${FONT};color:${BODY};">${esc(lead)}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:22px 28px 0;">
            <div style="font:600 12px/1 ${FONT};color:${MUTED};text-transform:uppercase;letter-spacing:0.06em;">What we do</div>
            ${offerParas.map((p, i) => `<p style="margin:${i ? 12 : 10}px 0 0;font:${/guarantee/i.test(p) ? 600 : 400} 15px/1.6 ${FONT};color:${/guarantee/i.test(p) ? INK : BODY};">${nl2br(p)}</p>`).join("")}
          </td>
        </tr>
        ${
          steps.length
            ? `<tr>
          <td style="padding:22px 28px 0;">
            <div style="font:600 12px/1 ${FONT};color:${MUTED};text-transform:uppercase;letter-spacing:0.06em;margin-bottom:10px;">How it works</div>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${LINE};border-radius:12px;">
              ${steps
                .map(
                  (st, i) => `<tr>
                <td width="40" valign="top" style="padding:14px 0 14px 16px;${i < steps.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}">
                  <div style="width:24px;height:24px;border-radius:999px;background:${INK};color:#ffffff;font:700 12px/24px ${FONT};text-align:center;">${i + 1}</div>
                </td>
                <td style="padding:14px 16px 14px 8px;${i < steps.length - 1 ? `border-bottom:1px solid ${LINE};` : ""}">
                  <div style="font:600 15px/1.35 ${FONT};color:${INK};">${esc(st.title)}</div>
                  ${st.body ? `<div style="margin-top:3px;font:400 14px/1.5 ${FONT};color:${BODY};">${esc(st.body)}</div>` : ""}
                </td>
              </tr>`,
                )
                .join("")}
            </table>
          </td>
        </tr>`
            : ""
        }
        <tr>
          <td style="padding:24px 28px 0;">
            <p style="margin:0 0 16px;font:400 15px/1.6 ${FONT};color:${BODY};">${esc(ask)}</p>
            ${copy.ctaUrl ? `<a href="${esc(copy.ctaUrl)}" style="display:inline-block;padding:14px 26px;border-radius:999px;font:600 15px/1 ${FONT};text-decoration:none;background:${INK};color:#ffffff;">${esc(copy.ctaLabel)}</a>` : ""}
            <p style="margin:14px 0 0;font:400 14px/1.55 ${FONT};color:${MUTED};">${esc(replyLine)}</p>
            ${sender ? `<p style="margin:18px 0 0;font:400 15px/1.6 ${FONT};color:${BODY};">Best,<br />${esc(sender)}</p>` : ""}
          </td>
        </tr>
        <tr>
          <td style="padding:26px 28px 28px;">
            <div style="border-top:1px solid ${LINE};padding-top:18px;font:400 12px/1.6 ${FONT};color:#94a3b8;">
              You&rsquo;re getting this because you&rsquo;ve been in touch with ${esc(from)}${monthly ? ", once a month" : ""}. <a href="${esc(input.unsubscribeUrl)}" style="color:#94a3b8;">Unsubscribe</a>${copy.postalAddress ? `<br />${esc(copy.postalAddress)}` : ""}
            </div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const text = [
    s.heading,
    "",
    lead,
    "",
    "WHAT WE DO",
    ...offerParas.flatMap((p) => [p, ""]),
    steps.length ? "HOW IT WORKS" : "",
    ...steps.map((st, i) => `${i + 1}. ${st.title}${st.body ? `: ${st.body}` : ""}`),
    "",
    ask,
    copy.ctaUrl ? `${copy.ctaLabel}: ${copy.ctaUrl}` : "",
    replyLine,
    "",
    sender ? `Best,\n${sender}` : "",
    "",
    "--",
    `Unsubscribe: ${input.unsubscribeUrl}`,
    copy.postalAddress ?? "",
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");

  return { subject, html, text };
}
