import "server-only";
import { DateTime } from "luxon";
import type { BetaTool } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { escapeLike, need, type CrmContext } from "@/lib/crm/agency";
import { callStatusLabel, transcriptText } from "@/lib/crm/calls-core";
import { getClientCalls } from "@/lib/crm/calls";
import { getClientDetail, getClientFollowUp, getColumns, getSettings } from "@/lib/crm/data";
import { AVAILABILITY_LABEL, availableOn, CLIENT_STATUSES, meetingPhase, STATUS_LABEL, type ClientStatus, type CrmClient, type CrmColumn, type CrmMeeting, type CrmTask } from "@/lib/crm/types";
import { CLIENT_FIELDS, columnNamed, describe, labelOf, matchClients, MAX_ITEMS, shortRefs, type Change, type ClientField, type Item, type Proposal } from "@/lib/crm/ask/core";

// What Migz can look up for one question, and the cards it can put up. Everything here is read with the signed-in
// person's agency id, which comes from their login and never from the model. There is no tool that changes anything:
// the propose_ tools only make a card, out of records this agency really has.

export type AskContext = Pick<CrmContext, "agency" | "access" | "member">;

const PAGE = 1000;
/** Every row, a page at a time (the database hands back at most 1,000 per read). */
async function every<T>(read: (from: number, to: number) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>, max = 20_000): Promise<T[]> {
  const out: T[] = [];
  while (out.length < max) {
    const { data, error } = await read(out.length, out.length + PAGE - 1);
    if (error) {
      // A table whose migration hasn't run has nothing in it
      if (error.code === "42P01" || error.code === "PGRST205") return out;
      throw new Error(error.message);
    }
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

const clip = (s: string | null | undefined, max: number) => (s && s.length > max ? `${s.slice(0, max)}… (cut short)` : (s ?? ""));
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : []);

const CLIENTS_ARG = { type: "array", items: { type: "string" }, description: "Client refs, or a set name from find_clients (like \"s1\") for everyone in that result" };
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false });

