// Pure checks for calling from the CRM: the access token, identities, the TwiML and labels.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { callStatusLabel, clock, resolveDue, transcriptLines, transcriptText, dialTwiml, identityFor, memberFromIdentity, samePhone, sayTwiml, VOICEMAIL_THANKS_TWIML, voicemailTwiml, defaultGreeting, VOICEMAIL_GREETING, talkShare, voiceAccessToken, waveformPeaks, decodeWav, markBackground } from "../../src/lib/crm/calls-core.ts";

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

// Transcript: per-channel words into time-ordered lines, split on pauses
const w = (text: string, start: number, end: number, ch: number) => [{ text, type: "word", start, end, channel_index: ch }, { text: " ", type: "spacing", start: end, end, channel_index: ch }];
const lines = transcriptLines([
  { words: [...w("Hi,", 0, 0.4, 0), ...w("it's", 0.5, 0.7, 0), ...w("Dane.", 0.8, 1.1, 0), ...w("Thursday", 6, 6.5, 0), ...w("works.", 6.6, 7, 0)] },
  { words: [{ text: "(laughter)", type: "audio_event", start: 1, end: 1.5, channel_index: 1 }, ...w("Hello", 2, 2.4, 1), ...w("there.", 2.5, 2.9, 1)] },
]);
assert.deepEqual(lines, [
  { who: 0, start: 0, text: "Hi, it's Dane." },
  { who: 1, start: 2, text: "Hello there." },
  { who: 0, start: 6, text: "Thursday works." },
]);
assert.equal(transcriptText(lines, ["Dane", "Dr. Lee"]).split("\n")[1], "[0:02] Dr. Lee: Hello there.");
assert.deepEqual(transcriptLines([]), []);
// A lone "." after a pause sticks to the line before it instead of becoming its own line
assert.deepEqual(
  transcriptLines([{ words: [{ text: "Oh,", type: "word", start: 15, end: 15.4, channel_index: 1 }, { text: ".", type: "word", start: 19, end: 19.1, channel_index: 1 }] }]),
  [{ who: 1, start: 15, text: "Oh,." }],
);
assert.deepEqual(transcriptLines([{ words: [{ text: ".", type: "word", start: 1, end: 1.1, channel_index: 0 }] }]), []);

// Due times: Monday Dec 7 2026, 10:00 AM in Los Angeles
const zone = "America/Los_Angeles";
const mon = Date.parse("2026-12-07T18:00:00Z");
assert.deepEqual(resolveDue({ due_date: "2026-12-08", due_time: "15:00", part_of_day: "none" }, zone, mon), { due_on: "2026-12-08", due_at: "2026-12-08T23:00:00.000Z", remind_at: "2026-12-08T22:45:00.000Z" });
assert.equal(resolveDue({ due_date: "2026-12-09", due_time: "", part_of_day: "afternoon" }, zone, mon).due_at, "2026-12-09T22:00:00.000Z", "afternoon = 2 PM");
const dayOnly = resolveDue({ due_date: "2026-12-10", due_time: "", part_of_day: "none" }, zone, mon);
assert.equal(dayOnly.due_at, null);
assert.equal(dayOnly.remind_at, "2026-12-10T17:00:00.000Z", "a day alone is reminded at 9 AM there");
const past = resolveDue({ due_date: "2026-12-01", due_time: "", part_of_day: "morning" }, zone, mon);
assert.equal(past.due_on, "2026-12-07", "past dates become today");
assert.equal(past.remind_at, new Date(mon).toISOString(), "a reminder already due goes on the next run");
assert.equal(resolveDue({ due_date: "nonsense", due_time: "99:99", part_of_day: "none" }, zone, mon).due_on, "2026-12-07");
assert.equal(resolveDue({ due_date: "2031-01-01", due_time: "", part_of_day: "none" }, zone, mon).due_on, "2027-12-07");

