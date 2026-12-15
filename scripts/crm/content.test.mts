// The Content tab's pure parts: style links, the style settings, and the edit plan worked out from Claude's decisions.
//   npx tsx --tsconfig ./tsconfig.json scripts/crm/content.test.mts
import assert from "node:assert/strict";
import { buildContentPage } from "@/lib/content/composition";
import { buildContentPlan, cleanDirection, fitText, keptWords, segmentsFor, TEXT_WIDTH } from "@/lib/content/plan";
import { clampRecipe, CLEAN, RECIPE_SCHEMA } from "@/lib/content/recipe";
import { styleLink, videoProblem } from "@/lib/content/types";
import { H } from "@/lib/edit/plan";

// Links
assert.deepEqual(styleLink("https://www.instagram.com/reel/Dg6Mwjhx8v-/?knvt=abc"), { ok: true, kind: "instagram", url: "https://www.instagram.com/reel/Dg6Mwjhx8v-/" }, "the share code is dropped");
assert.equal(styleLink("instagram.com/reels/Dg6Mwjhx8v-").ok, true);
assert.equal(styleLink("https://www.instagram.com/someone/").ok, false, "a profile isn't a video");
assert.deepEqual(styleLink("https://cdn.example.com/a/clip.mp4?x=1"), { ok: true, kind: "file", url: "https://cdn.example.com/a/clip.mp4?x=1" });
for (const [bad, says] of [["https://www.tiktok.com/@a/video/1", /TikTok/], ["https://youtu.be/abc", /YouTube/], ["not a link", /link/], ["https://evil.com/instagram.com/reel/abcdef", /Instagram reel link/], ["file:///etc/passwd.mp4", /link/]] as const) {
  const r = styleLink(bad);
  assert.ok(!r.ok && says.test(r.error), bad);
}
assert.equal(videoProblem({ type: "video/quicktime", size: 10 }), null);
assert.match(videoProblem({ type: "image/png", size: 10 })!, /MP4/);

// Settings: anything comes out drawable, and nothing but a colour gets into the CSS
assert.deepEqual(clampRecipe(null), CLEAN);
assert.deepEqual(clampRecipe(CLEAN), CLEAN);
const wild = clampRecipe({ captions: { y: 9, words: 900, font: "Comic Sans", color: "red;}</style><script>", size: NaN, highlight: "nope" }, cuts: { zoom: 50 }, look: "x" });
assert.equal(wild.captions.y, 0.86);
assert.equal(wild.captions.words, 8);
assert.equal(wild.captions.font, "Inter");
assert.equal(wild.captions.color, "#FFFFFF");
assert.equal(wild.cuts.zoom, 1.4);
assert.equal(wild.look, "none");
assert.deepEqual(Object.keys((RECIPE_SCHEMA as unknown as { properties: object }).properties), Object.keys(CLEAN), "the schema asks for every setting");

// A transcript: one word every 0.4s (0.3s long), an "um", a retake, and a 1s pause
const said = "So today um I want I want to show you our new clinic. It has 3 rooms. Come and see us.".split(" ");
let t = 0.5;
const words = said.map((word) => {
  const w = { word, start: t, end: t + 0.3 };
  t += /\.$/.test(word) ? 1.3 : 0.4;
  return w;
});
const total = t + 0.5;
const raw = { title: "Clinic tour", hook: "See our new clinic", cut: [{ from: 3, to: 4, why: "retake" }, { from: 99, to: 120, why: "not there" }], emphasis: [11, 400, -1, 1.5], zooms: [14], cards: [{ word: 14, text: "3 rooms", sub: "" }, { word: 2, text: "on a cut word", sub: "" }], broll: [{ word: 10, clip: 0, seconds: 99 }, { word: 16, clip: 7, seconds: 2 }], recipe: CLEAN, summary: "s", couldnt: ["Add a logo"] };
const d = cleanDirection(raw, words.length, 1, CLEAN);
assert.equal(d.cut.length, 1, "a cut outside the transcript is dropped");
assert.deepEqual(d.emphasis, [11]);
assert.deepEqual(d.broll, [{ word: 10, clip: 0, seconds: 3.8 }], "only clips that exist, at most as long as the renderer keeps");