export const ASK_TOOLS: BetaTool[] = [
  {
    name: "find_clients",
    description:
      "Lists clients, with their status, columns, contact details, last call and next meeting. All filters must match; leave out what you don't need. Returns the exact total, up to `limit` rows, and a set name that stands for every match (not only the rows shown), usable in the propose_ tools. A search by text that finds nobody returns the closest names with close_only: true.",
    input_schema: obj({
      text: { type: "string", description: "Part of a name, company, email or phone" },
      status: { type: "array", items: { type: "string", enum: [...CLIENT_STATUSES] } },
      column: { type: "string", description: "One of the agency's own columns, by its label" },
      value: { type: "string", description: "The value that column must have. For a checkbox: yes or no. Empty for clients with nothing in it" },
      industry: { type: "string" },
      available_on: { type: "string", description: "yyyy-MM-dd: only clients marked as callable on that day of the week" },
      never_called: { type: "boolean", description: "Only clients with no call in the call history" },
      not_called_since: { type: "string", description: "yyyy-MM-dd: no call on or after this day" },
      added_since: { type: "string", description: "yyyy-MM-dd" },
      sort: { type: "string", enum: ["newest", "oldest", "name", "longest_since_call"] },
      limit: { type: "integer", description: "Default 40, at most 200" },
      offset: { type: "integer" },
    }),
  },
  {
    name: "read_clients",
    description: "Everything the CRM holds on up to 8 clients: details, notes, calls with their summaries, meetings, tasks and follow-up emails. Gives the refs of their notes, tasks and meetings.",
    input_schema: obj({ clients: { type: "array", items: { type: "string" }, description: "Client refs" }, transcripts: { type: "boolean", description: "Also the word-for-word transcripts of their latest calls. Long; only when the summary isn't enough" } }, ["clients"]),
  },
  {
    name: "get_agenda",
    description: "What's on for a stretch of days: callbacks due (overdue ones too), open tasks due (overdue ones too), meetings, and recent meetings nobody has marked the outcome of.",
    input_schema: obj({ from: { type: "string", description: "yyyy-MM-dd" }, to: { type: "string", description: "yyyy-MM-dd, the last day included" } }, ["from", "to"]),
  },
  {
    name: "get_calls",
    description: "Calls made from the CRM over a stretch of days, newest first, with who called, how it ended and the summary, plus voicemails left for us.",
    input_schema: obj({ from: { type: "string", description: "yyyy-MM-dd" }, to: { type: "string", description: "yyyy-MM-dd, the last day included" } }, ["from", "to"]),
  },
  {
    name: "search_notes",
    description: "Looks for words in all notes and call summaries. Give a few different ways it might have been written; any one matching counts.",
    input_schema: obj({ phrases: { type: "array", items: { type: "string" }, description: "1 to 6 short phrases" } }, ["phrases"]),
  },
  {
    name: "propose_delete",
    description: "Puts up a card to delete clients, tasks, notes or meetings. Nothing is deleted unless the person presses its button. Look the records up first.",
    input_schema: obj({ what: { type: "string", enum: ["clients", "tasks", "notes", "meetings"] }, refs: { type: "array", items: { type: "string" }, description: "For clients: refs or a set name. Otherwise the refs of the tasks, notes or meetings" } }, ["what", "refs"]),
  },
  {
    name: "propose_set",
    description: "Puts up a card to set clients' status, or one of the agency's own columns. For a callback, use propose_callback.",
    input_schema: obj({ clients: CLIENTS_ARG, field: { type: "string", description: "\"status\", or the column's label" }, value: { type: "string", description: "A status key, or the column's value. Empty clears a column" } }, ["clients", "field", "value"]),
  },
  {
    name: "propose_callback",
    description: "Puts up a card to mark a client Callback at a set time. The team gets a Slack reminder.",
    input_schema: obj({ client: { type: "string" }, at: { type: "string", description: "yyyy-MM-ddTHH:mm in the agency's timezone" }, note: { type: "string" } }, ["client", "at"]),
  },
  {
    name: "propose_note",
    description: "Puts up a card to add a note to clients.",
    input_schema: obj({ clients: CLIENTS_ARG, body: { type: "string" } }, ["clients", "body"]),
  },
  {
    name: "propose_task",
    description: "Puts up a card to add a task for clients.",
    input_schema: obj({ clients: CLIENTS_ARG, title: { type: "string", description: "Short, starting with a verb" }, due_on: { type: "string", description: "yyyy-MM-dd" } }, ["clients", "title", "due_on"]),
  },
  {
    name: "propose_finish_tasks",
    description: "Puts up a card to tick tasks off as done.",
    input_schema: obj({ tasks: { type: "array", items: { type: "string" }, description: "Task refs" } }, ["tasks"]),
  },
  {
    name: "propose_stop_followups",
    description: "Puts up a card to stop the automatic follow-up emails to clients.",
    input_schema: obj({ clients: CLIENTS_ARG }, ["clients"]),
  },
  {
    name: "propose_client_details",
    description: "Puts up a card to add a new client, or to change one client's contact details. Give only the fields to set.",
    input_schema: obj({
      client: { type: "string", description: "The client's ref. Leave out to add a new client" },
      name: { type: "string", description: "The contact person" },
      company: { type: "string" },
      email: { type: "string" },
      phone: { type: "string" },
      industry: { type: "string" },
      reference: { type: "string", description: "Who referred us to them" },
    }),
  },
];

type LightCall = { client_id: string; started_at: string; status: string };
type Seen = { kind: "task" | "note" | "meeting"; item: Item };
/** A mistake the model can fix: told back to it as the tool's answer. */
class Fix extends Error {}

export class Book {
  readonly proposals: Proposal[] = [];
  private readonly refs: Map<string, string>;
  private readonly byRef = new Map<string, CrmClient>();
  private readonly sets = new Map<string, string[]>();
  private readonly seen = new Map<string, Seen>();
  private calls: Promise<Map<string, LightCall>> | null = null;