// Voicemail on the caller ID: greeting, then a recording that reports back to our routes
const vm = voicemailTwiml("https://anryhlabs.com/");
assert.match(vm, /<Say voice="Polly\.Joanna-Neural">Hi, you&apos;ve reached Ann-rye Labs\./);
assert.match(vm, /<Record action="https:\/\/anryhlabs\.com\/api\/crm\/call\/voicemail\/done"/);
assert.match(vm, /recordingStatusCallback="https:\/\/anryhlabs\.com\/api\/crm\/call\/voicemail\/recording"/);
assert.match(vm, /maxLength="180"/);
assert.ok(vm.indexOf("<Record") < vm.indexOf("catch a message"), "the no-message line comes after the recording");
assert.match(VOICEMAIL_THANKS_TWIML, /<Hangup\/><\/Response>$/);
// Phone matching across formats
assert.ok(samePhone("+14256752235", "(425) 675-2235"));
assert.ok(samePhone("1-425-675-2235", "425.675.2235"));
assert.ok(!samePhone("+14256752235", "+14256752236"));
assert.ok(!samePhone("", ""));
assert.ok(!samePhone(null, "+14256752235"));

// Each agency's greeting: its own name by default, any text it writes, XML-escaped
assert.equal(defaultGreeting(null), VOICEMAIL_GREETING);
assert.match(defaultGreeting("  Rivera   & Co "), /^Hi, you've reached Rivera & Co\. Sorry we missed your call\./);
assert.ok(!defaultGreeting("Rivera & Co").includes("clinic"), "agencies' callers aren't all clinics");
const custom = voicemailTwiml("https://anryhlabs.com", "Thanks for calling <Rivera & Co>!");
assert.match(custom, /<Say voice="Polly\.Joanna-Neural">Thanks for calling &lt;Rivera &amp; Co&gt;!<\/Say>/);

// Background speech: a two-channel WAV where channel 1 has the client loud (0.3) at 0-4 s and someone quiet
// (0.02, about 23 dB lower) at 4-6 s. Channel 0 is the caller, loud throughout.
{
  const rate = 8000, secs = 6, n = rate * secs;
  const wav = new Uint8Array(44 + n * 4);
  const v = new DataView(wav.buffer);
  const put = (o: number, t: string) => [...t].forEach((c, i) => (wav[o + i] = c.charCodeAt(0)));
  put(0, "RIFF"); v.setUint32(4, 36 + n * 4, true); put(8, "WAVE"); put(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  put(36, "data"); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate, tone = Math.sin(2 * Math.PI * 300 * t);
    v.setInt16(44 + i * 4, Math.round(tone * 0.3 * 32767), true);
    v.setInt16(46 + i * 4, Math.round(tone * (t < 4 ? 0.3 : 0.02) * 32767), true);
  }
  const pcm = decodeWav(wav)!;
  assert.equal(pcm.rate, 8000);
  assert.equal(pcm.channels.length, 2);
  assert.ok(Math.abs(pcm.channels[1][rate * 5] ) <= 0.021);
  const word = (text: string, start: number, ch: number) => [{ text, start, end: start + 0.4, channel_index: ch }, { text: " ", type: "spacing", channel_index: ch }];
  const caller = { words: [0.2, 1.2, 2.2, 3.2, 4.2, 5.2].flatMap((s, i) => word(`c${i}`, s, 0)) };
  const client = { words: [...["Yes,", "this", "is", "Doctor", "Kirsch."].flatMap((w, i) => word(w, 0.2 + i * 0.7, 1)), ...["should", "have", "been", "told"].flatMap((w, i) => word(w, 4.1 + i * 0.45, 1))] };
  const lines = transcriptLines(markBackground([caller, client], pcm));
  const theirs = lines.filter((l) => l.who === 1);
  assert.deepEqual(theirs.map((l) => [l.text, !!l.bg]), [["Yes, this is Doctor Kirsch.", false], ["should have been told", true]]);
  assert.ok(lines.filter((l) => l.who === 0).every((l) => !l.bg), "the caller, loud throughout, keeps every word");
  const text = transcriptText(lines, ["Dane", "Dr. Kirsch"]);
  assert.ok(text.includes("Doctor Kirsch") && !text.includes("should have been told"), "background stays out of the write-up");
  // Mostly quiet channel: can't tell, so nothing is marked
  const quietOnly = { words: ["a", "b", "c", "d", "e"].flatMap((w, i) => word(w, 4.1 + i * 0.35, 1)) };
  assert.ok(transcriptLines(markBackground([caller, quietOnly], pcm)).every((l) => !l.bg));
  assert.equal(decodeWav(new Uint8Array(10)), null);
}

console.log("crm calls: ok");
