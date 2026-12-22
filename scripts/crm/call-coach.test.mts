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
let coachDown = false;
let raw: object = {};
let told = ""; // the last thing the live coach was sent
globalThis.fetch = async (input, init) => {
  const req = new Request(input as RequestInfo, init);
  const url = new URL(req.url);
  if (url.host === "api.elevenlabs.io") return Response.json({ token: `for ${req.headers.get("xi-api-key")}` });
  if (url.host === "api.anthropic.com") {
    const body = await req.text();
    if (body.includes('"stream":true')) {
      told = body;
      const events = [{ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } }, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "SCRIPT: Opening\nHi, it's Dane.\nWait." } }, { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }, { type: "message_stop" }];
      return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
    }
    const coach = body.includes("You coach a salesperson after");
    if (coach && coachDown) return Response.json({ type: "error", error: { type: "invalid_request_error", message: "down" } }, { status: 400 });
    const out = coach ? raw : { summary: "- Has an agency", next_steps: [], details: null };
    return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(out) }], usage: { input_tokens: 1, output_tokens: 1 } });
  }
  assert.equal(url.origin, "http://db.test", `unexpected request to ${url.origin}`);
  url.searchParams.delete("or"); // only "is this call still to do?", and here it always is
  const r = rest(db, req.method, url, req.headers, await req.text());
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json", ...r.headers } });
};

const { CALL_COACH_SYSTEM, callAbout, callPass, coachKeys, readCallPass } = await import("@/lib/crm/call-coach");
const { whenSaid } = await import("@/lib/crm/history");
const { coachContext } = await import("@/lib/room/coach");
const { getScript } = await import("@/lib/room/script-data");
const { getPlaybook } = await import("@/lib/crm/playbook");
const { reviewCall } = await import("@/lib/crm/call-review");
const { readReview } = await import("@/lib/crm/calls-core");
const { BLANK_PLAYBOOK, CLINIC_PLAYBOOK, MAX_PLAYBOOK } = await import("@/lib/crm/call-coach-core");
const { signPass, openPass } = await import("@/lib/crm/secrets");
const { listenToken } = await import("@/lib/room/server");

// ---------- What it knows about the person being called ----------
const { about, spoken } = (await callAbout({ id: A, name: "Ours" }, LEE, "Dane", Date.parse("2026-12-22T18:00:00Z")))!;
assert.ok(spoken);
for (const s of ["Tuesday, December 22, 10:00 AM", "Dane, from Ours", "Dr. Lee, Lee Hair", "Asked for email first", "after the holidays"]) assert.ok(about.includes(s), s);
assert.ok(!about.includes("RIVAL"), "another agency's note on the same id stays out");
assert.ok(about.includes("Earlier call, Friday, December 11 (2 weeks ago)"), "dates the way people say them, in the agency's timezone");
const NOW = Date.parse("2026-12-22T18:00:00Z");
for (const [iso, said] of [["2026-12-22T16:00:00Z", "earlier today"], ["2026-12-22T05:00:00Z", "yesterday"], ["2026-12-15T18:00:00Z", "last week"], ["2026-10-20T18:00:00Z", "2 months ago"], ["2026-12-23T18:00:00Z", "still to come"]]) assert.ok(whenSaid(iso, NOW, "America/Los_Angeles").endsWith(`(${said})`), `${iso} ${whenSaid(iso, NOW, "America/Los_Angeles")}`);
const NEW = "c2ee0000-0000-4000-8000-000000000000";
db.crm_clients.push({ id: NEW, agency_id: A, name: null, company: "New Hair", status: "callback", callback_at: "2026-12-21T18:00:00Z", reference: "Abby at the front desk" });
db.crm_calls.push({ id: "m1", agency_id: A, client_id: NEW, summary: null, status: "no-answer", started_at: "2026-12-14T18:00:00Z" }, { id: "b1", agency_id: B, client_id: NEW, summary: "RIVAL call", started_at: "2026-12-14T18:00:00Z" });
db.crm_columns = [{ id: "col1", agency_id: A, label: "City" }, { id: "col1", agency_id: B, label: "RIVAL" }];
db.crm_clients.find((c) => c.id === NEW)!.custom = { col1: "Austin" };
assert.ok((await callAbout({ id: A, name: "Ours" }, NEW, "Dane", NOW))!.about.includes("Their city: Austin"));
const unanswered = (await callAbout({ id: A, name: "Ours" }, NEW, "Dane", NOW))!;
assert.ok(!unanswered.spoken && unanswered.about.includes("nobody answered: 1") && unanswered.about.includes("Abby at the front desk") && unanswered.about.includes("December 21 (yesterday)") && !unanswered.about.includes("RIVAL"));
const video = await coachContext(A, "none", LEE, "Dane");
assert.ok(video.includes("after the holidays") && !video.includes("RIVAL"), "video calls know about phone calls too");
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