  private constructor(
    private readonly ctx: AskContext,
    readonly zone: string,
    readonly clients: CrmClient[],
    readonly columns: CrmColumn[],
    private readonly now: number,
  ) {
    this.refs = shortRefs(clients.map((c) => c.id));
    for (const c of clients) this.byRef.set(this.refs.get(c.id)!, c);
  }

  static async open(ctx: AskContext, now = Date.now()): Promise<Book> {
    const ag = ctx.agency.id;
    const [settings, columns, clients] = await Promise.all([
      getSettings(ag),
      getColumns(ag),
      every<CrmClient>((from, to) => supabaseAdmin.from("crm_clients").select("*").eq("agency_id", ag).order("created_at", { ascending: false }).order("id").range(from, to)),
    ]);
    return new Book(ctx, settings.timezone, clients, columns, now);
  }

  // ---------- Reading ----------

  private at = (iso: string | null | undefined) => (iso ? DateTime.fromISO(iso).setZone(this.zone).toFormat("ccc, LLL d yyyy, h:mm a") : null);
  /** The start of a day in the agency's timezone, `plus` days on. */
  private day(v: unknown, plus = 0) {
    const s = str(v, 10);
    const d = DateTime.fromISO(s, { zone: this.zone });
    if (!DAY.test(s) || !d.isValid) throw new Fix(`"${s}" isn't a day. Use yyyy-MM-dd.`);
    return d.startOf("day").plus({ days: plus });
  }
  private iso = (d: DateTime) => d.toUTC().toISO()!;
  private refOf = (id: string) => this.refs.get(id);
  private who = (id: string | null) => {
    const ref = id ? this.refOf(id) : undefined;
    return ref ? { client: labelOf(this.byRef.get(ref)!), ref } : { client: "Unknown" };
  };

  /** What the answer's client links point at. A ref that isn't one of this agency's clients is left out. */
  named(refs: string[]) {
    return Object.fromEntries(refs.flatMap((r) => (this.byRef.has(r) ? [[r, { id: this.byRef.get(r)!.id, label: labelOf(this.byRef.get(r)!) }]] : [])));
  }

  /** Each client's latest call. */
  private lastCalls() {
    this.calls ??= every<LightCall>((from, to) => supabaseAdmin.from("crm_calls").select("client_id, started_at, status").eq("agency_id", this.ctx.agency.id).order("started_at", { ascending: false }).order("id").range(from, to)).then((rows) => {
      const last = new Map<string, LightCall>();
      for (const r of rows) if (!last.has(r.client_id)) last.set(r.client_id, r);
      return last;
    });
    return this.calls;
  }

  private custom(c: CrmClient) {
    return Object.fromEntries(this.columns.flatMap((col) => (c.custom?.[col.id] === undefined || c.custom[col.id] === null ? [] : [[col.label, clip(String(c.custom[col.id]), 300)]])));
  }

  private row(c: CrmClient, last?: LightCall) {
    const custom = this.custom(c);
    return {
      ref: this.refOf(c.id),
      contact: c.name ?? undefined,
      company: c.company ?? undefined,
      status: STATUS_LABEL[c.status],
      phone: c.phone ?? undefined,
      email: c.email ?? undefined,
      industry: c.industry ?? undefined,
      referred_by: c.reference ?? undefined,
      call_days: c.availability ? AVAILABILITY_LABEL[c.availability] : undefined,
      callback: this.at(c.callback_at) ?? undefined,
      last_call: last ? `${this.at(last.started_at)}, ${callStatusLabel(last.status)}` : undefined,
      unsubscribed: c.unsubscribed_at ? true : undefined,
      ...(Object.keys(custom).length ? { columns: custom } : {}),
      added: DateTime.fromISO(c.created_at).setZone(this.zone).toISODate(),
    };
  }

