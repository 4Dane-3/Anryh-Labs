// The CRM dashboard's pure parts: which widgets exist, a person's saved layout, and "My Day": the few things
// that most need doing today, most urgent first. The data comes from dashboard.ts.

// In the default order every row fills the width: the numbers across the top, then a wide card with a narrow
// one beside it (My Day + meetings, chart + pipeline), then recent activity beside follow-ups and the team.
export const WIDGETS = [
  { id: "stats", label: "Numbers at a glance", needs: ["clients"] },
  { id: "myday", label: "My Day", needs: [] },
  { id: "upcoming", label: "Upcoming meetings", needs: ["calendar"] },
  { id: "activity_chart", label: "Leads and calls, last 14 days", needs: ["clients"] },
  { id: "pipeline", label: "Pipeline", needs: ["clients"] },
  { id: "recent", label: "Recent activity", needs: ["clients"] },
  { id: "followups", label: "Follow-ups going out", needs: ["clients"] },
  { id: "team", label: "Team", needs: [] },
] as const;
export type WidgetId = (typeof WIDGETS)[number]["id"];
export const WIDGET_IDS: WidgetId[] = WIDGETS.map((w) => w.id);

export type Layout = { order: WidgetId[]; hidden: WidgetId[] };
export const DEFAULT_LAYOUT: Layout = { order: [...WIDGET_IDS], hidden: [] };

/** A saved layout, cleaned: unknown ids dropped, widgets added since it was saved put at the end. */
export function readLayout(raw: unknown): Layout {
  const r = (raw && typeof raw === "object" ? raw : {}) as { order?: unknown; hidden?: unknown };
  const known = (v: unknown): v is WidgetId => typeof v === "string" && (WIDGET_IDS as string[]).includes(v);
  const order = Array.isArray(r.order) ? [...new Set(r.order.filter(known))] : [];
  for (const id of WIDGET_IDS) if (!order.includes(id)) order.push(id);
  const hidden = Array.isArray(r.hidden) ? [...new Set(r.hidden.filter(known))] : [];
  return { order, hidden };
}

/** Moves a widget one place up (-1) or down (+1). */
export function moveWidget(layout: Layout, id: WidgetId, dir: -1 | 1): Layout {
  const order = [...layout.order];
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return layout;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
}

export type MyDayKind = "overdue_task" | "callback" | "meeting_confirm" | "meeting_today" | "task_today" | "outcome" | "new_lead";
export type MyDayItem = { kind: MyDayKind; title: string; detail: string; href: string; at: string | null; clientId: string | null };

const RANK: Record<MyDayKind, number> = { overdue_task: 0, callback: 1, meeting_confirm: 2, meeting_today: 3, task_today: 4, outcome: 5, new_lead: 6 };

/** Most urgent first, then soonest; at most `max`. */
export function rankMyDay(items: MyDayItem[], max = 8): MyDayItem[] {
  return [...items]
    .sort((a, b) => RANK[a.kind] - RANK[b.kind] || (a.at ?? "9").localeCompare(b.at ?? "9"))
    .slice(0, max);
}

/** Counts per day for the last `days` days (oldest first), from ISO timestamps, in the agency's timezone. */
export function perDay(stamps: string[], zone: string, days: number, now = Date.now()): { day: string; count: number }[] {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  const keys = Array.from({ length: days }, (_, i) => fmt.format(now - (days - 1 - i) * 86_400_000));
  const counts = new Map(keys.map((k) => [k, 0]));
  for (const s of stamps) {
    const k = fmt.format(Date.parse(s));
    if (counts.has(k)) counts.set(k, counts.get(k)! + 1);
  }
  return keys.map((day) => ({ day, count: counts.get(day)! }));
}

/** "+25%" style change from the previous period; null when there's nothing to compare with. */
export function change(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}