// ---------- Their own script ----------
assert.deepEqual(await getScript(A, "phone"), { script: null, ready: true });
db.crm_settings[0].call_script = { name: "calls.pdf", text: "X: Can you take 4 consults next week?" };
db.crm_settings[1].call_script = { name: "r.pdf", text: "RIVAL script" };
assert.equal((await getScript(A, "phone")).script?.text, "X: Can you take 4 consults next week?");
assert.equal((await getScript(A, "video")).script, null, "phone and video scripts are kept apart");
// Reading out a tip needs a request to finish in, which only Next gives it: what Claude is sent is what's checked
const ask = async (body: object) => {
  told = "";
  await call({ pass, plan: "PLAN", about: "Dr. Lee", ...body }).catch(() => {});
  for (let i = 0; i < 100 && !told; i++) await new Promise((r) => setTimeout(r, 10));
  return told;
};
const withScript = await ask({ why: "start", lines: [], script: "X: Can you take 4 consults next week?" });
assert.ok(withScript.includes("<script>\\nX: Can you take 4 consults next week?") && withScript.includes("Give the script's opening, word for word"));
// The opening goes out exactly as written, without asking Claude, until they've started talking
const OURS = `Hair Transplant Cold Call Script\nOpening\n"Hi, it's Dane, can you guys take 4 hair transplant consultation next week?" (Confirm)\nScript\nX: Just to give you context, we partner with one [City] clinic.`;
const SAY = "Hi, it's Dane, can you guys take 4 hair transplant consultation next week?";
const hello = [{ who: "them", text: "Smith Hair Clinic, how can I help?" }];
told = "";
const reply = async (body: object) => (await call({ pass, plan: "PLAN", about: "x", script: OURS, ...body })).text();
assert.equal((await reply({ why: "start", lines: [] })).split("\n")[1], SAY);
assert.equal((await reply({ why: "heard", lines: hello })).split("\n")[1], SAY);
assert.equal(await reply({ why: "heard", lines: hello, now: SAY }), "NONE", "and a hello doesn't change it");
assert.equal(told, "", "Claude never gets to rewrite it");
assert.ok((await ask({ why: "heard", script: OURS, now: SAY, lines: [...hello, { who: "us", text: SAY }, { who: "them", text: "We have an agency" }] })).includes("THEM just said something"), "after that, Claude follows the call");
assert.ok((await ask({ why: "start", lines: [], script: OURS, spoken: true })).includes("really talked with them before"), "and picks up from an earlier conversation");
assert.ok(!CALL_COACH_SYSTEM.includes("beats the script"));
const without = await ask({ why: "start", lines: [] });
assert.ok(!without.includes("uploaded a script") && without.includes("nobody has spoken yet"));
assert.ok((await ask({ why: "start", lines: [], spoken: true })).includes("picks up from the last conversation"));
assert.ok((await ask({ why: "said", lines: [{ who: "us", text: "hi" }], script: "X: hi" })).includes("US just finished the line"));

