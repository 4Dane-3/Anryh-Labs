import { clientLabel, STATUS_LABEL, type CrmClient, type CrmColumn } from "@/lib/crm/types";

// Ask Migz's pure parts: the cards it can put up, how a request finds a client, and how an answer is shown.
//
// Migz only looks things up and gets changes ready. Every change is a card (Proposal) whose title, names and count
// are written here from real records, never by the model, and it runs when a person presses its button.

/** One record a card is about. The card shows exactly these, and the button touches exactly these. */
export type Item = { id: string; label: string; detail?: string };

export const CLIENT_FIELDS = { name: "Contact", company: "Company", email: "Email", phone: "Phone", industry: "Industry", reference: "Referred by" } as const;
export type ClientField = keyof typeof CLIENT_FIELDS;

export type Change =
  | { kind: "delete_clients" | "delete_tasks" | "delete_notes" | "delete_meetings" | "finish_tasks" | "stop_followups" }
  /** The status, or one of the agency's own columns by id */
  | { kind: "set_field"; field: string; value: string }
  /** yyyy-MM-ddTHH:mm in the agency's timezone */
  | { kind: "callback"; at: string; note: string }
  | { kind: "add_note"; body: string }
  | { kind: "add_task"; title: string; dueOn: string }
  /** No items = a new client */
  | { kind: "save_client"; values: Partial<Record<ClientField, string>> };
export type ChangeKind = Change["kind"];

export type Proposal = { id: string; change: Change; items: Item[]; title: string; /** What it does, line by line */ lines: string[]; warning?: string; button: string; danger: boolean };
export type AskAnswer = { text: string; /** The clients the answer names, by ref */ clients: Record<string, { id: string; label: string }>; proposals: Proposal[] };
export type AskTurn = { role: "user" | "migz"; text: string; /** What became of the cards on this answer */ cards?: string[] };

/** Changes that go one record at a time are kept to a size that finishes in one go. */
export const MAX_ITEMS = 200;
export const MAX_QUESTION = 2000;
export const MAX_TURNS = 16;
export const MAX_VOICE_SECONDS = 120;
/** Vercel turns away request bodies over 4.5 MB */
export const MAX_VOICE_BYTES = 4_000_000;

const NOUN = { delete_clients: ["client", "clients"], delete_tasks: ["task", "tasks"], delete_notes: ["note", "notes"], delete_meetings: ["meeting", "meetings"], finish_tasks: ["task", "tasks"] } as const;
export const count = (n: number, [one, many]: readonly [string, string]) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const clients = (n: number) => count(n, NOUN.delete_clients);

/** The card for a change: its words come from the change and the records, so it can't say one thing and do another. */
export function describe(id: string, change: Change, items: Item[], names: { field?: string; when?: string } = {}): Proposal {
  const n = items.length;
  const card = (title: string, button: string, lines: string[] = [], extra: { danger?: boolean; warning?: string } = {}): Proposal => ({ id, change, items, title, lines, button, danger: !!extra.danger, warning: extra.warning });
  switch (change.kind) {
    case "delete_clients":
      return card(`Delete ${clients(n)}?`, `Delete ${clients(n)}`, [], { danger: true, warning: "Their notes, calls, tasks and meetings go too. You can undo it for 10 minutes." });
    case "delete_tasks":
    case "delete_notes":
      return card(`Delete ${count(n, NOUN[change.kind])}?`, `Delete ${count(n, NOUN[change.kind])}`, [], { danger: true, warning: "This can't be undone." });
    case "delete_meetings":
      return card(`Delete ${count(n, NOUN.delete_meetings)}?`, `Delete ${count(n, NOUN.delete_meetings)}`, [], { danger: true, warning: "This can't be undone, and nobody gets an email about it." });
    case "finish_tasks":
      return card(`Tick off ${count(n, NOUN.finish_tasks)}?`, "Mark done");
    case "stop_followups":
      return card(`Stop follow-up emails for ${clients(n)}?`, "Stop follow-ups");
    case "set_field": {
      const status = change.field === "status";
      const value = status ? STATUS_LABEL[change.value as keyof typeof STATUS_LABEL] : change.value;
      const field = status ? "Status" : (names.field ?? "Column");
      return card(value ? `Set ${field} to “${value}” for ${clients(n)}?` : `Clear ${field} for ${clients(n)}?`, "Save", [], {
        warning: status && change.value === "client" ? "Their follow-up emails stop." : status && change.value === "lost" ? "Their follow-up emails stop, except a monthly retainer." : undefined,
      });
    }
    case "callback":
      return card("Set a callback?", "Set callback", [`When: ${names.when ?? change.at}`, ...(change.note ? [`Note: ${change.note}`] : [])]);
    case "add_note":
      return card(`Add a note to ${clients(n)}?`, "Add note", [change.body]);
    case "add_task":
      return card(`Add a task for ${clients(n)}?`, "Add task", [change.title, `Due: ${names.when ?? change.dueOn}`]);
    case "save_client": {
      const lines = Object.entries(change.values).map(([k, v]) => `${CLIENT_FIELDS[k as ClientField]}: ${v || "(blank)"}`);
      return n ? card("Change this client's details?", "Save changes", lines) : card("Add a new client?", "Add client", lines);
    }
  }
}

/** The card in a line, for what Migz remembers of the chat. */
export const cardLine = (p: Proposal, result: string) => `${p.title} ${p.items.slice(0, 20).map((i) => i.label).join(", ")}${p.items.length > 20 ? ` and ${p.items.length - 20} more` : ""}${p.lines.length ? ` (${p.lines.join("; ").slice(0, 300)})` : ""} -> ${result}`.trim();

// ---------- Finding clients ----------