  private async findClients(a: Record<string, unknown>) {
    let found = this.clients;
    let close = false;
    if (str(a.text)) ({ found, close } = matchClients(found, str(a.text)));
    const statuses = list(a.status);
    if (statuses.length) found = found.filter((c) => statuses.includes(c.status));
    if (str(a.column)) {
      const col = columnNamed(this.columns, str(a.column));
      if (!col) throw new Fix(`There's no "${str(a.column)}" column. The columns are: ${this.columns.map((c) => c.label).join(", ") || "none"}.`);
      const want = str(a.value, 500).toLowerCase();
      found = found.filter((c) => {
        const v = c.custom?.[col.id];
        const blank = v === undefined || v === null || v === "";
        if (col.type === "checkbox") return want === "yes" || want === "true" ? v === true : v !== true;
        if (!want) return blank;
        return !blank && (col.type === "text" ? String(v).toLowerCase().includes(want) : String(v).toLowerCase() === want);
      });
    }
    if (str(a.industry)) found = found.filter((c) => c.industry?.toLowerCase().includes(str(a.industry).toLowerCase()));
    if (str(a.available_on)) {
      const weekday = this.day(a.available_on).weekday;
      found = found.filter((c) => availableOn(c.availability, [weekday]));
    }
    if (str(a.added_since)) {
      const since = this.day(a.added_since).toMillis();
      found = found.filter((c) => Date.parse(c.created_at) >= since);
    }
    const last = await this.lastCalls();
    if (a.never_called === true) found = found.filter((c) => !last.has(c.id));
    if (str(a.not_called_since)) {
      const since = this.day(a.not_called_since).toMillis();
      found = found.filter((c) => !last.has(c.id) || Date.parse(last.get(c.id)!.started_at) < since);
    }
    const called = (c: CrmClient) => (last.has(c.id) ? Date.parse(last.get(c.id)!.started_at) : 0);
    if (a.sort === "oldest") found = [...found].reverse();
    if (a.sort === "name") found = [...found].sort((x, y) => labelOf(x).localeCompare(labelOf(y)));
    if (a.sort === "longest_since_call") found = [...found].sort((x, y) => called(x) - called(y));
    const offset = Math.max(0, Math.round(Number(a.offset) || 0));
    const limit = Math.min(200, Math.max(1, Math.round(Number(a.limit) || 40)));
    // Close-only matches are guesses: they get no set, so nothing can be done to "all" of them
    const set = found.length && !close ? `s${this.sets.size + 1}` : undefined;
    if (set) this.sets.set(set, found.map((c) => c.id));
    return { total: found.length, set, ...(close ? { close_only: true } : {}), showing: `${found.length ? offset + 1 : 0} to ${Math.min(found.length, offset + limit)}`, clients: found.slice(offset, offset + limit).map((c) => this.row(c, last.get(c.id))) };
  }

  private see(kind: Seen["kind"], id: string | number, item: Omit<Item, "id">) {
    const ref = `${kind}-${String(id).slice(0, 8)}`;
    const taken = this.seen.get(ref);
    const key = taken && taken.item.id !== String(id) ? `${kind}-${id}` : ref;
    this.seen.set(key, { kind, item: { id: String(id), ...item } });
    return key;
  }

  private task(t: CrmTask) {
    const due = t.due_at ? this.at(t.due_at)! : t.due_on;
    return { ref: this.see("task", t.id, { label: t.title, detail: `${this.who(t.client_id).client} · due ${due}` }), title: t.title, due, done: t.done_at ? this.at(t.done_at) : undefined };
  }

  private meeting(m: CrmMeeting) {
    const phase = meetingPhase(m, this.now, this.zone).replaceAll("_", " ");
    return { ref: this.see("meeting", m.id, { label: m.title, detail: `${this.who(m.client_id).client} · ${this.at(m.starts_at)}` }), title: m.title, when: this.at(m.starts_at), state: phase, about: clip(m.description, 500) || undefined };
  }

