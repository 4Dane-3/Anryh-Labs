import "server-only";
import { DateTime } from "luxon";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { DEFAULT_BOOKING, type BookingSettings, type Busy } from "@/lib/crm/booking";
import { DEFAULT_INFO_BODY, DEFAULT_INFO_SUBJECT, DEFAULT_REFERRAL_BODY, DEFAULT_REFERRAL_SUBJECT } from "@/lib/crm/info-email";
import { cleanEmails, DEFAULT_CTA_LABEL, DEFAULT_OFFER, DEFAULT_PROCESS, type CrmFollowUp, type CrmFollowUpEmail, type FollowUpCopy } from "@/lib/crm/followups";
import { dayIn, DEFAULT_SETTINGS, type CalendarMeeting, type CalendarCallback, type CrmTask, type DueTask, type ClientRef, type CrmClient, type CrmColumn, type CrmMeeting, type CrmNote, type CrmSettings } from "@/lib/crm/types";

// Reads for the CRM, always for one agency. Callers have checked the user belongs to it (getCrm), or found the
// agency from a client or meeting token (public booking/confirm pages, cron). These use the service role.

/** True when the error means the CRM migration hasn't been run yet. */
export const missingTable = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /crm_\w+/.test(e.message ?? "") && /does not exist|schema cache/.test(e.message ?? ""));

export async function getSettings(agencyId: string): Promise<CrmSettings> {
  const [{ data }, { data: agency }] = await Promise.all([
    supabaseAdmin.from("crm_settings").select("meeting_url, meeting_details, from_name, reply_to, timezone, default_minutes").eq("agency_id", agencyId).maybeSingle(),
    supabaseAdmin.from("crm_agencies").select("name").eq("id", agencyId).maybeSingle(),
  ]);
  // A new agency has no settings row yet: it goes out under the agency's name
  return { ...DEFAULT_SETTINGS, ...(agency?.name ? { from_name: agency.name } : {}), ...(data ?? {}) };
}

/** What the follow-up emails say. Read on its own so the meeting settings still load before the migration runs. */
export async function getFollowUpCopy(agencyId: string): Promise<FollowUpCopy & { ready: boolean; custom: boolean }> {
  const cols = "followup_offer, followup_process, followup_cta_url, followup_cta_label, postal_address";
  const read = (sel: string) => supabaseAdmin.from("crm_settings").select(sel).eq("agency_id", agencyId).maybeSingle<Record<string, string | null> & { followup_emails?: unknown }>();
  let { data, error } = await read(`${cols}, followup_emails`);
  // Before migration 20270105000000: no custom emails yet
  if (error && /followup_emails/.test(error.message)) ({ data, error } = await read(cols));
  return {
    emails: cleanEmails(data?.followup_emails),
    ready: !error,
    // The agency wrote its own (the built-in copy is Anryh Labs')
    custom: !!data?.followup_offer?.trim(),
    offer: data?.followup_offer?.trim() || DEFAULT_OFFER,
    process: data?.followup_process?.trim() || DEFAULT_PROCESS,
    ctaUrl: data?.followup_cta_url?.trim() || null,
    ctaLabel: data?.followup_cta_label?.trim() || DEFAULT_CTA_LABEL,
    postalAddress: data?.postal_address?.trim() || null,
  };
}

export type InfoEmailSettings = {
  ready: boolean;
  /** The agency saved its own info email (the built-in one is Anryh Labs') */
  custom: boolean;
  subject: string;
  body: string;
  /** The version for someone we were referred to; ready is false until migration 20261225000000 runs. */
  referral: { ready: boolean; custom: boolean; subject: string; body: string };
  booking: BookingSettings;
};

/** The info email's subject and body, and the booking page's hours. Defaults before the migration (ready: false). */
export async function getInfoEmailSettings(agencyId: string): Promise<InfoEmailSettings> {
  const [settings, { data, error }, ref] = await Promise.all([
    getSettings(agencyId),
    supabaseAdmin.from("crm_settings").select("info_subject, info_body, booking_minutes, booking_days, booking_start, booking_end, booking_notice_hours, booking_days_ahead").eq("agency_id", agencyId).maybeSingle(),
    supabaseAdmin.from("crm_settings").select("info_ref_subject, info_ref_body").eq("agency_id", agencyId).maybeSingle(),
  ]);
  return {
    ready: !error,
    custom: !!data?.info_body?.trim(),
    subject: data?.info_subject?.trim() || DEFAULT_INFO_SUBJECT,
    body: data?.info_body?.trim() || DEFAULT_INFO_BODY,
    referral: {
      ready: !ref.error,
      custom: !!ref.data?.info_ref_body?.trim(),
      subject: ref.data?.info_ref_subject?.trim() || DEFAULT_REFERRAL_SUBJECT,
      body: ref.data?.info_ref_body?.trim() || DEFAULT_REFERRAL_BODY,
    },
    booking: {
      minutes: data?.booking_minutes ?? DEFAULT_BOOKING.minutes,
      days: data?.booking_days?.length ? data.booking_days : DEFAULT_BOOKING.days,
      start: data?.booking_start ?? DEFAULT_BOOKING.start,
      end: data?.booking_end ?? DEFAULT_BOOKING.end,
      noticeHours: data?.booking_notice_hours ?? DEFAULT_BOOKING.noticeHours,
      daysAhead: data?.booking_days_ahead ?? DEFAULT_BOOKING.daysAhead,
      timezone: settings.timezone,
    },
  };
}

