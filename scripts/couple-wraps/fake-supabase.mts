// A pretend Supabase for trying couple wraps without touching the real database: the couple_wraps table, the
// rate limit, and private storage with upload links. Everything is in memory. node --import tsx scripts/couple-wraps/fake-supabase.mts [port]
import { createServer } from "node:http";

type Row = Record<string, unknown>;
export const rows = new Map<string, Row>();
export const files = new Map<string, { body: Buffer; type: string }>();

const where = (url: URL) => (r: Row) =>
  [...url.searchParams].every(([k, v]) => {
    if (["select", "limit", "order", "columns"].includes(k)) return true;
    if (v.startsWith("eq.")) return String(r[k]) === v.slice(3);
    if (v === "is.null") return r[k] == null;
    if (v.startsWith("lt.")) return String(r[k]) < v.slice(3);
    throw new Error(`fake supabase doesn't know ${k}=${v}`);
  });

export const server = createServer(async (req, res) => {
  const url = new URL(req.url!, "http://x");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
  const send = (code: number, v?: unknown) => res.writeHead(code, { "Content-Type": "application/json", ...cors }).end(v === undefined ? "" : JSON.stringify(v));
  const path = decodeURIComponent(url.pathname);
  const json = () => JSON.parse(body.toString() || "{}");
  if (req.method === "OPTIONS") return send(204);
  if (path === "/rest/v1/rpc/rate_limit_hit") return send(200, true);
  if (path === "/rest/v1/couple_wraps") {
    const match = where(url);
    const one = req.headers.accept?.includes("vnd.pgrst.object");
    const back = req.headers.prefer?.includes("return=representation");
    const now = new Date().toISOString();
    if (req.method === "POST") {
      const r = { page: null, paid_at: null, stripe_session_id: null, email: null, created_at: now, updated_at: now, ...json() };
      rows.set(r.id, r);
      return send(201, back ? [r] : undefined);
    }
    const hit = [...rows.values()].filter(match);
    if (req.method === "PATCH") {
      hit.forEach((r) => Object.assign(r, json()));
      return back ? send(200, hit) : send(204);
    }
    if (req.method === "DELETE") {
      hit.forEach((r) => rows.delete(r.id as string));
      return send(204);
    }
    return one ? (hit[0] ? send(200, hit[0]) : send(406, { code: "PGRST116", details: "0 rows" })) : send(200, hit);
  }
  const S = "/storage/v1/object";
  const B = "couple-wraps/";
  if (path === `${S}/list/couple-wraps`) {
    const { prefix } = json();
    return send(200, [...files].filter(([k]) => k.startsWith(`${prefix}/`)).map(([k, f]) => ({ name: k.slice(prefix.length + 1), id: k, metadata: { size: f.body.length, mimetype: f.type } })));
  }
  if (path.startsWith(`${S}/upload/sign/${B}`)) {
    const name = path.slice(`${S}/upload/sign/${B}`.length);
    if (req.method === "POST") return send(200, { url: `/object/upload/sign/${B}${name}?token=t` });
    files.set(name, { body, type: String(req.headers["content-type"]) });
    return send(200, { Key: name });
  }
  if (path === `${S}/sign/couple-wraps` && req.method === "POST") return send(200, json().paths.map((p: string) => ({ path: p, error: null, signedURL: `/object/sign/${B}${p}?token=t` })));
  if (path === `${S}/couple-wraps` && req.method === "DELETE") {
    for (const p of json().prefixes) files.delete(p);
    return send(200, []);
  }
  if (path.startsWith(`${S}/sign/${B}`)) {
    const f = files.get(path.slice(`${S}/sign/${B}`.length));
    if (!f) return send(404, { error: "not found" });
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const a = m ? Number(m[1]) : 0;
    const b = m?.[2] ? Math.min(Number(m[2]), f.body.length - 1) : f.body.length - 1;
    return res.writeHead(m ? 206 : 200, { "Content-Type": f.type, "Accept-Ranges": "bytes", "Content-Length": b - a + 1, ...(m ? { "Content-Range": `bytes ${a}-${b}/${f.body.length}` } : {}), ...cors }).end(f.body.subarray(a, b + 1));
  }
  if (path === "/test/rows") return send(200, { rows: [...rows.values()], files: [...files].map(([k, f]) => [k, f.type, f.body.length]) });
  send(404, { error: `fake supabase: ${req.method} ${path}` });
});

if (process.argv[1]?.endsWith("fake-supabase.mts")) server.listen(Number(process.argv[2] || 54399), "127.0.0.1", () => console.log("pretend supabase ready"));
