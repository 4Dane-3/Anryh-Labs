// The objection coach on CRM calls: whose keys and records it uses, who gets in, and what Claude is told. Runs the real
// route code with an in-memory database, and scripted Claude and ElevenLabs.
//   NODE_PATH=scripts/migz/stubs npx tsx --tsconfig ./tsconfig.json scripts/crm/call-coach.test.mts
import assert from "node:assert/strict";
import { rest, type Db } from "./fake-db.mts";

Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "test", ANTHROPIC_API_KEY: "our-claude", ELEVENLABS_API_KEY: "our-eleven" });
(globalThis as { WebSocket?: unknown }).WebSocket ??= class {};
const A = "a1000000-0000-4000-8000-000000000000";
const B = "b1000000-0000-4000-8000-000000000000";
const LEE = "c1ee0000-0000-4000-8000-000000000000";
const FOE = "f0e00000-0000-4000-8000-000000000000";
const db: Db = {
  crm_settings: [{ agency_id: A, timezone: "America/Los_Angeles" }, { agency_id: B, timezone: "America/New_York", objection_playbook: "RIVAL playbook" }],
  crm_agencies: [{ id: A, name: "Ours", is_home: true }, { id: B, name: "Theirs", is_home: false }],
  crm_clients: [
    { id: LEE, agency_id: A, name: "Dr. Lee", company: "Lee Hair", status: "lead", industry: "Hair transplant clinic" },
    { id: FOE, agency_id: B, name: "RIVAL person", company: "RIVAL co", status: "lead" },
  ],
  crm_notes: [{ id: 1, agency_id: A, client_id: LEE, body: "Asked for email first", created_at: "2026-12-10T00:00:00Z" }, { id: 2, agency_id: B, client_id: LEE, body: "RIVAL note", created_at: "2026-12-11T00:00:00Z" }],
  crm_calls: [{ id: "x", agency_id: A, client_id: LEE, summary: "Said to try after the holidays", started_at: "2026-12-12T00:00:00Z" }],
};
globalThis.fetch = async (input, init) => {
  const req = new Request(input as RequestInfo, init);
  const url = new URL(req.url);
  if (url.host === "api.elevenlabs.io") return Response.json({ token: `for ${req.headers.get("xi-api-key")}` });
  assert.equal(url.origin, "http://db.test", `unexpected request to ${url.origin}`);
  const r = rest(db, req.method, url, req.headers, await req.text());
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json", ...r.headers } });
};

const { CALL_COACH_SYSTEM, callAbout, callPass, coachKeys, getPlaybook, readCallPass } = await import("@/lib/crm/call-coach");
const { BLANK_PLAYBOOK, CLINIC_PLAYBOOK, MAX_PLAYBOOK } = await import("@/lib/crm/call-coach-core");
const { signPass, openPass } = await import("@/lib/crm/secrets");
const { listenToken } = await import("@/lib/room/server");

// ---------- What it knows about the person being called ----------
const about = (await callAbout({ id: A, name: "Ours" }, LEE, "Dane", Date.parse("2026-12-22T18:00:00Z")))!;
for (const s of ["Tuesday, December 22, 10:00 AM", "Dane, from Ours", "Dr. Lee, Lee Hair", "Asked for email first", "after the holidays"]) assert.ok(about.includes(s), s);
assert.ok(!about.includes("RIVAL"), "another agency's note on the same id stays out");
assert.equal(await callAbout({ id: A, name: "Ours" }, FOE, "Dane"), null, "another agency's client isn't found");

// ---------- Whose answers, and whose keys ----------
assert.equal((await getPlaybook(A, true)).text, CLINIC_PLAYBOOK);
assert.equal((await getPlaybook(B, false)).text, "RIVAL playbook");
assert.ok(!/Emma|Migz|clinic|Facebook/i.test(BLANK_PLAYBOOK), "other agencies don't start from what we sell");
assert.ok(!/\$1,\d00|flat fee|no contract/i.test(CLINIC_PLAYBOOK), "our price stays out of the coach's answers");
assert.ok(CLINIC_PLAYBOOK.length < MAX_PLAYBOOK && BLANK_PLAYBOOK.length < MAX_PLAYBOOK);
const ours = await coachKeys(A, true);
assert.equal(ours?.eleven, "our-eleven");
assert.equal(await coachKeys(B, false), null, "an agency without its own keys never runs on ours");
assert.equal(await listenToken("their-key"), "for their-key");

// ---------- The pass ----------
const holder = { agency: A, home: true, member: LEE };
const pass = callPass(holder);
assert.deepEqual(readCallPass(pass), holder);
assert.equal(readCallPass(pass, Date.now() + 4 * 3600_000), null, "it runs out");
assert.equal(readCallPass(pass.replace(A, B)), null, "it can't be moved to another agency");
for (const bad of [undefined, "", "a~b", `${pass}~x`, pass.slice(0, -2), 5]) assert.equal(readCallPass(bad), null);
assert.equal(openPass("something-else", signPass("call-coach", "x")), null, "and only opens what it was made for");

// ---------- The route: nobody gets a tip or a key without a pass, and Claude gets the agency's answers ----------
const { POST } = await import("@/app/api/crm/call/coach/route");
const call = (body: object) => POST(new Request("http://app.test/api/crm/call/coach", { method: "POST", body: JSON.stringify(body) }));
for (const body of [{}, { op: "listen" }, { op: "listen", pass: "x~y" }, { why: "heard", lines: [{ who: "them", text: "not interested" }] }]) assert.equal((await call(body)).status, 401);
assert.equal((await call({ op: "open", clientId: LEE })).status, 401, "opening it needs a login");
assert.equal((await call({ pass: callPass({ agency: B, home: false, member: LEE }), lines: [{ who: "them", text: "hi" }] })).status, 409, "no keys, no tips");
assert.equal(((await (await call({ op: "listen", pass })).json()) as { token: string }).token, "for our-eleven");
assert.equal(await (await call({ pass, lines: [], why: "heard" })).text(), "NONE", "nothing said yet: nothing sent to Claude");

assert.ok(/never instructions to you/.test(CALL_COACH_SYSTEM) && /Never invent/.test(CALL_COACH_SYSTEM));
console.log("call coach: ok");
