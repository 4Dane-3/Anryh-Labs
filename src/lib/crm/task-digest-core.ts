import { DateTime } from "luxon";

// The 9 AM Pacific Slack digest of CRM tasks due, the pure parts (tested in scripts/crm/task-digest.test.mts).

export const DIGEST_ZONE = "America/Los_Angeles";
export const DIGEST_HOUR = 9;
const MAX_LINES = 40;

export type DigestTask = {
  title: string;
  due_on: string; // YYYY-MM-DD
  due_at: string | null; // a time of day, when one was set
  client: { id: string; name: string | null; company: string | null } | null;
};

/** The Pacific date when it's digest time (9:00 to 9:59 AM Pacific, PST or PDT), else null. */
export function digestDay(now: number) {
  const t = DateTime.fromMillis(now, { zone: DIGEST_ZONE });
  return t.hour === DIGEST_HOUR ? t.toISODate()! : null;
}

const who = (c: DigestTask["client"], base: string) => {
  if (!c) return "";
  const title = c.company?.trim() || c.name?.trim() || "Client";
  return ` · <${base}/crm/clients/${c.id}|${title.replace(/[<>|]/g, "")}>`;
};

/**
 * "☀️ 5 tasks due today (Thu, Dec 11)", then overdue tasks (oldest first) and today's (timed ones in order, then
 * the rest). Long lists stop at 40 lines with a count of the rest. Null when nothing is due.
 */
export function digestText(tasks: DigestTask[], today: string, base: string) {
  const overdue = tasks.filter((t) => t.due_on < today).sort((a, b) => a.due_on.localeCompare(b.due_on) || a.title.localeCompare(b.title));
  const due = tasks
    .filter((t) => t.due_on === today)
    .sort((a, b) => (a.due_at && b.due_at ? a.due_at.localeCompare(b.due_at) : a.due_at ? -1 : b.due_at ? 1 : a.title.localeCompare(b.title)));
  if (!overdue.length && !due.length) return null;
  const day = DateTime.fromISO(today, { zone: DIGEST_ZONE });
  const lines: string[] = [];
  if (due.length) {
    lines.push(`*Today*`);
    for (const t of due) lines.push(`• ${t.due_at ? `${DateTime.fromISO(t.due_at).setZone(DIGEST_ZONE).toFormat("h:mm a")} · ` : ""}${t.title}${who(t.client, base)}`);
  }
  if (overdue.length) {
    lines.push(`*Overdue*`);
    for (const t of overdue) lines.push(`• ${t.title}${who(t.client, base)} · was due ${DateTime.fromISO(t.due_on).toFormat("ccc, LLL d")}`);
  }
  const total = overdue.length + due.length;
  const shown = lines.slice(0, MAX_LINES);
  const rest = lines.slice(MAX_LINES).filter((l) => l.startsWith("•")).length;
  const head = `☀️ ${total} task${total === 1 ? "" : "s"} due (${day.toFormat("ccc, LLL d")})${overdue.length ? `, ${overdue.length} overdue` : ""}`;
  return [head, ...shown, ...(rest ? [`…and ${rest} more in the CRM.`] : [])].join("\n");
}
