import type { ClientStatus, CrmColumn, CustomValue } from "@/lib/crm/types";

// What the CRM fills in by itself: which tasks an email settles, the "Called" mark after a call, and the client
// details heard on a call. Pure (the database writes are in auto-update.ts).

// ---------- Tasks an email settles ----------

const EMAIL_VERB = /^(please\s+)?(re-?send|send|e-?mail|reply|write|forward|shoot|follow[\s-]?up)\b/i;
// Something else has to happen for these: a call, a document, or finding out their address
const NOT_AN_EMAIL = /\b(call|phone|ring|text|sms|meet(ing)?|visit|voicemail|invite|proposal|contract|agreement|invoice)\b|\b(get|find|ask for|confirm)\b.*\be-?mail/i;
// Asked for something specific, which only an email someone wrote or checked can answer
const SPECIFIC = /\b(pricing|prices?|quote|examples?|photos?|pictures?|before[\s/-]+(and[\s-]+)?after|case stud(y|ies)|video|deck|numbers|report)\b/i;

/**
 * Is this task done once an email goes out? "Send a follow-up email", "Email Dr. Lee the info", "Follow up with Lee".
 * `automatic` is a follow-up the CRM sends on its own: it doesn't settle a task that asks for something specific.
 */
export function emailSettles(title: string, automatic = false) {
  const t = title.trim();
  return EMAIL_VERB.test(t) && !NOT_AN_EMAIL.test(t) && !(automatic && SPECIFIC.test(t));
}

// ---------- Called ----------

/** Twilio's endings that mean their phone rang (not "failed" or "canceled"). */
export const rang = (callStatus: string | null | undefined) => ["completed", "no-answer", "busy"].includes(callStatus ?? "");

/** An agency's own "Called" column (a checkbox, or a list with a "Called" option), set after a call. */
export function calledValues(columns: CrmColumn[], custom: Record<string, CustomValue>): Record<string, CustomValue> {
  const out: Record<string, CustomValue> = {};
  for (const c of columns) {
    if (c.type === "checkbox" && /^called\??$/i.test(c.label.trim())) {
      if (custom[c.id] !== true) out[c.id] = true;
    } else if (c.type === "select") {
      const called = c.options.find((o) => /^called$/i.test(o.value.trim()));
      const now = custom[c.id];
      if (called && (now == null || now === "" || /^(not (yet )?called|to call|uncalled|new)$/i.test(String(now).trim()))) out[c.id] = called.value;
    }
  }
  return out;
}

// ---------- Details heard on a call ----------

export type CallAnswer = "yes" | "maybe" | "no" | "none";
export type CallDetails = { answer: CallAnswer; contact_name: string; email: string; referred_by: string; fields: { column_id: string; value: string }[] };

const ANSWER_OPTION = { yes: /\byes\b|^interested$/i, maybe: /\bmaybe\b/i, no: /\bno\b|\bnot interested\b/i };