const kept = keptWords(words, d.cut);
assert.ok(!kept.includes(2) && !kept.includes(3) && !kept.includes(4) && kept.includes(5));
assert.equal(keptWords(words, [{ from: 0, to: words.length - 1, why: "" }]).length, words.length, "never cuts everything");
const segs = segmentsFor(words, kept, 0.15, 30, total);
for (const [i, s] of segs.entries()) {
  assert.ok(Math.abs(s.from * 30 - Math.round(s.from * 30)) < 1e-6, "starts on a frame");
  if (i) assert.ok(s.from >= segs[i - 1].to - 1e-9, "no overlap");
  for (const gone of [2, 3, 4]) assert.ok(s.to <= words[gone].start + 1 / 30 || s.from >= words[gone].end - 1 / 30, `word ${gone} isn't heard`);
}
for (const i of kept) assert.ok(segs.some((s) => s.from <= words[i].start + 1e-6 && s.to >= words[i].end - 1e-6), `word ${i} is whole`);

const face = { x: 340, y: 380, w: 400, h: 560 };
const plan = buildContentPlan({ words, sourceSeconds: total, direction: d, face });
assert.ok(plan.seconds < total - 2, "tighter than the footage");
assert.equal(plan.captions.flatMap((c) => c.words).length, kept.length, "every word that's heard is captioned");
assert.ok(plan.captions.every((c, i) => c.end > c.start && c.words.length <= 3 && (!i || c.start >= plan.captions[i - 1].end - 1e-6)));
assert.ok(plan.captions.every((c) => c.y * H - CLEAN.captions.size * 1.15 > face.y + face.h * 0.85), "captions stay under the mouth");
assert.ok(plan.captions.some((c) => c.words.some((w) => w.text === "3" && w.hot)), "numbers stand out");
assert.equal(plan.cards.length, 1, "no card on a word that was cut");
assert.ok(plan.broll.every((b) => b.end <= plan.seconds));
assert.ok(plan.title && plan.title.y * H < face.y, "title above the head");
// A selfie that fills the frame still has room for a card, and the captions stay above the app's own buttons
const selfie = { x: 194, y: 326, w: 692, h: 1000 };
const close = buildContentPlan({ words, sourceSeconds: total, direction: d, face: selfie });
assert.equal(close.cards.length, 1, "the card finds a spot");
assert.ok(close.captions.every((c) => c.y <= 0.78));

// Split screen, all styles of caption, and text that tries to be code
const split = buildContentPlan({ words, sourceSeconds: total, direction: { ...d, hook: `</div><script>alert("x")</script>`, recipe: clampRecipe({ ...CLEAN, broll: { amount: "lots", layout: "split" }, captions: { ...CLEAN.captions, highlight: "spoken_word", highlight_box: true, reveal: "word_by_word" } }) }, face });
assert.ok(split.broll[0].split && split.splitShift > 0);
assert.ok(split.captions.some((c) => c.y === 0.5) && split.captions.some((c) => c.y > 0.5), "captions move to the seam while split");
const html = buildContentPage(split, CLEAN, { captions: [400, 700], title: [400] });
const wordwise = buildContentPage(split, clampRecipe({ ...CLEAN, captions: { ...CLEAN.captions, reveal: "word_by_word" } }), { captions: [400], title: [400] });
assert.match(wordwise, /\.cap span\{[^}]*opacity:0/, "a word is hidden until it's said");
assert.ok(!html.includes("<script>alert"), "on-screen text is escaped");

// Nobody talking: the whole video, no captions
const quiet = buildContentPlan({ words: [], sourceSeconds: 12, direction: cleanDirection({}, 0, 0), face: null });
assert.equal(quiet.seconds, 12);
assert.equal(quiet.captions.length, 0);

const long = fitText("Supercalifragilisticexpialidocious", 150, TEXT_WIDTH, 2);
assert.ok(long.px < 60, "one long word shrinks to fit");
console.log("ok: content (links, settings, cuts on whole words, captions off the face, split, escaping)");
