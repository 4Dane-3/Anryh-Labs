import { DateTime } from "luxon";
import { openWith, plainEmail } from "@/lib/crm/plain-email";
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
export type FollowUpEmailDraft = { subject: string; opening: string; process: boolean };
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
type Opener = { subject: (co: string, from: string) => string; lead: (first: string, from: string) => string; short?: boolean };
const STEPS: Opener[] = [
  {
    subject: (_co, from) => `A quick intro from ${from}`,
    lead: (first: string) => `Hi ${first}, following up on my email with a short note on who we are. We work only with hair transplant clinics.`,
    short: true,
  },
  {
    subject: (co: string) => `How we'd fill ${co}'s consultation calendar`,
    lead: (first: string) => `Hi ${first}, following up with the step-by-step: from the first ad to a booked consultation.`,
  },
  {
    subject: () => "Why one or two ads stop working on Meta",
    lead: (first: string) =>
      `Hi ${first}, one thing we see at most clinics: Meta's ad system, Andromeda, now matches many different ads to many different people. A clinic running the same one or two ads for months gets shown to fewer of the right people, so we keep new ones coming.`,
  },
  {
    subject: () => "How fast does a new inquiry get a call back?",
    lead: (first: string) => `Hi ${first}, someone who asks about a hair transplant is usually comparing a few clinics, and the one that calls back first tends to get the consultation. That's why we follow up with every new inquiry within a minute.`,
  },
  {
    subject: (co: string) => `Still looking for more consultations at ${co}?`,
    lead: (first: string) => `Hi ${first}, checking in. If more booked consultations would help in the next few months, a 15-minute look at your numbers is the easiest place to start.`,
  },
];
// The monthly retainer: a lighter "still here when you need us" note, rotating, never a last one
const MONTHLY: Opener[] = [
  {
    subject: (co: string) => `Your monthly check-in from us, ${co}`,
    lead: (first: string, from: string) => `Hi ${first}, a quick monthly note from ${from}. No pressure; here's what we do, in case it's useful now or down the road.`,
  },
  {
    subject: () => "Is your consultation calendar as full as you want it?",
    lead: (first: string) => `Hi ${first}, if your current ads aren't filling the consultation calendar the way you'd like, we're an easy switch, and a 15-minute look at your numbers costs nothing.`,
  },
  {
    subject: () => "Are your Meta ads still reaching new patients?",
    lead: (first: string) => `Hi ${first}, ads that have run for months tend to reach fewer of the right people on Meta. If yours have slowed down, a steady flow of new ones usually fixes it.`,
  },
  {
    subject: (co: string) => `How are consultations going at ${co}?`,
    lead: (first: string) => `Hi ${first}, hope the clinic's busy. If you ever want a second opinion on your ads or a backup plan for consultations, here's how we work.`,
  },
];
// Other agencies: openers with no claims of their own (no niche). Their offer and process, written in
// Clients → Follow-up email, carry the pitch. The ones above are Anryh Labs' hair clinic sequence.
const GENERIC_STEPS: Opener[] = [
  {
    subject: (_co, from) => `A quick intro from ${from}`,
    lead: (first: string, from: string) => `Hi ${first}, a short note so you know who we are at ${from}.`,
    short: true,
  },
  {
    subject: () => "How we'd work together",
    lead: (first: string) => `Hi ${first}, following up with the short version of how we work, step by step.`,
  },
  {
    subject: (co: string) => `Still a fit for ${co}?`,
    lead: (first: string) => `Hi ${first}, checking in. If the timing's right, here's where we'd start.`,
  },
];
const GENERIC_MONTHLY: Opener[] = [
  {
    subject: (co: string) => `Your monthly check-in from us, ${co}`,
    lead: (first: string, from: string) => `Hi ${first}, a quick monthly note from ${from}. No pressure; here's what we do, in case it's useful now or down the road.`,
  },
  {
    subject: (co: string) => `How are things going at ${co}?`,
    lead: (first: string) => `Hi ${first}, hope things are going well. If you ever want a hand, here's how we work.`,
  },
];
const LAST: Opener = {
  subject: () => "Should I keep in touch?",
  lead: (first: string) => `Hi ${first}, I don't want to crowd your inbox, so this is my last note for now. If the timing's better later, just reply "later" and I'll reach back out.`,
};

/** The built-in emails as editable drafts, with placeholders: the starting point for an agency's own. */
export function builtInEmails(home: boolean): FollowUpEmailDraft[] {
  return (home ? STEPS : GENERIC_STEPS).map((s) => ({ subject: s.subject("{company}", "{agency}"), opening: s.lead("{first_name}", "{agency}"), process: !s.short }));
}

/** Whatever was saved or typed, trimmed to what the email can use; drops emails with no subject or opening. */
export function cleanEmails(raw: unknown): FollowUpEmailDraft[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
    .map((e) => ({
      subject: String(e.subject ?? "").replace(/\s+/g, " ").trim().slice(0, 150),
      opening: String(e.opening ?? "").trim().slice(0, 1500),
      process: e.process !== false,
    }))
    .filter((e) => e.subject && e.opening)
    .slice(0, MAX_CUSTOM_EMAILS);
}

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
  const openers: Opener[] = own.length ? own.map((d) => ({ subject: () => fill(d.subject), lead: () => fill(d.opening), short: !d.process })) : input.home ? STEPS : GENERIC_STEPS;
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

  return plainEmail({
    subject,
    blocks: [
      ...openWith(first, lead),
      ...offerParas.map((p) => ({ p })),
      ...(steps.length ? [{ p: "Here's how it works:" }, { list: steps.map((st) => (st.body ? `${st.title}: ${st.body}` : st.title)), ordered: true }] : []),
      { p: ask },
      ...(copy.ctaUrl ? [{ link: copy.ctaLabel, url: copy.ctaUrl }] : []),
      { p: replyLine },
      ...(sender ? [{ p: `Best,\n${sender}` }] : []),
    ],
    footer: [
      `You're getting this because you've been in touch with ${from}${monthly ? ", once a month" : ""}. `,
      { link: "Unsubscribe", url: input.unsubscribeUrl },
      ...(copy.postalAddress ? [`\n${copy.postalAddress}`] : []),
    ],
  });
}