  private async readClients(a: Record<string, unknown>) {
    const asked = this.pick(list(a.clients));
    if (asked.length > 8) throw new Fix("Read at most 8 clients at a time.");
    const last = await this.lastCalls();
    return Promise.all(
      asked.map(async (c) => {
        const ag = this.ctx.agency.id;
        const [detail, { calls }, { followUp, emails }] = await Promise.all([getClientDetail(ag, c.id), getClientCalls(ag, c.id), getClientFollowUp(ag, c.id)]);
        if (!detail) return { ref: this.refOf(c.id), gone: true };
        return {
          ...this.row(c, last.get(c.id)),
          info_email_sent: this.at(c.info_email_sent_at) ?? undefined,
          notes_total: detail.notes.length,
          notes: detail.notes.slice(0, 40).map((n) => ({ ref: this.see("note", n.id, { label: clip(n.body.replace(/\s+/g, " "), 120), detail: `${labelOf(c)} · ${this.at(n.created_at)}` }), when: this.at(n.created_at), by: n.author, text: clip(n.body, 1500) })),
          calls_total: calls.length,
          calls: calls.slice(0, 25).map((k, i) => ({
            when: this.at(k.started_at),
            by: k.caller ?? undefined,
            ended: callStatusLabel(k.status),
            seconds: k.duration_seconds ?? undefined,
            summary: clip(k.summary, 1500) || undefined,
            transcript: a.transcripts === true && i < 3 && k.transcript?.length ? clip(transcriptText(k.transcript, [k.caller ?? "Us", labelOf(c)]), 10_000) : undefined,
          })),
          meetings: detail.meetings.slice(0, 30).map((m) => this.meeting(m)),
          tasks: detail.tasks.slice(0, 60).map((t) => this.task(t)),
          follow_up_emails: followUp ? { state: followUp.status, how_often: followUp.cadence.replaceAll("_", " "), sent: followUp.sent_count, next: this.at(followUp.next_send_at) ?? undefined, stopped_because: followUp.stop_reason ?? undefined, last_sent: this.at(emails[0]?.sent_at) ?? undefined } : undefined,
        };
      }),
    );
  }

  private async agenda(a: Record<string, unknown>) {
    const from = this.day(a.from);
    const to = this.day(a.to, 1);
    const ag = this.ctx.agency.id;
    const last = await this.lastCalls();
    const [tasks, meetings, unmarked] = await Promise.all([
      every<CrmTask>((x, y) => supabaseAdmin.from("crm_tasks").select("*").eq("agency_id", ag).is("done_at", null).lt("due_on", to.toISODate()!).order("due_on").order("id").range(x, y), 1000),
      every<CrmMeeting>((x, y) => supabaseAdmin.from("crm_meetings").select("*").eq("agency_id", ag).neq("status", "cancelled").gte("starts_at", this.iso(from)).lt("starts_at", this.iso(to)).order("starts_at").order("id").range(x, y), 1000),
      every<CrmMeeting>((x, y) => supabaseAdmin.from("crm_meetings").select("*").eq("agency_id", ag).in("status", ["invited", "confirmed"]).is("outcome", null).gte("starts_at", new Date(this.now - 14 * 86_400_000).toISOString()).lt("starts_at", new Date(this.now).toISOString()).order("starts_at").order("id").range(x, y), 200),
    ]);
    const callbacks = this.clients.filter((c) => c.status === "callback" && c.callback_at && Date.parse(c.callback_at) < to.toMillis()).sort((x, y) => Date.parse(x.callback_at!) - Date.parse(y.callback_at!));
    const today = DateTime.fromMillis(this.now).setZone(this.zone).toISODate()!;
    return {
      callbacks_total: callbacks.length,
      callbacks: callbacks.slice(0, 100).map((c) => ({ ...this.row(c, last.get(c.id)), overdue: Date.parse(c.callback_at!) < this.now || undefined })),
      tasks_total: tasks.length,
      tasks: tasks.slice(0, 150).map((t) => ({ ...this.task(t), ...this.client(t.client_id), overdue: t.due_on < today || undefined })),
      meetings_total: meetings.length,
      meetings: meetings.slice(0, 100).map((m) => ({ ...this.meeting(m), ...this.client(m.client_id) })),
      meetings_without_an_outcome: unmarked.slice(0, 50).map((m) => ({ ...this.meeting(m), ...this.client(m.client_id) })),
    };
  }