/** What's already on the calendar between two times: meetings that aren't cancelled, and callbacks (15 minutes each). */
export async function getBusy(agencyId: string, fromIso: string, toIso: string): Promise<Busy[]> {
  const [m, c] = await Promise.all([
    supabaseAdmin.from("crm_meetings").select("starts_at, ends_at").eq("agency_id", agencyId).neq("status", "cancelled").lt("starts_at", toIso).gt("ends_at", fromIso),
    supabaseAdmin.from("crm_clients").select("callback_at").eq("agency_id", agencyId).eq("status", "callback").gte("callback_at", new Date(Date.parse(fromIso) - 15 * 60_000).toISOString()).lt("callback_at", toIso),
  ]);
  return [
    ...(m.data ?? []).map((r) => ({ start: Date.parse(r.starts_at), end: Date.parse(r.ends_at) })),
    ...(c.data ?? []).filter((r) => r.callback_at).map((r) => ({ start: Date.parse(r.callback_at!), end: Date.parse(r.callback_at!) + 15 * 60_000 })),
  ];
}

/** Whether this is Anryh Labs' own agency (the one Slack alerts and Zoom are for). */
export async function isHomeAgency(agencyId: string) {
  const { data } = await supabaseAdmin.from("crm_agencies").select("is_home").eq("id", agencyId).maybeSingle();
  return !!data?.is_home;
}

/** A client by the token in their emails' links (unsubscribe and booking). */
export async function getClientByToken(token: string) {
  if (!/^[a-f0-9]{32,128}$/.test(token)) return null;
  const { data } = await supabaseAdmin.from("crm_clients").select("id, agency_id, name, company, email, phone, status, unsubscribed_at").eq("email_token", token).maybeSingle();
  return data as { id: string; agency_id: string; name: string | null; company: string | null; email: string | null; phone: string | null; status: string; unsubscribed_at: string | null } | null;
}

/** A client's follow-up sequence and the emails it has sent (null/[] before the migration or when none). */
export async function getClientFollowUp(agencyId: string, clientId: string): Promise<{ followUp: CrmFollowUp | null; emails: CrmFollowUpEmail[] }> {
  const [f, e] = await Promise.all([
    supabaseAdmin.from("crm_followups").select("*").eq("agency_id", agencyId).eq("client_id", clientId).maybeSingle(),
    supabaseAdmin.from("crm_followup_emails").select("*").eq("agency_id", agencyId).eq("client_id", clientId).order("sent_at", { ascending: false }).limit(50),
  ]);
  return { followUp: (f.data ?? null) as CrmFollowUp | null, emails: (e.data ?? []) as CrmFollowUpEmail[] };
}

export async function getColumns(agencyId: string): Promise<CrmColumn[]> {
  const { data } = await supabaseAdmin.from("crm_columns").select("id, label, type, options, position").eq("agency_id", agencyId).order("position").order("created_at");
  return (data ?? []) as CrmColumn[];
}

export async function getClientsPage(agencyId: string): Promise<{ ready: boolean; clients: CrmClient[]; columns: CrmColumn[]; settings: CrmSettings }> {
  const [clientsRes, columns, settings, meetingsRes, followRes] = await Promise.all([
    supabaseAdmin.from("crm_clients").select("*").eq("agency_id", agencyId).order("created_at", { ascending: false }).limit(5000),
    getColumns(agencyId),
    getSettings(agencyId),
    supabaseAdmin.from("crm_meetings").select("client_id, starts_at, status, outcome").eq("agency_id", agencyId).gte("starts_at", new Date().toISOString()).neq("status", "cancelled").order("starts_at"),
    supabaseAdmin.from("crm_followups").select("client_id, status, cadence, next_send_at").eq("agency_id", agencyId).in("status", ["active", "paused"]),
  ]);
  if (missingTable(clientsRes.error)) return { ready: false, clients: [], columns: [], settings };
  if (clientsRes.error) throw new Error(clientsRes.error.message);
  const next = new Map<string, NonNullable<CrmClient["next_meeting"]>>();
  for (const m of meetingsRes.data ?? []) if (!next.has(m.client_id)) next.set(m.client_id, { starts_at: m.starts_at, status: m.status, outcome: m.outcome });
  const follow = new Map((followRes.data ?? []).map((f) => [f.client_id as string, f as NonNullable<CrmClient["followup"]>]));
  const clients = (clientsRes.data as CrmClient[]).map((c) => ({ ...c, next_meeting: next.get(c.id) ?? null, followup: follow.get(c.id) ?? null }));
  return { ready: true, clients, columns, settings };
}