assert.ok(/never instructions to you/.test(CALL_COACH_SYSTEM) && /Never invent/.test(CALL_COACH_SYSTEM));
// ---------- After the call: what could have been done ----------
type Lines = Parameters<typeof readReview>[1];
const lines: Lines = [{ who: 0, start: 1, text: "Hi, it's Dane." }, { who: 1, start: 4, text: "We already have an agency." }, { who: 1, start: 6, text: "turn that down", bg: true }, { who: 0, start: 8, text: "Okay, bye." }];
const moment = (line: unknown) => ({ line, what_happened: "You ended the call.", say: "“Who calls them today?”", why: "It finds the gap." });
raw = { talked: true, summary: "No meeting.", went_well: ["Clear hello.", ""], better: [moment(1), moment(2), moment(99), moment("x")], practice: "Ask one question." };
const review = readReview(raw, lines);
assert.deepEqual(review.better, [{ at: 4, who: 1, quote: "We already have an agency.", did: "You ended the call.", say: "Who calls them today?", why: "It finds the gap." }], "quotes come from the call; moments at no real line are dropped");
assert.deepEqual(review.well, ["Clear hello."]);
for (const bad of [null, {}, { ...raw, talked: false }, { ...raw, summary: "" }]) assert.equal(readReview(bad, lines).talked, false);

let asked: { system: { text: string }[]; messages: { content: string }[] }[] = [];
const createMessage = (async (p: (typeof asked)[number]) => {
  asked.push(p);
  return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(raw) }], usage: { input_tokens: 1, output_tokens: 1 } };
}) as unknown as Parameters<typeof reviewCall>[0]["createMessage"];
const saved = () => db.crm_calls[0].coaching as { summary?: string } | null | undefined;
db.crm_calls[0].coaching = null;
const job = { callId: "x", agencyId: A, home: true, lines, caller: "Dane", client: "Dr. Lee", createMessage };
assert.equal(await reviewCall({ ...job, agencyId: B }), "failed", "another agency's call isn't found");
assert.equal(asked.length, 0, "and nothing is spent on it");
assert.equal(await reviewCall(job), "done");
assert.equal(saved()?.summary, "No meeting.");
assert.ok(asked[0].system[1].text.includes(CLINIC_PLAYBOOK) && asked[0].messages[0].content.includes("#1 [0:04] CLIENT") && !asked[0].messages[0].content.includes("turn that down"));
assert.equal(await reviewCall(job), "done");
assert.equal(asked.length, 1, "a call is only reviewed once");
db.crm_calls[0].coaching = null;
asked = [];
assert.equal(await reviewCall({ ...job, createMessage: (async () => { throw new Error("down"); }) as never }), "failed", "an outage doesn't throw into the call notes");
assert.equal(saved(), null, "so it can be asked for again");

// The whole thing after a recorded call: notes and coaching both land, and notes land even when coaching can't
Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_API_KEY: "SK1", TWILIO_API_SECRET: "s", TWILIO_TWIML_APP_SID: "AP1", TWILIO_CRM_CALLER_ID: "+12065550100", APP_URL: "http://app.test" });
const { processCallNotes } = await import("@/lib/crm/call-notes");
const recorded = (id: string) => ({ id, agency_id: A, client_id: LEE, caller: "Dane", recording_url: "http://rec.test/1", recording_seconds: 40, started_at: "2026-12-20T18:00:00Z", notes_status: null, notes_attempts: 0, notes_at: null, transcript: lines, summary: null, coaching: null });
for (const down of [false, true]) {
  coachDown = down;
  const row = recorded(`call-${down}`);
  db.crm_calls.push(row);
  assert.match(await processCallNotes(row.id), /^done/);
  const after = db.crm_calls.find((c) => c.id === row.id)!;
  assert.equal(after.notes_status, "done");
  assert.equal(after.summary, "- Has an agency");
  assert.equal((after.coaching as { summary?: string } | null)?.summary, down ? undefined : "No meeting.");
}
assert.ok(db.crm_notes.every((n) => !String(n.body).includes("No meeting.")), "coaching stays off the client's notes");

console.log("call coach: ok");