  /** Whose a record is, with their number, under names that don't clash with the record's own ref. */
  private client(id: string) {
    const ref = this.refOf(id);
    const c = ref ? this.byRef.get(ref)! : null;
    return c ? { client: labelOf(c), client_ref: ref, phone: c.phone ?? undefined } : { client: "Unknown" };
  }

  private async getCalls(a: Record<string, unknown>) {
    const from = this.iso(this.day(a.from));
    const to = this.iso(this.day(a.to, 1));
    const ag = this.ctx.agency.id;
    type Call = LightCall & { caller: string | null; duration_seconds: number | null; summary?: string | null };
    type Voicemail = { client_id: string | null; from_phone: string; transcript: string | null; created_at: string };
    const calls = (cols: string) => every<Call>((x, y) => supabaseAdmin.from("crm_calls").select(cols).eq("agency_id", ag).gte("started_at", from).lt("started_at", to).order("started_at", { ascending: false }).order("id").range(x, y));
    const [made, left] = await Promise.all([
      // Before the call notes migration there's no summary column
      calls("client_id, started_at, status, caller, duration_seconds, summary").catch(() => calls("client_id, started_at, status, caller, duration_seconds")),
      every<Voicemail>((x, y) => supabaseAdmin.from("crm_voicemails").select("client_id, from_phone, transcript, created_at").eq("agency_id", ag).gte("created_at", from).lt("created_at", to).order("created_at", { ascending: false }).order("id").range(x, y), 1000),
    ]);
    return {
      calls_total: made.length,
      calls: made.slice(0, 120).map((c) => ({ ...this.who(c.client_id), when: this.at(c.started_at), by: c.caller ?? undefined, ended: callStatusLabel(c.status), seconds: c.duration_seconds ?? undefined, summary: clip(c.summary, 600) || undefined })),
      voicemails_total: left.length,
      voicemails: left.slice(0, 50).map((v) => ({ ...(v.client_id ? this.who(v.client_id) : { client: "Not a client we know" }), phone: v.from_phone, when: this.at(v.created_at), said: clip(v.transcript, 600) || undefined })),
    };
  }

  private async searchNotes(a: Record<string, unknown>) {
    const phrases = [...new Set(list(a.phrases).map((p) => p.trim().slice(0, 80)).filter((p) => p.length >= 2))].slice(0, 6);
    if (!phrases.length) throw new Fix("Give at least one phrase of two letters or more.");
    const ag = this.ctx.agency.id;
    const hits = await Promise.all(
      phrases.map(async (p) => {
        const like = `%${escapeLike(p)}%`;
        const [notes, calls] = await Promise.all([
          supabaseAdmin.from("crm_notes").select("id, client_id, body, author, created_at").eq("agency_id", ag).ilike("body", like).order("created_at", { ascending: false }).limit(80),
          supabaseAdmin.from("crm_calls").select("id, client_id, summary, started_at").eq("agency_id", ag).ilike("summary", like).order("started_at", { ascending: false }).limit(80),
        ]);
        if (notes.error) throw new Error(notes.error.message);
        return { notes: notes.data ?? [], calls: calls.data ?? [] };
      }),
    );
    const notes = [...new Map(hits.flatMap((h) => h.notes).map((n) => [n.id, n])).values()].sort((x, y) => y.created_at.localeCompare(x.created_at));
    const calls = [...new Map(hits.flatMap((h) => h.calls).map((c) => [c.id, c])).values()].sort((x, y) => y.started_at.localeCompare(x.started_at));
    return {
      notes_found: notes.length,
      notes: notes.slice(0, 60).map((n) => ({ ref: this.see("note", n.id, { label: clip(n.body.replace(/\s+/g, " "), 120), detail: `${this.who(n.client_id).client} · ${this.at(n.created_at)}` }), ...this.client(n.client_id), when: this.at(n.created_at), text: clip(n.body, 500) })),
      call_summaries_found: calls.length,
      call_summaries: calls.slice(0, 60).map((c) => ({ ...this.client(c.client_id), when: this.at(c.started_at), summary: clip(c.summary, 500) })),
    };
  }

  // ---------- Cards ----------

