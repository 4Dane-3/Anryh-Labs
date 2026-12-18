import "server-only";
import { DateTime } from "luxon";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { clientLabel, dayIn, STATUS_LABEL, CLIENT_STATUSES, type ClientStatus } from "@/lib/crm/types";
import { change, perDay, rankMyDay, type MyDayItem } from "@/lib/crm/dashboard-core";
import { isOmniEmail } from "@/lib/crm/access";

// What the CRM dashboard shows for an agency, in a handful of queries: My Day, the numbers, two charts,
// the pipeline, upcoming meetings, follow-ups going out, recent activity and the team.

type Ref = { id: string; name: string | null; company: string | null } | null;
const label = (c: Ref) => (c ? clientLabel(c) : "A client");
const DAY = 86_400_000;

export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;

export async function getDashboard(agencyId: string, timezone: string, memberId: string) {
  const now = Date.now();
  const zone = timezone || "America/Los_Angeles";
  const today = dayIn(zone, now);
  const endOfToday = DateTime.now().setZone(zone).endOf("day").toUTC().toISO()!;
  const weekAhead = new Date(now + 7 * DAY).toISOString();
  const since14 = new Date(now - 14 * DAY).toISOString();
  const since28 = new Date(now - 28 * DAY).toISOString();
  const since7 = new Date(now - 7 * DAY).toISOString();
  const since3 = new Date(now - 3 * DAY).toISOString();
  const count = (table: string) => supabaseAdmin.from(table).select("id", { count: "exact", head: true }).eq("agency_id", agencyId);

  const [tasks, meetingsToday, needOutcome, upcoming, callbacks, newLeads, leads28, calls14, statusRows, followups, notes, calls, members, myCalls7] = await Promise.all([
    supabaseAdmin.from("crm_tasks").select("id, title, due_on, due_at, client:crm_clients(id, name, company)").eq("agency_id", agencyId).is("done_at", null).lte("due_on", today).order("due_on").limit(50),
    supabaseAdmin.from("crm_meetings").select("id, title, starts_at, status, client:crm_clients(id, name, company)").eq("agency_id", agencyId).in("status", ["invited", "confirmed"]).gte("starts_at", new Date(now - 2 * 3600_000).toISOString()).lte("starts_at", endOfToday).order("starts_at").limit(20),
    supabaseAdmin.from("crm_meetings").select("id, title, starts_at, client:crm_clients(id, name, company)").eq("agency_id", agencyId).in("status", ["invited", "confirmed"]).is("outcome", null).gt("starts_at", new Date(now - 14 * DAY).toISOString()).lt("starts_at", new Date(now - 3600_000).toISOString()).order("starts_at").limit(20),
    supabaseAdmin.from("crm_meetings").select("id, title, starts_at, ends_at, status, meeting_url, client:crm_clients(id, name, company)").eq("agency_id", agencyId).in("status", ["invited", "confirmed"]).gte("starts_at", new Date(now).toISOString()).lte("starts_at", weekAhead).order("starts_at").limit(8),
    supabaseAdmin.from("crm_clients").select("id, name, company, phone, callback_at").eq("agency_id", agencyId).eq("status", "callback").lte("callback_at", endOfToday).order("callback_at").limit(20),
    supabaseAdmin.from("crm_clients").select("id, name, company, created_at").eq("agency_id", agencyId).eq("status", "lead").gte("created_at", since3).order("created_at", { ascending: false }).limit(20),
    supabaseAdmin.from("crm_clients").select("created_at").eq("agency_id", agencyId).gte("created_at", since28).limit(5000),
    supabaseAdmin.from("crm_calls").select("started_at, member_id").eq("agency_id", agencyId).gte("started_at", since28).limit(5000),
    Promise.all(CLIENT_STATUSES.map((s) => count("crm_clients").eq("status", s).then((r) => [s, r.count ?? 0] as const))),
    supabaseAdmin.from("crm_followups").select("client_id, cadence, sent_count, max_emails, next_send_at, status, client:crm_clients(id, name, company)").eq("agency_id", agencyId).eq("status", "active").order("next_send_at").limit(6),
    supabaseAdmin.from("crm_notes").select("id, body, author, created_at, client:crm_clients(id, name, company)").eq("agency_id", agencyId).order("created_at", { ascending: false }).limit(8),
    supabaseAdmin.from("crm_calls").select("id, caller, status, duration_seconds, started_at, member_id, client:crm_clients(id, name, company)").eq("agency_id", agencyId).order("started_at", { ascending: false }).limit(8),
    supabaseAdmin.from("crm_members").select("*").eq("agency_id", agencyId).order("created_at"),
    supabaseAdmin.from("crm_calls").select("id", { count: "exact", head: true }).eq("agency_id", agencyId).eq("member_id", memberId).gte("started_at", since7),
  ]);

  // My Day
  const items: MyDayItem[] = [];
  for (const t of (tasks.data ?? []) as unknown as { id: string; title: string; due_on: string; due_at?: string | null; client: Ref }[]) {
    const overdue = t.due_on < today;
    items.push({ kind: overdue ? "overdue_task" : "task_today", title: t.title, detail: `${label(t.client)} · ${overdue ? `due ${DateTime.fromISO(t.due_on).toFormat("LLL d")}` : "due today"}`, href: t.client ? `/crm/clients/${t.client.id}` : "/crm/clients", at: t.due_at ?? t.due_on, clientId: t.client?.id ?? null });
  }
  for (const c of (callbacks.data ?? []) as { id: string; name: string | null; company: string | null; phone: string | null; callback_at: string | null }[]) {
    items.push({ kind: "callback", title: `Call back ${clientLabel(c)}`, detail: c.callback_at ? DateTime.fromISO(c.callback_at).setZone(zone).toFormat(c.callback_at < new Date(now).toISOString() ? "'was due' LLL d, h:mm a" : "'at' h:mm a") : "today", href: `/crm/clients/${c.id}`, at: c.callback_at, clientId: c.id });
  }
  for (const m of (meetingsToday.data ?? []) as unknown as { id: string; title: string; starts_at: string; status: string; client: Ref }[]) {
    const unconfirmed = m.status !== "confirmed";
    items.push({ kind: unconfirmed ? "meeting_confirm" : "meeting_today", title: unconfirmed ? `Confirm today's meeting with ${label(m.client)}` : `${m.title} with ${label(m.client)}`, detail: `${DateTime.fromISO(m.starts_at).setZone(zone).toFormat("h:mm a")}${unconfirmed ? " · not confirmed yet" : ""}`, href: m.client ? `/crm/clients/${m.client.id}` : "/crm/calendar", at: m.starts_at, clientId: m.client?.id ?? null });
  }
  for (const m of (needOutcome.data ?? []) as unknown as { id: string; title: string; starts_at: string; client: Ref }[]) {
    items.push({ kind: "outcome", title: `How did the meeting with ${label(m.client)} go?`, detail: `Mark the outcome · ${DateTime.fromISO(m.starts_at).setZone(zone).toFormat("LLL d")}`, href: m.client ? `/crm/clients/${m.client.id}` : "/crm/calendar", at: m.starts_at, clientId: m.client?.id ?? null });
  }
  for (const c of (newLeads.data ?? []) as { id: string; name: string | null; company: string | null; created_at: string }[]) {
    items.push({ kind: "new_lead", title: `New lead: ${clientLabel(c)}`, detail: `Added ${DateTime.fromISO(c.created_at).setZone(zone).toRelative()}`, href: `/crm/clients/${c.id}`, at: c.created_at, clientId: c.id });
  }

  // Numbers
  const leadStamps = ((leads28.data ?? []) as { created_at: string }[]).map((r) => r.created_at);
  const callRows = (calls14.data ?? []) as { started_at: string; member_id: string | null }[];
  const inRange = (s: string, from: string, to = new Date(now).toISOString()) => s >= from && s < to;
  const leadsWeek = leadStamps.filter((s) => inRange(s, since7)).length;
  const leadsPrevWeek = leadStamps.filter((s) => inRange(s, since14, since7)).length;
  const callsWeek = callRows.filter((r) => inRange(r.started_at, since7)).length;
  const callsPrevWeek = callRows.filter((r) => inRange(r.started_at, since14, since7)).length;
  const byStatus = Object.fromEntries(statusRows) as Record<ClientStatus, number>;
  const total = CLIENT_STATUSES.reduce((n, s) => n + byStatus[s], 0);
  const decided = byStatus.client + byStatus.lost;

  const leadsByDay = perDay(leadStamps, zone, 14, now);
  const callsByDay = perDay(callRows.map((r) => r.started_at), zone, 14, now);
  const memberRows = (members.data ?? []) as { id: string; name: string | null; email: string; avatar_url?: string | null; role: string }[];
  const who = (id: string | null, fallback: string | null) => {
    const m = id ? memberRows.find((x) => x.id === id) : memberRows.find((x) => x.email === fallback);
    return { name: m?.name || fallback || "Someone", avatar: m?.avatar_url ?? null };
  };

  const activity = [
    ...((notes.data ?? []) as unknown as { id: number; body: string; author: string; created_at: string; client: Ref }[]).map((n) => ({ id: `n${n.id}`, kind: "note" as const, at: n.created_at, text: n.body, client: n.client, by: who(null, n.author) })),
    ...((calls.data ?? []) as unknown as { id: string; caller: string | null; status: string; duration_seconds: number | null; started_at: string; member_id: string | null; client: Ref }[]).map((c) => ({ id: `c${c.id}`, kind: "call" as const, at: c.started_at, text: c.status === "completed" ? `Call, ${Math.max(1, Math.round((c.duration_seconds ?? 0) / 60))} min` : `Call · ${c.status.replace("-", " ")}`, client: c.client, by: who(c.member_id, c.caller) })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8)
    .map((a) => ({ ...a, clientLabel: label(a.client), clientId: a.client?.id ?? null }));

  return {
    timezone: zone,
    myDay: rankMyDay(items),
    myDayTotal: items.length,
    stats: {
      newLeads: { value: leadsWeek, change: change(leadsWeek, leadsPrevWeek) },
      calls: { value: callsWeek, change: change(callsWeek, callsPrevWeek), mine: myCalls7.count ?? 0 },
      activeClients: byStatus.client,
      winRate: decided ? Math.round((byStatus.client / decided) * 100) : null,
      meetingsWeek: (upcoming.data ?? []).length,
      total,
    },
    chart: leadsByDay.map((d, i) => ({ day: d.day, leads: d.count, calls: callsByDay[i].count })),
    pipeline: CLIENT_STATUSES.map((s): { status: ClientStatus; label: string; count: number } => ({ status: s, label: STATUS_LABEL[s], count: byStatus[s] })),
    upcoming: ((upcoming.data ?? []) as unknown as { id: string; title: string; starts_at: string; ends_at: string; status: string; meeting_url: string | null; client: Ref }[]).map((m) => ({ id: m.id, title: m.title, startsAt: m.starts_at, status: m.status, url: m.meeting_url, clientLabel: label(m.client), clientId: m.client?.id ?? null })),
    followups: ((followups.data ?? []) as unknown as { client_id: string; cadence: string; sent_count: number; max_emails: number; next_send_at: string | null; client: Ref }[]).map((f) => ({ clientId: f.client_id, clientLabel: label(f.client), sent: f.sent_count, max: f.max_emails, next: f.next_send_at, cadence: f.cadence })),
    activity,
    team: memberRows.map((m) => ({ id: m.id, name: m.name, email: m.email, avatar: m.avatar_url ?? null, role: m.role, omni: isOmniEmail(m.email) })),
  };
}
