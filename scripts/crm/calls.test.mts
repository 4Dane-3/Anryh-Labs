// Pure checks for calling from the CRM: the access token, identities, the TwiML and labels.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { callStatusLabel, clock, dialTwiml, identityFor, memberFromIdentity, sayTwiml, talkShare, voiceAccessToken, waveformPeaks } from "../../src/lib/crm/calls-core.ts";

// Identity round trip (Twilio allows letters, digits, underscores)
const member = "3f2b8c1e-9a4d-4e2f-8b1c-0d9e8f7a6b5c";
const id = identityFor(member);
assert.match(id, /^[A-Za-z0-9_]+$/);
assert.equal(memberFromIdentity(`client:${id}`), member);
assert.equal(memberFromIdentity(id), null, "needs the client: prefix");
assert.equal(memberFromIdentity("client:m_nope"), null);
assert.equal(memberFromIdentity("+12065550142"), null);
assert.equal(memberFromIdentity(undefined), null);

// Access token: HS256 JWT, Twilio's content type, outgoing-only voice grant, signed with the API secret
const now = Date.UTC(2026, 11, 6, 12, 0, 0);
const token = voiceAccessToken({ accountSid: "AC123", apiKey: "SK456", apiSecret: "secret", appSid: "AP789", identity: id, ttlSeconds: 600, now });
const [h, p, sig] = token.split(".");
const header = JSON.parse(Buffer.from(h, "base64url").toString());
const payload = JSON.parse(Buffer.from(p, "base64url").toString());
assert.deepEqual(header, { typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" });
assert.equal(payload.iss, "SK456");
assert.equal(payload.sub, "AC123");
assert.equal(payload.exp - payload.iat, 600);
assert.equal(payload.iat, now / 1000);
assert.equal(payload.jti, `SK456-${now / 1000}`);
assert.deepEqual(payload.grants, { identity: id, voice: { outgoing: { application_sid: "AP789" }, incoming: { allow: false } } });
assert.equal(sig, createHmac("sha256", "secret").update(`${h}.${p}`).digest("base64url"));

// TwiML: dials the number from our caller ID, records both sides from answer, reports status and recording
const t = dialTwiml({ to: "+12065550142", callerId: "+12065550100", base: "https://anryhlabs.com/" });
assert.match(t, /^<\?xml version="1.0" encoding="UTF-8"\?><Response><Dial /);
assert.match(t, /callerId="\+12065550100"/);
assert.match(t, /answerOnBridge="true"/);
assert.match(t, /record="record-from-answer-dual"/);
assert.match(t, /recordingStatusCallback="https:\/\/anryhlabs\.com\/api\/crm\/call\/recording"/);
assert.match(t, /<Number statusCallback="https:\/\/anryhlabs\.com\/api\/crm\/call\/status" statusCallbackEvent="completed">\+12065550142<\/Number>/);
assert.ok(!t.includes("//api"), "no double slash from a trailing slash on the base");
// Escaped, whatever comes in
assert.match(dialTwiml({ to: "<x>", callerId: '"a"&', base: "https://x.co" }), /callerId="&quot;a&quot;&amp;".*&lt;x&gt;/);
assert.equal(sayTwiml("No <number>"), '<?xml version="1.0" encoding="UTF-8"?><Response><Say>No &lt;number&gt;</Say><Hangup/></Response>');

// Labels
assert.equal(callStatusLabel("completed"), "Answered");
assert.equal(callStatusLabel("no-answer"), "No answer");
assert.equal(callStatusLabel("canceled"), "Hung up before answer");
assert.equal(callStatusLabel("weird"), "weird");
assert.equal(clock(75), "1:15");
assert.equal(clock(5), "0:05");
assert.equal(clock(null), "0:00");
assert.equal(clock(3600), "60:00");

// Waveform: one row per channel, each scaled to its own loudest slice, silence stays at 0
const quiet = new Float32Array(800);
const loud = new Float32Array(800);
for (let i = 0; i < 400; i++) loud[i] = i % 2 ? 0.5 : -0.5; // talking in the first half only
for (let i = 400; i < 800; i++) quiet[i] = i % 2 ? 0.01 : -0.01; // much quieter, second half only
const [a, b] = waveformPeaks([loud, quiet], 4);
assert.deepEqual(a, [1, 1, 0, 0]);
assert.deepEqual(b, [0, 0, 1, 1], "each channel scaled on its own");
assert.equal(waveformPeaks([new Float32Array(10)], 5)[0].every((v) => v === 0), true, "silence is flat");
assert.equal(waveformPeaks([new Float32Array(3)], 8)[0].length, 8, "more slices than samples still fills");
assert.deepEqual(talkShare([a, b]), [50, 50]);
assert.deepEqual(talkShare([[1, 1, 0.1], [0.9, 0, 0]]), [67, 33]);
assert.equal(talkShare([[0.1], [0.2]]), null);

console.log("crm calls: ok");
