// The video room's rules: which meetings use it, what can be shown, whose document is on screen, where the page sits.
import assert from "node:assert/strict";
import { agreedToRecording, Backlog, clock, CONSENT_TEXT, contain, cover, currentDoc, DOC_ATTRIBUTE, fileProblem, guestIdentity, heard, hostIdentity, isClear, isRecording, layoutFrame, MAX_FILE_BYTES, parseDoc, parseTip, placePage, REC_ATTRIBUTE, recType, roomUrl, theirWords, usesRoom } from "../../src/lib/room/core.ts";

const token = "a".repeat(64);
assert.equal(roomUrl("https://x.com/", token), `https://x.com/meet/${token}/room`);
assert.ok(usesRoom({ token, meeting_url: roomUrl("https://x.com", token) }));
assert.ok(!usesRoom({ token, meeting_url: "https://zoom.us/j/1" }) && !usesRoom({ token, meeting_url: null }));
assert.ok(!usesRoom({ token, meeting_url: roomUrl("https://x.com", "b".repeat(64)) }), "another meeting's room");

assert.equal(fileProblem({ type: "application/pdf", size: 10 }), null);
assert.ok(fileProblem({ type: "application/vnd.ms-powerpoint", size: 10 }));
assert.ok(fileProblem({ type: "constructor", size: 10 }));
assert.ok(fileProblem({ type: "image/png", size: 0 }) && fileProblem({ type: "image/png", size: MAX_FILE_BYTES + 1 }));

// A guest's identity is seen by everyone in the call, so it must not give away their whole id (their key)
const id = "12345678-90ab-cdef-1234-567890abcdef";
assert.ok(!guestIdentity(id).includes("567890abcdef"));

assert.equal(parseDoc("nope"), null);
const wild = parseDoc(JSON.stringify({ at: 1, file: { id: "f", name: "n", mime: "m" }, page: -4, zoom: 99, x: 7, y: "a", free: "yes" }))!;
assert.deepEqual([wild.page, wild.zoom, wild.x, wild.y, wild.free], [1, 4, 1, 0.5, false]);

const person = (identity: string, at: number, name: string | null) => ({ identity, attributes: { [DOC_ATTRIBUTE]: JSON.stringify({ at, file: name && { id: name, name, mime: "application/pdf" }, page: 2, zoom: 1, x: 0.5, y: 0.5, free: false }) } });
assert.equal(currentDoc([person(hostIdentity("a"), 1, "old"), person(hostIdentity("b"), 2, "new")])?.file?.name, "new");
assert.equal(currentDoc([person(hostIdentity("a"), 1, "old"), person(hostIdentity("b"), 2, null)]), null, "closing it closes it for everyone");
assert.equal(currentDoc([person("guest:x", 9, "fake")]), null, "guests can't present");

const box = { w: 1000, h: 500 };
const fit = placePage(box, { w: 100, h: 100 }, 1, 0.5, 0.5);
assert.deepEqual([fit.w, fit.h, fit.left, fit.top], [500, 500, 250, 0]);
const corner = placePage(box, { w: 100, h: 100 }, 4, 0, 0);
assert.ok(Math.abs(corner.left) === 0 && Math.abs(corner.top) === 0, "no gap past the top left");
const end = placePage(box, { w: 100, h: 100 }, 4, 1, 1);
assert.deepEqual([end.left, end.top], [1000 - 2000, 500 - 2000], "no gap past the bottom right");

