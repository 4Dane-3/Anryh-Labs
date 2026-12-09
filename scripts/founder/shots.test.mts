// Pure checks for the founder footage studio's shot list: the default list, validating the model's answer,
// tips, statuses and uploads.
import assert from "node:assert/strict";
import { BASE_TIPS, clipProblem, defaultShots, MAX_SHOTS, MIN_SHOTS, mergeTips, SHOTS_SCHEMA, shotProblem, shotStatusFrom, validateShots } from "../../src/lib/founder/shots-core.ts";
import { clinicCopyProblem } from "../../src/lib/verticals.ts";

// The default list: 6 to 8 shots, every field filled, varied framings, clean under the clinic ad rules
const plain = defaultShots();
assert.ok(plain.length >= MIN_SHOTS && plain.length <= MAX_SHOTS, `default list has ${plain.length} shots`);
for (const s of plain) {
  assert.equal(shotProblem(s), null, `default shot "${s.title}" is valid`);
  assert.equal(clinicCopyProblem(s.line), null, `default line "${s.line}" passes the clinic rules`);
}
assert.ok(new Set(plain.map((s) => s.framing)).size >= 5, "framings vary");
assert.ok(new Set(plain.map((s) => s.look)).size >= 4, "looks vary");
assert.ok(plain.some((s) => /Tap Learn More/.test(s.line)), "one shot ends with the call to action");
assert.ok(plain.some((s) => /Walking/i.test(s.framing)) && plain.some((s) => /Seated at desk/.test(s.framing)) && plain.some((s) => /Close-up/.test(s.framing)));
assert.match(plain[0].line, /I'm the surgeon here at our clinic/, "reads fine with nothing known");

// Lines name the clinic, doctor and area when we know them
const named = defaultShots({ clinic: "Northside Hair", name: "Dr. Patel", role: "lead surgeon", area: "Austin" });
assert.match(named[0].line, /I'm Dr\. Patel, lead surgeon at Northside Hair/);
assert.ok(named.some((s) => /consultation in Austin/.test(s.line)));
assert.ok(named.some((s) => /This is Northside Hair/.test(s.line)));

// The default list passes the same validation as the model's answer, and gets the base tips
const validated = validateShots(defaultShots());
assert.ok(validated);
assert.equal(validated!.length, plain.length);
for (const s of validated!) {
  assert.deepEqual(s.tips.slice(0, BASE_TIPS.length), BASE_TIPS, "base tips first");
  assert.ok(s.tips.length > BASE_TIPS.length, "plus the shot's own tip");
  assert.ok(s.tips.some((t) => /9:16/.test(t)) && s.tips.some((t) => /window/.test(t)) && s.tips.some((t) => /eye level/.test(t)) && s.tips.some((t) => /3 takes/.test(t)));
}

// Accepts { shots: [...] } (the schema's shape) and a bare array
assert.ok(validateShots({ shots: defaultShots() }));
assert.deepEqual(SHOTS_SCHEMA.required, ["shots"]);

// Too few shots, or not a list
assert.equal(validateShots({ shots: defaultShots().slice(0, MIN_SHOTS - 1) }), null);
assert.equal(validateShots(null), null);
assert.equal(validateShots("nope"), null);
assert.equal(validateShots({ shots: "nope" }), null);

// Extra shots past the max are dropped
const many = [...defaultShots(), ...defaultShots()];
assert.equal(validateShots(many)!.length, MAX_SHOTS);

// A missing field fails the whole answer (so the defaults are used)
const missing = defaultShots().map((s, i) => (i === 2 ? { ...s, line: "   " } : s));
assert.equal(validateShots(missing), null);
assert.equal(shotProblem({ ...plain[0], look: "" }), "missing look");

// A line that breaks the clinic ad rules fails it too
const banned = defaultShots().map((s, i) => (i === 1 ? { ...s, line: "Tired of your thinning hair? We guarantee results." } : s));
assert.equal(validateShots(banned), null);
assert.equal(validateShots(defaultShots().map((s, i) => (i === 0 ? { ...s, line: "See my before and after." } : s))), null);
assert.equal(validateShots(defaultShots().map((s, i) => (i === 0 ? { ...s, line: "Ask about financing." } : s))), null);

// A line too long for one take
assert.equal(shotProblem({ ...plain[0], line: Array(50).fill("word").join(" ") }), "line too long to say in one take");

// Whitespace is tidied and fields are capped
const messy = validateShots(defaultShots().map((s, i) => (i === 0 ? { ...s, title: "  The   welcome \n", look: "x".repeat(500) } : s)))!;
assert.equal(messy[0].title, "The welcome");
assert.equal(messy[0].look.length, 160);

// Tips: base ones first, repeats dropped (by letters), junk ignored, capped
assert.deepEqual(mergeTips(undefined), BASE_TIPS);
assert.deepEqual(mergeTips(["do 3 takes", "Keep patients out of shot.", 7, ""]), [...BASE_TIPS, "Keep patients out of shot."]);
assert.equal(mergeTips(Array.from({ length: 20 }, (_, i) => `Tip ${i}`)).length, BASE_TIPS.length + 5);

// A shot's status from its clips
const t = (m: number) => new Date(Date.UTC(2026, 11, 9, 12, m)).toISOString();
assert.equal(shotStatusFrom([]), "todo");
assert.equal(shotStatusFrom([{ status: "received", created_at: t(1) }]), "received");
assert.equal(shotStatusFrom([{ status: "retake", created_at: t(1) }]), "retake");
assert.equal(shotStatusFrom([{ status: "retake", created_at: t(1) }, { status: "received", created_at: t(2) }]), "received", "a new take after a retake is back to received");
assert.equal(shotStatusFrom([{ status: "received", created_at: t(1) }, { status: "retake", created_at: t(2) }]), "retake");
assert.equal(shotStatusFrom([{ status: "usable", created_at: t(1) }, { status: "retake", created_at: t(2) }]), "approved", "any usable clip approves the shot");

// Uploads: phone video types only, under 500 MB
assert.equal(clipProblem({ type: "video/quicktime", size: 1000 }), null);
assert.equal(clipProblem({ type: "video/mp4", size: 1000 }), null);
assert.match(clipProblem({ type: "image/jpeg", size: 1000 })!, /video/);
assert.match(clipProblem({ type: "video/mp4", size: 0 })!, /empty/);
assert.match(clipProblem({ type: "video/mp4", size: 501 * 1024 * 1024 })!, /500 MB/);

console.log("founder shots: all checks passed");
