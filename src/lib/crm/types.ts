// The admin CRM's shapes, shared by server code and the /admin client components.

export const CLIENT_STATUSES = ["lead", "called", "contacted", "callback", "meeting", "client", "lost"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];
export const STATUS_LABEL: Record<ClientStatus, string> = {
  lead: "Lead",
  called: "Called",
  contacted: "Contacted",
  callback: "Callback",
  meeting: "Meeting set",
  client: "Client",
  lost: "Lost",
};

/** Which days a client can be cold called. Unset (null) means nobody has checked yet. */
export const AVAILABILITIES = ["any", "weekdays", "weekends", "saturday", "sunday"] as const;
export type Availability = (typeof AVAILABILITIES)[number];
export const AVAILABILITY_LABEL: Record<Availability, string> = {
  any: "Any day",
  weekdays: "Weekdays only",
  weekends: "Weekends",
  saturday: "Saturday only",
  sunday: "Sunday only",
};
/** ISO weekdays (1 = Monday … 7 = Sunday) each one covers. */
const AVAILABLE_DAYS: Record<Availability, readonly number[]> = { any: [1, 2, 3, 4, 5, 6, 7], weekdays: [1, 2, 3, 4, 5], weekends: [6, 7], saturday: [6], sunday: [7] };

export const isAvailability = (v: unknown): v is Availability => (AVAILABILITIES as readonly unknown[]).includes(v);

/** Whether they can be called on any of these ISO weekdays. Unset never matches. */
export const availableOn = (a: Availability | null | undefined, days: readonly number[]) => !!a && days.some((d) => AVAILABLE_DAYS[a].includes(d));

/** Reads a spreadsheet's wording ("Weekdays only", "Mon-Fri", "Sat & Sun", "7 days a week"); null when it isn't clear. */
export function parseAvailability(v: string | null | undefined): Availability | null {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/\b(any ?(day|time)?|all week|every ?day|daily|7 days|24\/7)\b/.test(s) || /\bmon(day)?s?\s*(-|–|to|through)\s*sun(day)?s?\b/.test(s)) return "any";
  const week = /\bweek ?days?\b/.test(s) || /\bmon(day)?s?\s*(-|–|to|through)\s*fri(day)?s?\b/.test(s);
  const sat = /\b(sat(urday)?s?|week ?ends?)\b/.test(s);
  const sun = /\b(sun(day)?s?|week ?ends?)\b/.test(s);
  // "Not weekends", "closed Sunday", or weekdays plus one weekend day don't fit one choice: leave it blank
  if (/\b(no|not|except|closed)\b/.test(s)) return null;
  if (week) return sat && sun ? "any" : sat || sun ? null : "weekdays";
  if (/\b(mon|tue|wed|thu|fri)/.test(s)) return null;
  return sat && sun ? "weekends" : sat ? "saturday" : sun ? "sunday" : null;
}

export const COLUMN_TYPES = ["text", "select", "checkbox", "date", "number"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];
export const OPTION_COLORS = ["neutral", "accent", "good", "bad"] as const;
export type OptionColor = (typeof OPTION_COLORS)[number];

export type CrmColumn = {
  id: string;
  label: string;
  type: ColumnType;
  options: { value: string; color: OptionColor }[];
  position: number;
};

export type CustomValue = string | number | boolean | null;

export type CrmClient = {
  id: string;
  agency_id?: string;
  name: string | null; // the contact person; optional when the client is a company
  email: string | null;
  phone: string | null;
  company: string | null;
  industry?: string | null; // Roofing, Hair transplant clinic… (migration 20261222000000)
  callback_at?: string | null; // when to call them back, while status is "callback" (migration 20261223000000)
  callback_reminded_at?: string | null; // the hour-before Slack reminder went out
  info_email_sent_at?: string | null; // the info email last went out (migration 20261224000000)
  reference?: string | null; // who referred us to them, e.g. "Sarah at the front desk" (migration 20261225000000)
  availability?: Availability | null; // which days to cold call them (migration 20270106000000)
  status: ClientStatus;
  custom: Record<string, CustomValue>; // keyed by CrmColumn.id
  source: "manual" | "csv";
  created_at: string;
  updated_at: string;
  unsubscribed_at?: string | null; // pressed Unsubscribe on a follow-up email (migration 20261206000000)
  email_token?: string; // the unsubscribe link's key
  // computed by the list query
  next_meeting?: { starts_at: string; status: MeetingStatus; outcome: MeetingOutcome | null } | null;
  followup?: { status: "active" | "paused"; cadence: "daily" | "every_2_days" | "twice_monthly" | "monthly"; next_send_at: string | null } | null;
};

export type CrmNote = { id: number; client_id: string; body: string; author: string; created_at: string };

export const MEETING_STATUSES = ["draft", "invited", "confirmed", "cancelled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export type CrmMeeting = {
  id: string;
  agency_id?: string;
  client_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  meeting_url: string | null;
  meeting_details: string | null;
  description: string | null;
  status: MeetingStatus;
  token: string;
  zoom_meeting_id: string | null;
  sequence: number;
  invited_at: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  cancelled_by: "staff" | "client" | null;
  reminder_sent_at: string | null;
  nudge_sent_at: string | null;
  hour_reminder_sent_at: string | null;
  outcome: MeetingOutcome | null;
  outcome_at: string | null;
  rebook_sent_at: string | null;
  reschedule_requested_at: string | null;
  created_at: string;
};

