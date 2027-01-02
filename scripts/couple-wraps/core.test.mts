// What a saved couple wrap may hold. node --import tsx --test scripts/couple-wraps/core.test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkUploads, cleanPage, sampleUrls, wrapHtml } from "../../src/lib/couple-wraps/core.ts";

const page = (over = {}) => ({
  to: "Alex",
  title: "For Alex",
  look: { style: "garden", way: "Rosehip", cast: [{ kind: "cat", coat: "ginger" }, { kind: "duck", coat: "mallard" }], flowers: ["rose"] },
  layout: { preset: "winding", path: "winding", pace: "slow", opening: "bow" },
  songs: { ducks: { name: "Sunday stroll", src: "/wrap/music/ducks.mp3" }, a12345678: { name: "ours" } },
  photos: { s1: { x: 0.4, y: 0.5, zoom: 1, sample: true }, p12345678: { x: 0.5, y: 0.5, zoom: 2, alt: "us" }, x: { zoom: 1 } },
  moments: [
    { id: "a", type: "cover", text: "Our 2026", song: { id: "a12345678", start: "0:25.5", len: 30 } },
    { id: "b", type: "walk", text: "Places", photos: ["p12345678", "s1", "gone"] },
    { id: "c", type: "question", text: "Another year?", song: { id: "ducks", start: "0:00" } },
  ],
  ...over,
});

test("a normal page keeps its words, photos, songs and start times", () => {
  const { page: p, files } = cleanPage(page());
  assert.deepEqual(files.sort(), ["a12345678", "p12345678"]);
  assert.deepEqual(p.moments[0].song, { id: "a12345678", start: "0:25.5", len: 30 });
  assert.deepEqual(p.moments[1].photos, ["p12345678", "s1"]);
  assert.equal(p.photos.x, undefined);
  assert.deepEqual(sampleUrls(p), { s1: "/wrap/stock/s1.jpg" });
});

test("web addresses, styles and unknown fields from the browser are dropped", () => {
  const p = cleanPage(page({ evil: 1, songs: { ducks: { name: "x", src: "https://bad.example/x.mp3" } }, photos: { p12345678: { src: "https://bad.example/x.jpg", x: 99, zoom: "huge" } }, look: { style: 'a" onload="x', css: "body{}" } })).page;
  const all = JSON.stringify(p);
  assert.ok(!all.includes("bad.example") && !all.includes("onload") && !all.includes("body{}") && !all.includes("evil"));
  assert.deepEqual(p.photos.p12345678, { x: 1, y: 0.5, zoom: 1, alt: "", meme: false });
});

test("nothing typed into a page can run as code", () => {
  const nasty = `</script><script>alert(1)</script>"><img src=x onerror=alert(1)>`;
  const p = cleanPage(page({ title: nasty, moments: [{ type: "cover", text: nasty }, { type: "question", text: nasty }] })).page;
  const html = wrapHtml({ page: p, urls: {}, nonce: "n", home: "https://x.test" });
  assert.ok(!html.includes("<script>alert") && !html.includes("<img"));
  assert.equal(html.match(/<\/script>/g)?.length, 2);
});

test("an unfinished page is refused", () => {
  for (const moments of [undefined, [], [{ type: "cover" }], [{ type: "question" }, { type: "cover" }]]) assert.throws(() => cleanPage(page({ moments })), /isn't finished/);
  assert.throws(() => cleanPage(null), /isn't finished/);
});

test("uploads: only photos, songs and videos, within size", () => {
  assert.equal(checkUploads([{ id: "a12345678", type: "audio/mpeg", size: 1e6 }])[0].name, "a12345678.mp3");
  for (const f of [{ id: "p12345678", type: "image/svg+xml", size: 10 }, { id: "../etc", type: "image/png", size: 10 }, { id: "p12345678", type: "text/html", size: 10 }, { id: "p12345678", type: "image/png", size: 0 }, { id: "a12345678", type: "audio/mpeg", size: 16 * 1024 * 1024 }]) assert.throws(() => checkUploads([f]));
  assert.throws(() => checkUploads(Array.from({ length: 61 }, (_, i) => ({ id: `p1234567${i}`, type: "image/png", size: 1 }))), /over 60/);
});