  /** The clients behind refs and set names. Anything that isn't one of this agency's clients stops it. */
  private pick(refs: string[]): CrmClient[] {
    const out = new Map<string, CrmClient>();
    for (const r of refs.map((x) => x.trim().replace(/^c:/, ""))) {
      const set = this.sets.get(r);
      const found = set ? set.map((id) => this.byRef.get(this.refOf(id)!)!) : [this.byRef.get(r)];
      for (const c of found) {
        if (!c) throw new Fix(`There's no client "${r}". Look them up with find_clients and use the ref it gives.`);
        out.set(c.id, c);
      }
    }
    if (!out.size) throw new Fix("Name at least one client.");
    return [...out.values()];
  }

  private item = (c: CrmClient): Item => ({ id: c.id, label: labelOf(c), detail: [STATUS_LABEL[c.status], c.phone, c.email].filter(Boolean).join(" · ") });

  private records(kind: Seen["kind"], refs: string[]): Item[] {
    const out = new Map<string, Item>();
    for (const r of refs) {
      const hit = this.seen.get(r.trim());
      if (hit?.kind !== kind) throw new Fix(`There's no ${kind} "${r}" in what you've looked up. Read it first and use its ref.`);
      out.set(hit.item.id, hit.item);
    }
    if (!out.size) throw new Fix(`Name at least one ${kind}.`);
    return [...out.values()];
  }

  private propose(change: Change, items: Item[], names?: { field?: string; when?: string }) {
    if (change.kind !== "delete_clients" && items.length > MAX_ITEMS) throw new Fix(`That's ${items.length} at once; the most is ${MAX_ITEMS}. Do a smaller group.`);
    const same = JSON.stringify([change, items.map((i) => i.id)]);
    if (!this.proposals.some((p) => JSON.stringify([p.change, p.items.map((i) => i.id)]) === same)) {
      if (this.proposals.length >= 8) throw new Fix("That's 8 cards already. Leave the rest for the next message.");
      this.proposals.push(describe(crypto.randomUUID(), change, items, names));
    }
    return { card_shown: true, about: items.length, names: items.slice(0, 30).map((i) => i.label), done: false, next: "Nothing has changed yet. It happens when they press the button on the card." };
  }

  private allowed(...perms: Parameters<typeof need> extends [unknown, ...infer P] ? P : never) {
    const denied = need(this.ctx, ...perms);
    if (denied) throw new Fix(`${denied} Tell them that; no card was shown.`);
  }

  private set(a: Record<string, unknown>) {
    const picked = this.pick(list(a.clients));
    const field = str(a.field);
    const value = str(a.value, 2000);
    if (field.toLowerCase() === "status") {
      const status = CLIENT_STATUSES.find((s) => s === value.toLowerCase() || STATUS_LABEL[s].toLowerCase() === value.toLowerCase());
      if (!status) throw new Fix(`"${value}" isn't a status. They are: ${CLIENT_STATUSES.join(", ")}.`);
      if (status === "callback") throw new Fix("A callback needs a time: use propose_callback.");
      const change = picked.filter((c) => c.status !== status);
      if (!change.length) throw new Fix(`Already ${STATUS_LABEL[status as ClientStatus]}. Nothing to change.`);
      return this.propose({ kind: "set_field", field: "status", value: status }, change.map(this.item));
    }
    const col = columnNamed(this.columns, field);
    if (!col) throw new Fix(`There's no "${field}" column. The columns are: ${this.columns.map((c) => c.label).join(", ") || "none"}. Contact details go through propose_client_details.`);
    const option = col.type === "select" && value ? col.options.find((o) => o.value.toLowerCase() === value.toLowerCase())?.value : value;
    if (option === undefined) throw new Fix(`"${value}" isn't an option for ${col.label}. They are: ${col.options.map((o) => o.value).join(", ")}.`);
    return this.propose({ kind: "set_field", field: col.id, value: option }, picked.map(this.item), { field: col.label });
  }

