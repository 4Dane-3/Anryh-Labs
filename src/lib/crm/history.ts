import "server-only";
import { DateTime } from "luxon";
import { supabaseAdmin } from "@/lib/supabase-admin";

// What's already happened with a client, for the live coaches: earlier calls, callbacks, meetings and notes, with
// dates said the way a person would ("last week"), so the salesperson picks up where they left off.

/** "Tuesday, December 15 (last week)" */
export function whenSaid(iso: string, now: number, zone: string): string {
  const at = DateTime.fromISO(iso).setZone(zone);
  const today = DateTime.fromMillis(now).setZone(zone);
  const days = Math.round(today.startOf("day").diff(at.startOf("day"), "days").days);
  const weeks = Math.round(today.startOf("week").diff(at.startOf("week"), "weeks").weeks);
  const ago = days < 0 ? "still to come" : days === 0 ? "earlier today" : days === 1 ? "yesterday" : weeks === 0 ? "earlier this week" : weeks === 1 ? "last week" : weeks < 5 ? `${weeks} weeks ago` : `${Math.max(1, Math.round(days / 30))} month${days >= 45 ? "s" : ""} ago`;
  return `${at.toFormat("cccc, LLLL d")} (${ago})`;
}

const clip = (s: unknown, max = 700) => String(s ?? "").trim().slice(0, max);

/** spoken: there's an earlier conversation to pick up from, not only calls nobody answered. */
export async function clientHistory(agencyId: string, clientId: string, zone: string, now = Date.now(), skipMeeting?: string): Promise<{ lines: string[]; spoken: boolean }> {
  const mine = (table: string) => supabaseAdmin.from(table).select("*").eq("agency_id", agencyId);
  const [{ data: c }, { data: calls }, { data: meetings }, { data: notes }] = await Promise.all([
    mine("crm_clients").eq("id", clientId).maybeSingle(),
    mine("crm_calls").eq("client_id", clientId).order("started_at", { ascending: false }).limit(12),
    mine("crm_meetings").eq("client_id", clientId).lt("starts_at", new Date(now).toISOString()).order("starts_at", { ascending: false }).limit(4),
    mine("crm_notes").eq("client_id", clientId).order("created_at", { ascending: false }).limit(8),
  ]);
  if (!c) return { lines: [], spoken: false };
  const talks = (calls ?? []).filter((x) => clip(x.summary)).slice(0, 4);
  const missed = (calls ?? []).filter((x) => x.status === "no-answer" || x.status === "busy").length;
  const met = (meetings ?? []).filter((m) => m.id !== skipMeeting && m.status !== "cancelled" && m.outcome).slice(0, 2);
  // The call notes are the same summaries again
  const written = (notes ?? []).filter((n) => !(talks.length && n.author === "Migz (call notes)")).slice(0, 5);
  return {
    spoken: talks.length > 0 || met.length > 0,
    lines: [
      c.reference && `Who pointed us to them: ${clip(c.reference, 120)}`,
      c.status === "callback" && c.callback_at && `Callback agreed for: ${whenSaid(c.callback_at, now, zone)}`,
      ...talks.map((x) => `Earlier call, ${whenSaid(x.started_at, now, zone)}${x.caller ? `, made by ${clip(x.caller, 80)}` : ""}: ${clip(x.summary)}`),
      missed > 0 && `Recent calls nobody answered: ${missed}`,
      ...met.map((m) => `Earlier meeting, ${whenSaid(m.starts_at, now, zone)}: ${clip(m.title, 120)}. Outcome: ${String(m.outcome).replace(/_/g, " ")}`),
      ...written.map((n) => `Note from ${whenSaid(n.created_at, now, zone)}: ${clip(n.body)}`),
    ].filter((l): l is string => !!l),
  };
}

/** Goes in every live coach's rules. */
export const HISTORY_RULES = `Earlier contact: when the records show we've spoken before, this isn't a cold call, so never open like one. That beats a script's cold opening.
- Open by picking up where it was left: who said what, roughly when, and why that means calling now. Like "Hi, it's Dane. Abby mentioned last week the doctor would be back by now. Is it a good time to catch them?" Say when the way people do ("last week"), not as a date.
- Whoever picks up may not be the person from last time. Name that person as the one who said it, and don't talk as if this is them until they say so. If a colleague made the earlier call, say "we spoke" rather than "I".
- Later on, use what they told us then: don't ask for it again, build on it, and expect the same objection.
- Only mention what the records say happened. Calls nobody answered aren't conversations: don't bring them up. Never guess who said something.
- Say it like you remember it. Never mention notes, records, a CRM or a recording, and never repeat a private remark written about them.
- If they don't remember or say it's wrong, let it go in a few words and carry on.`;

/** What to do as the call starts, without a script, when we've spoken before. */
export const PICK_UP = "The call is just starting and we've spoken before. Give the opening line that picks up from the last conversation. If the earlier calls only reached a voicemail, a wrong number or nobody who talked, give a normal opening instead. Don't answer NONE.";