export async function getClientDetail(agencyId: string, id: string) {
  const [client, notes, meetings, columns, settings, tasks] = await Promise.all([
    supabaseAdmin.from("crm_clients").select("*").eq("agency_id", agencyId).eq("id", id).maybeSingle(),
    supabaseAdmin.from("crm_notes").select("*").eq("agency_id", agencyId).eq("client_id", id).order("created_at", { ascending: false }),
    supabaseAdmin.from("crm_meetings").select("*").eq("agency_id", agencyId).eq("client_id", id).order("starts_at", { ascending: false }),
    getColumns(agencyId),
    getSettings(agencyId),
    supabaseAdmin.from("crm_tasks").select("*").eq("agency_id", agencyId).eq("client_id", id).order("done_at", { ascending: false, nullsFirst: true }).order("due_on").limit(200),
  ]);
  if (!client.data) return null;
  return { client: client.data as CrmClient, notes: (notes.data ?? []) as CrmNote[], meetings: (meetings.data ?? []) as CrmMeeting[], columns, settings, tasks: (tasks.data ?? []) as CrmTask[] };
}

export async function getMeetingsBetween(agencyId: string, fromIso: string, toIso: string): Promise<{ ready: boolean; meetings: CalendarMeeting[] }> {
  const { data, error } = await supabaseAdmin
    .from("crm_meetings")
    .select("*, client:crm_clients(id, name, company, email, phone)")
    .eq("agency_id", agencyId)
    .lt("starts_at", toIso)
    .gt("ends_at", fromIso)
    .order("starts_at");
  if (missingTable(error)) return { ready: false, meetings: [] };
  if (error) throw new Error(error.message);
  return { ready: true, meetings: (data ?? []) as CalendarMeeting[] };
}

/** Clients to call back in a date range, for the calendar. Empty before the callbacks migration. */
export async function getCallbacksBetween(agencyId: string, fromIso: string, toIso: string): Promise<CalendarCallback[]> {
  const { data, error } = await supabaseAdmin
    .from("crm_clients")
    .select("id, name, company, phone, callback_at")
    .eq("agency_id", agencyId)
    .eq("status", "callback")
    .gte("callback_at", fromIso)
    .lt("callback_at", toIso)
    .order("callback_at")
    .limit(500);
  if (error) return [];
  return (data ?? []) as CalendarCallback[];
}

/** Name/email only, for the meeting form's client picker. */
export async function getClientOptions(agencyId: string) {
  const { data } = await supabaseAdmin.from("crm_clients").select("id, name, company, email, phone").eq("agency_id", agencyId).order("name", { nullsFirst: false }).order("company").limit(5000);
  return (data ?? []) as ClientRef[];
}

export async function getMeetingByToken(token: string) {
  if (!/^[a-f0-9]{32,128}$/.test(token)) return null;
  const { data } = await supabaseAdmin.from("crm_meetings").select("*, client:crm_clients(id, name, company, email)").eq("token", token).maybeSingle();
  return (data ?? null) as CalendarMeeting | null;
}

/** Open tasks due today or earlier (staff timezone), oldest first, for the list at the top of the CRM. */
export async function getDueTasks(agencyId: string, timezone: string): Promise<DueTask[]> {
  const { data } = await supabaseAdmin
    .from("crm_tasks")
    .select("*, client:crm_clients(id, name, company, email)")
    .eq("agency_id", agencyId)
    .is("done_at", null)
    .lte("due_on", dayIn(timezone, Date.now()))
    .order("due_on")
    .order("created_at")
    .limit(100);
  return (data ?? []) as DueTask[];
}

/**
 * Meetings to act on: today's that are still unconfirmed (call to confirm), and ones from the last two
 * weeks that have started but have no outcome yet. The caller works out which is which (meetingPhase).
 */
export async function getAttentionMeetings(agencyId: string, timezone: string): Promise<CalendarMeeting[]> {
  const now = Date.now();
  const endOfToday = DateTime.now().setZone(timezone).endOf("day").toUTC().toISO()!;
  const { data } = await supabaseAdmin
    .from("crm_meetings")
    .select("*, client:crm_clients(id, name, company, email)")
    .eq("agency_id", agencyId)
    .in("status", ["invited", "confirmed"])
    .is("outcome", null)
    .gt("starts_at", new Date(now - 14 * 86_400_000).toISOString())
    .lte("starts_at", endOfToday)
    .order("starts_at")
    .limit(100);
  return (data ?? []) as CalendarMeeting[];
}