/** Short names the model uses for records: the first 8 characters of the id, or all of it when two share those. */
export function shortRefs(ids: string[]): Map<string, string> {
  const seen = new Map<string, number>();
  for (const id of ids) seen.set(id.slice(0, 8), (seen.get(id.slice(0, 8)) ?? 0) + 1);
  return new Map(ids.map((id) => [id, seen.get(id.slice(0, 8)) === 1 ? id.slice(0, 8) : id]));
}

const TITLES = new Set(["dr", "doctor", "mr", "mrs", "ms", "miss", "the", "and", "at", "of"]);
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['’]/g, "");
const wordsOf = (s: string) => plain(s).split(/[^a-z0-9]+/).filter((w) => w && !TITLES.has(w));

/** How alike two words are, 0 to 1, by the letter pairs they share ("li" and "lee" score low, "sara" and "sarah" high). */
function alike(a: string, b: string) {
  if (a === b) return 1;
  const pairs = (s: string) => Array.from({ length: s.length + 1 }, (_, i) => ` ${s} `.slice(i, i + 2));
  const left = pairs(a);
  const right = pairs(b);
  const total = left.length + right.length;
  let same = 0;
  for (const p of left) {
    const i = right.indexOf(p);
    if (i >= 0) {
      same++;
      right.splice(i, 1);
    }
  }
  return (2 * same) / total;
}

type Findable = Pick<CrmClient, "name" | "company" | "email" | "phone">;

/**
 * Clients whose name, company, email or phone holds every word of the text. When none does (a name spelled or heard
 * wrong), the closest few instead, marked so Migz checks before acting.
 */
export function matchClients<T extends Findable>(list: T[], text: string): { found: T[]; close: boolean } {
  const digits = text.replace(/\D/g, "");
  if (digits.length >= 4 && !/[a-z]/i.test(text)) return { found: list.filter((c) => c.phone?.replace(/\D/g, "").includes(digits)), close: false };
  if (text.includes("@")) return { found: list.filter((c) => c.email?.toLowerCase().includes(text.trim().toLowerCase())), close: false };
  const asked = wordsOf(text);
  if (!asked.length) return { found: [], close: false };
  const parts = list.map((c) => ({ c, words: wordsOf(`${c.name ?? ""} ${c.company ?? ""} ${c.email?.split("@")[0] ?? ""}`) }));
  const found = parts.filter(({ words }) => asked.every((a) => words.some((w) => w.startsWith(a)))).map(({ c }) => c);
  if (found.length) return { found, close: false };
  const scored = parts
    .map(({ c, words }) => ({ c, score: asked.reduce((n, a) => n + Math.max(0, ...words.map((w) => alike(a, w))), 0) / asked.length }))
    .filter((s) => s.score >= 0.28)
    .sort((a, b) => b.score - a.score);
  return { found: scored.slice(0, 6).map((s) => s.c), close: true };
}

/** A column by the name a person would call it. */
export const columnNamed = (columns: CrmColumn[], label: string) => columns.find((c) => plain(c.label).trim() === plain(label).trim());

// ---------- The answer on screen ----------

export type Piece = { text: string; bold?: boolean; client?: { id: string; label: string } };

/** Splits a line into plain text, bold, and links to clients. Only clients the server found become links; nothing else does. */
export function pieces(line: string, known: AskAnswer["clients"]): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of line.matchAll(/\[([^\]\n]*)\]\(c:([0-9a-f-]{8,36})\)|\*\*([^*\n]+)\*\*/g)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    if (m[2]) out.push(Object.hasOwn(known, m[2]) ? { text: known[m[2]].label, client: known[m[2]] } : { text: m[1] });
    // A bold client link: the link wins
    else out.push(...(m[3].includes("](c:") ? pieces(m[3], known) : [{ text: m[3], bold: true }]));
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}

export const refsIn = (text: string) => [...new Set([...text.matchAll(/\]\(c:([0-9a-f-]{8,36})\)/g)].map((m) => m[1]))];

/** The chat so far, from the browser: only what it should hold, and only the newest of it. */
export function cleanTurns(raw: unknown): AskTurn[] {
  if (!Array.isArray(raw)) return [];
  const turns = raw.slice(-MAX_TURNS).flatMap((t): AskTurn[] => {
    const r = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    const text = typeof r.text === "string" ? r.text.trim().slice(0, 4000) : "";
    if (!text || (r.role !== "user" && r.role !== "migz")) return [];
    const cards = Array.isArray(r.cards) ? r.cards.filter((c): c is string => typeof c === "string").slice(0, 8).map((c) => c.slice(0, 1200)) : [];
    return [{ role: r.role, text, ...(cards.length ? { cards } : {}) }];
  });
  // A conversation starts with the person
  while (turns.length && turns[0].role !== "user") turns.shift();
  return turns;
}

/** The chat as messages for the model. What happened to a card is told in the next message, not put in Migz's mouth. */
export function toMessages(turns: AskTurn[], question: string, spoken: boolean): { role: "user" | "assistant"; content: string }[] {
  let cards: string[] = [];
  const said = (text: string) => {
    const note = cards.length ? `[From the app: cards on your last answer]\n${cards.map((c) => `- ${c}`).join("\n")}\n\n` : "";
    cards = [];
    return `${note}${text}`;
  };
  const out = turns.map((t) => {
    if (t.role === "user") return { role: "user" as const, content: said(t.text) };
    cards = t.cards ?? [];
    return { role: "assistant" as const, content: t.text };
  });
  return [...out, { role: "user", content: said(spoken ? `[Spoken, so names may be misheard]\n${question}` : question) }];
}

export const labelOf = (c: Pick<CrmClient, "name" | "company">) => {
  const label = clientLabel(c);
  return c.name?.trim() && c.company?.trim() ? `${label} (${c.company.trim()})` : label;
};