  private async stopFollowUps(a: Record<string, unknown>) {
    this.allowed("emails");
    const picked = this.pick(list(a.clients));
    const on = new Set((await every<{ client_id: string }>((x, y) => supabaseAdmin.from("crm_followups").select("client_id").eq("agency_id", this.ctx.agency.id).in("status", ["active", "paused"]).order("client_id").range(x, y))).map((f) => f.client_id));
    const running = picked.filter((c) => on.has(c.id));
    if (!running.length) throw new Fix("None of them has follow-up emails running.");
    return this.propose({ kind: "stop_followups" }, running.map(this.item));
  }

  private details(a: Record<string, unknown>) {
    const values = Object.fromEntries((Object.keys(CLIENT_FIELDS) as ClientField[]).filter((k) => typeof a[k] === "string").map((k) => [k, str(a[k])]));
    if (!Object.keys(values).length) throw new Fix("Say which details to set.");
    if (str(a.client)) {
      const [c] = this.pick([str(a.client)]);
      return this.propose({ kind: "save_client", values }, [this.item(c)]);
    }
    if (!values.name && !values.company) throw new Fix("A new client needs a contact name or a company. Ask for it.");
    return this.propose({ kind: "save_client", values }, []);
  }

  /** Runs one tool for the model. What comes back is always text for it to read; nothing in the CRM changes. */
  async use(name: string, input: unknown): Promise<{ content: string; isError?: boolean }> {
    const a = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const run = async () => {
      switch (name) {
        case "find_clients":
          return this.findClients(a);
        case "read_clients":
          return this.readClients(a);
        case "get_agenda":
          return this.agenda(a);
        case "get_calls":
          return this.getCalls(a);
        case "search_notes":
          return this.searchNotes(a);
        case "propose_delete": {
          if (a.what === "clients") {
            this.allowed("delete_clients");
            return this.propose({ kind: "delete_clients" }, this.pick(list(a.refs)).map(this.item));
          }
          const kind = ({ tasks: "task", notes: "note", meetings: "meeting" } as const)[a.what as "tasks"];
          if (!kind) throw new Fix("Say what to delete: clients, tasks, notes or meetings.");
          return this.propose({ kind: `delete_${a.what as "tasks"}` }, this.records(kind, list(a.refs)));
        }
        case "propose_set":
          return this.set(a);
        case "propose_callback": {
          const [c, more] = this.pick([str(a.client)]);
          if (more) throw new Fix("Set callbacks one client at a time.");
          const at = DateTime.fromISO(str(a.at, 16), { zone: this.zone });
          if (!at.isValid || !str(a.at).includes("T")) throw new Fix("Give the time as yyyy-MM-ddTHH:mm.");
          if (at.toMillis() < this.now) throw new Fix("That time has already passed.");
          return this.propose({ kind: "callback", at: at.toFormat("yyyy-MM-dd'T'HH:mm"), note: str(a.note, 2000) }, [this.item(c)], { when: at.toFormat("cccc, LLL d 'at' h:mm a") });
        }
        case "propose_note": {
          const body = str(a.body, 5000);
          if (!body) throw new Fix("Say what the note should say.");
          return this.propose({ kind: "add_note", body }, this.pick(list(a.clients)).map(this.item));
        }
        case "propose_task": {
          const title = str(a.title);
          if (!title) throw new Fix("Say what needs doing.");
          const due = this.day(a.due_on);
          return this.propose({ kind: "add_task", title, dueOn: due.toISODate()! }, this.pick(list(a.clients)).map(this.item), { when: due.toFormat("cccc, LLL d") });
        }
        case "propose_finish_tasks":
          return this.propose({ kind: "finish_tasks" }, this.records("task", list(a.tasks)));
        case "propose_stop_followups":
          return this.stopFollowUps(a);
        case "propose_client_details":
          return this.details(a);
        default:
          throw new Fix("There's no such tool.");
      }
    };
    try {
      return { content: JSON.stringify(await run()) };
    } catch (e) {
      if (e instanceof Fix) return { content: e.message, isError: true };
      console.error("ask migz tool", name, e);
      return { content: "The CRM couldn't look that up just now.", isError: true };
    }
  }
}