export const MEETING_OUTCOMES = ["showed", "no_show", "rescheduled"] as const;
export type MeetingOutcome = (typeof MEETING_OUTCOMES)[number];

/** After a meeting the client showed up to: what happens next. Each makes a task. */
export const NEXT_STEPS = { proposal: "Send proposal", follow_up: "Follow up", won: "Closed won", lost: "Closed lost" } as const;
export type NextStep = keyof typeof NEXT_STEPS;

/**
 * What staff see for a meeting, worked out from its status, time and outcome:
 * unconfirmed (invited) becomes "call to confirm" on the morning of the meeting (staff timezone), and once
 * it has started, an invited or confirmed meeting with no outcome needs one ("Mark what happened").
 */
export type MeetingPhase = "draft" | "unconfirmed" | "call" | "confirmed" | "cancelled" | "needs_outcome" | "showed" | "no_show" | "rescheduled";

export function meetingPhase(m: { status: MeetingStatus; starts_at: string; outcome?: MeetingOutcome | null }, now: number, staffZone: string): MeetingPhase {
  if (m.status === "cancelled") return "cancelled";
  if (m.outcome) return m.outcome;
  if (m.status === "draft") return "draft";
  const start = Date.parse(m.starts_at);
  if (start <= now) return "needs_outcome";
  if (m.status === "confirmed") return "confirmed";
  return sameDay(start, now, staffZone) ? "call" : "unconfirmed";
}

/** Same calendar day in that timezone. */
export function sameDay(a: number, b: number, zone: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  return f.format(a) === f.format(b);
}

/** yyyy-MM-dd for today (plus `days`) in that timezone. */
export function dayIn(zone: string, now: number, days = 0) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now + days * 86_400_000);
}

export type CrmTask = {
  id: string;
  client_id: string;
  meeting_id: string | null;
  title: string;
  due_on: string; // yyyy-MM-dd
  due_at?: string | null; // a time of day, when one was given (next steps from a call)
  call_id?: string | null; // added from a call's notes
  done_at: string | null;
  created_by: string | null;
  created_at: string;
};
export type DueTask = CrmTask & { client: ClientRef };

/** A client to call back, for the calendar. */
export type CalendarCallback = { id: string; name: string | null; company: string | null; phone: string | null; callback_at: string };

export type ClientRef = { id: string; name: string | null; company: string | null; email: string | null; phone?: string | null };
export type CalendarMeeting = CrmMeeting & { client: ClientRef };

/** What a client is called in lists and titles: the contact's name, or the company when there's no contact. */
export const clientLabel = (c: { name: string | null; company?: string | null }) => c.name?.trim() || c.company?.trim() || "Unnamed client";
/** How an email greets them: the contact's first name, or nothing personal for a company-only client. */
export const clientFirstName = (c: { name: string | null }) => {
  const parts = c.name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (!parts.length) return null;
  // "Dr. Glenn Charles" → "Dr. Charles"; "Mr. John Smith" → "John"
  if (/^dr\.?$/i.test(parts[0])) return parts.length > 1 ? `Dr. ${parts[parts.length - 1]}` : null;
  if (/^(mr|mrs|ms|miss|mx)\.?$/i.test(parts[0])) return parts[1] ?? null;
  return parts[0];
};

export type CrmSettings = {
  meeting_url: string | null;
  meeting_details: string | null;
  from_name: string;
  reply_to: string | null;
  timezone: string;
  default_minutes: number;
};

export const DEFAULT_SETTINGS: CrmSettings = {
  meeting_url: null,
  meeting_details: null,
  from_name: "Anryh Labs",
  reply_to: null,
  timezone: "America/Los_Angeles",
  default_minutes: 30,
};

/** The fields a CSV column can map to: a built-in field, an existing custom column, or skip. */
export type ImportRow = { name?: string; email?: string; phone?: string; company?: string; industry?: string; availability?: string; status?: string; note?: string; custom?: Record<string, CustomValue> };

/** The industries offered in the client form; any other text is kept as typed. */
export const INDUSTRIES = ["Roofing", "Hair transplant clinic", "Insurance", "Med spa", "Dental", "Home services", "Other"] as const;

/**
 * Tidies an industry from the form or a CSV so the same trade groups together: "roofer", "Roofing contractor"
 * → "Roofing"; "hair restoration", "FUE clinic" → "Hair transplant clinic". Anything else keeps its wording.
 */
export function normalizeIndustry(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!s) return null;
  const h = s.toLowerCase();
  if (/roof/.test(h)) return "Roofing";
  if (/(hair|fue|fut|transplant|follicul)/.test(h)) return "Hair transplant clinic";
  if (/insur/.test(h)) return "Insurance";
  if (/(med ?spa|medical spa|aesthetic)/.test(h)) return "Med spa";
  if (/(dental|dentist|orthodont)/.test(h)) return "Dental";
  const known = INDUSTRIES.find((i) => i.toLowerCase() === h);
  return known ?? s;
}

export type Result<T = undefined> = ({ ok: true; message?: string } & (T extends undefined ? object : { data: T })) | { ok: false; error: string };