// ---------- Recording ----------
assert.ok(agreedToRecording(CONSENT_TEXT));
assert.ok(!agreedToRecording("This call may be transcribed and analyzed by AI tools, including outside providers, to assist our team."), "the old notice never said recorded");
assert.deepEqual(recType("video/mp4;codecs=avc1.64001F,mp4a.40.2"), { mime: "video/mp4", ext: "mp4" });
assert.equal(recType("text/html"), null);
assert.equal(recType("constructor"), null);
assert.deepEqual([clock(65), clock(3725), clock(-1)], ["1:05", "1:02:05", "0:00"]);
assert.ok(isRecording([{ identity: hostIdentity("a"), attributes: { [REC_ATTRIBUTE]: "1" } }]));
assert.ok(!isRecording([{ identity: "guest:x", attributes: { [REC_ATTRIBUTE]: "1" } }]), "a guest can't fake the sign");
for (const showing of [true, false])
  for (let n = 1; n <= 9; n++) {
    const { main, tiles } = layoutFrame(1280, 720, n, showing);
    assert.equal(tiles.length, n);
    assert.equal(!!main, showing);
    for (const [i, t] of [...tiles, ...(main ? [main] : [])].entries()) {
      assert.ok(t.w > 0 && t.h > 0 && t.x >= 0 && t.y >= 0 && t.x + t.w <= 1280.01 && t.y + t.h <= 720.01, `${n} people, box ${i} fits`);
      for (const o of tiles.slice(i + 1)) assert.ok(t.x + t.w <= o.x + 0.01 || o.x + o.w <= t.x + 0.01 || t.y + t.h <= o.y + 0.01 || o.y + o.h <= t.y + 0.01, "no overlap");
    }
  }
assert.deepEqual(cover(200, 100, { w: 100, h: 100 }), { x: 50, y: 0, w: 100, h: 100 });
assert.deepEqual(contain(200, 100, { x: 10, y: 10, w: 100, h: 100 }), { x: 10, y: 35, w: 100, h: 50 });

// ---------- The coach's answers, also half-arrived ----------
for (const raw of ["", "NONE", "OBJEC", "PROCESS OBJECTION\n", "DISCOVERY\nWhat"]) assert.equal(parseTip(raw), null);
assert.deepEqual(parseTip("DISCOVERY ASK\nGot it. What"), { kind: "ask", stage: "discovery", say: "Got it. What", why: "" });
assert.deepEqual(parseTip('**Process: Question**\n\n"We can do that."\nThey want proof.'), { kind: "question", stage: "process", say: "We can do that.", why: "They want proof." });
assert.equal(parseTip("OBJECTION\nFair enough.")?.stage, null);
// On phone calls the coach also names the objection, whatever words are in the name
assert.deepEqual(parseTip("**OBJECTION: Has to ask a partner**\nMakes sense.\nBook them both."), { kind: "objection", stage: null, say: "Makes sense.", why: "Book them both.", name: "Has to ask a partner" });
assert.ok(isClear("CLEAR") && isClear("**Clear.**") && !isClear("NONE") && !isClear("OBJECTION: Not clear\nHm."));

// ---------- What the coach hears ----------
const said = [{ who: "us" as const, text: "What made you take this call?", at: 10 }];
const mid = heard(said, { us: { text: "Right", at: 5 }, them: { text: "We get some leads", at: 20 } });
assert.deepEqual(mid.map((l) => l.text), ["Right", "What made you take this call?", "We get some leads"], "an unfinished sentence counts, in order");
assert.equal(heard(said, { us: null, them: { text: " ", at: 1 } }).length, 1);
assert.equal(theirWords(mid), theirWords([{ who: "them", text: "We get some leads.", at: 20 }]), "finishing the sentence isn't new words");

const sound = new Backlog<number>(5);
[1, 2, 3].forEach((n) => sound.add(n)); // before the line is open
assert.deepEqual(sound.next(2), [1, 2]);
assert.deepEqual(sound.next(9), [3]);
sound.resend(); // it dropped before they finished
sound.add(4);
assert.deepEqual(sound.next(9), [1, 2, 3, 4]);
sound.finished();
[5, 6, 7, 8, 9, 10, 11].forEach((n) => sound.add(n));
assert.deepEqual(sound.next(9), [7, 8, 9, 10, 11], "only the latest is kept");
sound.add(12);
assert.deepEqual(sound.next(9), [12], "nothing goes twice");

console.log("video room: ok");
