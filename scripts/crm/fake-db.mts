// A tiny stand-in for the database's REST API, in memory: enough of PostgREST for the CRM's reads and writes, so
// tests run the real code without touching the real database. Turns down any filter it doesn't know.
import { randomUUID } from "node:crypto";

export type Row = Record<string, unknown>;
export type Db = Record<string, Row[]>;
export type Reply = { status: number; body: unknown; headers?: Record<string, string> };

const NOT_FILTERS = new Set(["select", "order", "limit", "offset", "columns", "on_conflict"]);
const list = (v: string) => v.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, ""));

function passes(row: Row, key: string, filter: string): boolean {
  if (filter.startsWith("not.")) return !passes(row, key, filter.slice(4));
  const dot = filter.indexOf(".");
  const op = filter.slice(0, dot);
  const want = filter.slice(dot + 1);
  const have = row[key] ?? null;
  const cmp = () => (typeof have === "number" ? have - Number(want) : /^\d{4}-\d\d-\d\dT/.test(want) ? Date.parse(String(have)) - Date.parse(want) : String(have).localeCompare(want));
  switch (op) {
    case "eq":
      return have !== null && String(have) === want;
    case "neq":
      return have !== null && String(have) !== want;
    case "is":
      return want === "null" ? have === null : String(have) === want;
    case "in":
      return list(want).includes(String(have));
    case "gt":
      return have !== null && cmp() > 0;
    case "gte":
      return have !== null && cmp() >= 0;
    case "lt":
      return have !== null && cmp() < 0;
    case "lte":
      return have !== null && cmp() <= 0;
    case "ilike": {
      const re = want.replace(/\\([\\%_])|([%_])|([.*+?^${}()|[\]\\])/g, (_, lit, wild, special) => (lit ? `\\${lit}` : wild === "%" ? "[\\s\\S]*" : wild === "_" ? "." : `\\${special}`));
      return have !== null && new RegExp(`^${re}$`, "i").test(String(have));
    }
    default:
      throw new Error(`fake-db: unknown filter ${key}=${filter}`);
  }
}

/** Deleting a client takes its rows with it, like the real foreign keys. */
const CASCADE = ["crm_notes", "crm_tasks", "crm_meetings", "crm_calls", "crm_followups", "crm_followup_emails"];

export function rest(db: Db, method: string, url: URL, headers: Headers, body: string): Reply {
  const name = url.pathname.replace(/^\/rest\/v1\//, "");
  if (name === "rpc/rate_limit_hit") return { status: 200, body: true };
  const table = (db[name] ??= []);
  const one = (headers.get("accept") ?? "").includes("vnd.pgrst.object");
  const send = (rows: Row[], extra: Record<string, string> = {}): Reply =>
    one ? (rows.length === 1 ? { status: 200, body: rows[0] } : { status: 406, body: { code: "PGRST116", details: `The result contains ${rows.length} rows`, message: "Cannot coerce the result to a single JSON object" } }) : { status: 200, body: rows, headers: extra };
  if (method === "POST") {
    const input = JSON.parse(body) as Row | Row[];
    const rows = (Array.isArray(input) ? input : [input]).map((r) => ({ id: name === "crm_notes" ? Date.now() + Math.floor(Math.random() * 1e6) : randomUUID(), created_at: new Date().toISOString(), ...r }));
    // An upsert of a one-row-per-agency table changes the row that's there
    const one = url.pathname.endsWith("/crm_settings") && /merge-duplicates/.test(headers.get("prefer") ?? "");
    for (const row of rows) {
      const had = one && table.find((r) => r.agency_id === row.agency_id);
      if (had) Object.assign(had, row);
      else table.push(row);
    }
    return { ...send(rows), status: 201 };
  }
  const hits = table.filter((r) => [...url.searchParams].every(([k, v]) => NOT_FILTERS.has(k) || passes(r, k, v)));
  if (method === "PATCH") {
    for (const r of hits) Object.assign(r, JSON.parse(body));
    return send(hits);
  }
  if (method === "DELETE") {
    db[name] = table.filter((r) => !hits.includes(r));
    if (name === "crm_clients") for (const t of CASCADE) db[t] = (db[t] ?? []).filter((r) => !hits.some((h) => h.id === r.client_id));
    return send(hits);
  }
  const orders = (url.searchParams.get("order") ?? "").split(",").filter(Boolean).map((o) => o.split("."));
  const sorted = [...hits].sort((a, b) => {
    for (const [k, dir] of orders) {
      const x = a[k] ?? null;
      const y = b[k] ?? null;
      if (x === y) continue;
      const by = x === null ? 1 : y === null ? -1 : x < y ? -1 : 1;
      return dir === "desc" ? -by : by;
    }
    return 0;
  });
  const from = Number(url.searchParams.get("offset") ?? 0);
  // Like the real one, never more than 1,000 rows a read
  const page = sorted.slice(from, from + Math.min(1000, Number(url.searchParams.get("limit") ?? 1000)));
  // Joined clients: "client:crm_clients(...)"
  const joined = /client:crm_clients/.test(url.searchParams.get("select") ?? "") ? page.map((r) => ({ ...r, client: (db.crm_clients ?? []).find((c) => c.id === r.client_id) ?? null })) : page;
  return send(joined, { "content-range": `${from}-${from + page.length - 1}/${hits.length}` });
}