/** The column that holds what they said to us ("Response": Said yes, Said maybe, Said no), if the agency has one. */
export function answerColumn(columns: CrmColumn[]) {
  return columns.find((c) => {
    if (c.type !== "select") return false;
    const has = (r: RegExp) => c.options.some((o) => r.test(o.value));
    // A plain yes/no list ("Runs Meta ads?") isn't about their answer to us
    return has(ANSWER_OPTION.yes) && has(ANSWER_OPTION.no) && (/^(response|answer|interest(ed)?|outcome|reply)\??$/i.test(c.label.trim()) || c.options.some((o) => /^said\b/i.test(o.value)));
  });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const blank = (v: unknown) => v === null || v === undefined || v === "";

/** A value for a column from what was said, or null when it doesn't fit the column's type. */
export function columnValue(col: Pick<CrmColumn, "type" | "options">, raw: string): CustomValue {
  const s = text(raw, 500);
  if (!s) return null;
  switch (col.type) {
    case "checkbox":
      return /^(yes|true)$/i.test(s) ? true : null;
    case "number": {
      const n = Number(s.replace(/[$,\s]/g, ""));
      return Number.isFinite(n) ? n : null;
    }
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
    case "select":
      return col.options.find((o) => o.value.toLowerCase() === s.toLowerCase())?.value ?? null;
    default:
      return s;
  }
}

export type DetailsClient = { name: string | null; email: string | null; reference?: string | null; status: ClientStatus; callback_at?: string | null; custom: Record<string, CustomValue> | null; updated_at: string };

/** Statuses a call may move on its own. A booked meeting, a client or someone already lost stays put. */
const OPEN: readonly ClientStatus[] = ["lead", "called", "contacted", "callback"];

/**
 * What to change on a client after a call, and the lines that say so. Blank fields get filled; what someone typed
 * is never replaced. Their answer (yes / maybe / no) follows the newest call, unless someone edited the client since
 * that call started. A clear no marks them Lost; a callback with a set time marks them Callback.
 */
export function detailChanges(input: { client: DetailsClient; columns: CrmColumn[]; details: CallDetails; callStartedAt: string; callbackAt: string | null; now: number }): { fields: Record<string, unknown>; custom: Record<string, CustomValue>; lost: boolean; lines: string[] } {
  const { client, columns, details, now } = input;
  const had = client.custom ?? {};
  const fields: Record<string, unknown> = {};
  const custom: Record<string, CustomValue> = {};
  const lines: string[] = [];
  const touched = Date.parse(client.updated_at) > Date.parse(input.callStartedAt);

  const name = text(details.contact_name, 200);
  if (name && blank(client.name?.trim())) {
    fields.name = name;
    lines.push(`Contact: ${name}`);
  }
  const email = text(details.email, 200).toLowerCase();
  if (EMAIL.test(email) && blank(client.email?.trim())) {
    fields.email = email;
    lines.push(`Email: ${email} (heard on the call, so check the spelling)`);
  }
  const by = text(details.referred_by, 120);
  if (by && blank(client.reference?.trim())) {
    fields.reference = by;
    lines.push(`Referred by: ${by}`);
  }

  const answerCol = answerColumn(columns);
  if (answerCol && details.answer !== "none" && (blank(had[answerCol.id]) || !touched)) {
    const want = ANSWER_OPTION[details.answer];
    const option = answerCol.options.find((o) => want.test(o.value))?.value;
    if (option && had[answerCol.id] !== option) {
      custom[answerCol.id] = option;
      lines.push(`${answerCol.label}: ${option}`);
    }
  }
  for (const f of details.fields ?? []) {
    const col = columns.find((c) => c.id === f.column_id);
    if (!col || col.id === answerCol?.id || !blank(had[col.id]) || col.id in custom) continue;
    const v = columnValue(col, f.value);
    if (v === null) continue;
    custom[col.id] = v;
    lines.push(`${col.label}: ${v === true ? "Yes" : v}`);
  }

  // Someone who set the status themselves after the call started knows better ("called" is our own mark)
  const statusFree = OPEN.includes(client.status) && (!touched || client.status === "lead" || client.status === "called" || client.status === "contacted");
  const lost = details.answer === "no" && statusFree;
  if (lost) {
    Object.assign(fields, { status: "lost", callback_at: null, callback_reminded_at: null });
    lines.push("Status: Lost");
  } else if (details.answer !== "no" && statusFree && input.callbackAt && Date.parse(input.callbackAt) > now && !(client.callback_at && Date.parse(client.callback_at) > now)) {
    // The task for this call already reminds them, so the callback's own reminder is marked as sent
    Object.assign(fields, { status: "callback", callback_at: input.callbackAt, callback_reminded_at: new Date(now).toISOString() });
    lines.push("Status: Callback");
  }
  return { fields, custom, lost, lines };
}

// ---------- City ----------

/** The client's city from the agency's own "City" column; null when it's blank or a filler ("N/A", "Not listed"). */
export function cityOf(columns: Pick<CrmColumn, "id" | "label">[], custom: Record<string, CustomValue> | null | undefined): string | null {
  const col = columns.find((c) => /^city\b/i.test(c.label.trim()));
  const v = col ? text(custom?.[col.id], 80) : "";
  return !v || /^(n\/?a|none|unknown|not (listed|verified|found|available)|tbd|[-–—?.]+)$/i.test(v) ? null : v;
}
