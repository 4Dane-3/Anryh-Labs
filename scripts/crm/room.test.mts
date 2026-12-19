// The video room's rules: which meetings use it, what can be shown, whose document is on screen, where the page sits.
import assert from "node:assert/strict";
import { currentDoc, DOC_ATTRIBUTE, fileProblem, guestIdentity, hostIdentity, MAX_FILE_BYTES, parseDoc, placePage, roomUrl, usesRoom } from "../../src/lib/room/core.ts";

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
console.log("video room: ok");
