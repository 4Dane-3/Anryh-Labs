// The Content tab's pure parts: style links, the style settings, and the edit plan worked out from Claude's decisions.
//   npx tsx --tsconfig ./tsconfig.json scripts/crm/content.test.mts
import assert from "node:assert/strict";
import { buildContentPage } from "@/lib/content/composition";
import { buildContentPlan, cleanDirection, DIRECTION_SCHEMA, fitText, joinClips, keptWords, segmentsFor, TEXT_WIDTH } from "@/lib/content/plan";
import { applySettings, BUILT_IN, clampRecipe, SETTINGS_LIST, type Recipe } from "@/lib/content/recipe";
import { BUILT_IN_STYLES, builtInStyle, moved, shrinkTo, soundProblem, STORAGE_BYTES, styleLink, videoProblem } from "@/lib/content/types";
import { H, W } from "@/lib/edit/plan";
import { wholeSize } from "@/lib/content/plan";

// A busy style, like one learned from a reel: the built-in ones leave most of this off
const CLEAN: Recipe = {
  ...BUILT_IN.natural,
  captions: { ...BUILT_IN.natural.captions, y: 0.72, words: 3, weight: 800, size: 72, highlight: "key_words", highlight_color: "#FFD84D", animation: "pop" },
  title: { ...BUILT_IN.natural.title, show: true, size: 64, background: "box" },
  cuts: { pace: "tight", punch_zoom: "some", zoom: 1.12, slow_push: true },
  cards: { ...BUILT_IN.natural.cards, amount: "some" },
  sound: { effects: "some", music: "none" },
};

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
// Big clips shrink to fit in storage, keep their shape, and never grow
assert.deepEqual(shrinkTo({ width: 2160, height: 3840, seconds: 9.45 }), { width: 1080, height: 1920, bitrate: 8_000_000 });
assert.deepEqual(shrinkTo({ width: 640, height: 360, seconds: 9 }), { width: 640, height: 360, bitrate: 8_000_000 });
assert.equal(shrinkTo({ width: 3840, height: 2160, seconds: 300 })!.height, 720);
for (const seconds of [10, 77, 200, 350]) assert.ok(((shrinkTo({ width: 2482, height: 1530, seconds })!.bitrate + 128_000) * seconds) / 8 < STORAGE_BYTES * 0.9);
assert.equal(shrinkTo({ width: 1920, height: 1080, seconds: 900 }), null);
assert.match(videoProblem({ type: "image/png", size: 10 })!, /MP4/);

// Settings: anything comes out drawable, and nothing but a colour gets into the CSS
assert.deepEqual(clampRecipe(null), BUILT_IN.natural);
assert.deepEqual(clampRecipe(CLEAN), CLEAN);
const wild = clampRecipe({ captions: { y: 9, words: 900, font: "Comic Sans", color: "red;}</style><script>", size: NaN, highlight: "nope" }, cuts: { zoom: 50 }, look: "x" });
assert.equal(wild.captions.y, 0.86);
assert.equal(wild.captions.words, 8);
assert.equal(wild.captions.font, "Inter");
assert.equal(wild.captions.color, "#FFFFFF");
assert.equal(wild.cuts.zoom, 1.4);
assert.equal(wild.look, "none");
// Claude's changes: only what's named moves, in the right type, and nonsense is left out
const set = (...c: [string, unknown][]) => applySettings(c.map(([setting, value]) => ({ setting, value })), CLEAN);
assert.deepEqual(set(), CLEAN);
assert.deepEqual(applySettings("nope", CLEAN), CLEAN);
assert.deepEqual(set(["captions.size", "90"], ["title.show", "true"], ["look", "Moody"], ["captions.font", "poppins"], ["cuts.zoom", "9"]), { ...CLEAN, captions: { ...CLEAN.captions, size: 90, font: "Poppins" }, title: { ...CLEAN.title, show: true }, look: "moody", cuts: { ...CLEAN.cuts, zoom: 1.4 } });
assert.deepEqual(set(["captions", "x"], ["captions.nope", "1"], ["__proto__.x", "1"], ["captions.__proto__", "1"], ["look.x", "1"], ["captions.size", "big"], ["captions.size", ""], ["captions.show", "maybe"], ["captions.color", "red;}"], ["sound.music", "techno"], ["captions.words", 3]), CLEAN);
assert.equal(SETTINGS_LIST.split("\n").length, Object.values(CLEAN).reduce((n, g) => n + (typeof g === "object" ? Object.keys(g).length : 1), 0), "every setting is named for Claude");
assert.match(SETTINGS_LIST, /^captions\.case: as_spoken \| upper \| lower$/m);
// The answer format stays small: a big one is turned down by the API, and then nothing gets edited
assert.ok(JSON.stringify(DIRECTION_SCHEMA).length < 2200 && !JSON.stringify(DIRECTION_SCHEMA).includes("enum"));

// A transcript: one word every 0.4s (0.3s long), an "um", a retake, and a 1s pause
const said = "So today um I want I want to show you our new clinic. It has 3 rooms. Come and see us.".split(" ");
let t = 0.5;
const words = said.map((word) => {
  const w = { word, start: t, end: t + 0.3 };
  t += /\.$/.test(word) ? 1.3 : 0.4;
  return w;
});
const total = t + 0.5;
const raw = { title: "Clinic tour", hook: "See our new clinic", cut: [{ from: 3, to: 4, why: "retake" }, { from: 99, to: 120, why: "not there" }], emphasis: [11, 400, -1, 1.5], zooms: [14], cards: [{ word: 14, text: "3 rooms", sub: "" }, { word: 2, text: "on a cut word", sub: "" }], broll: [{ word: 10, clip: 0, seconds: 99 }, { word: 16, clip: 7, seconds: 2 }], settings: [], summary: "s", couldnt: ["Add a logo"] };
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
const plan = buildContentPlan({ clips: [{ words, seconds: total }], direction: d, faces: [face] });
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
const close = buildContentPlan({ clips: [{ words, seconds: total }], direction: d, faces: [selfie] });
assert.equal(close.cards.length, 1, "the card finds a spot");
assert.ok(close.captions.every((c) => c.y <= 0.78));

// Split screen, all styles of caption, and text that tries to be code
const split = buildContentPlan({ clips: [{ words, seconds: total }], direction: { ...d, hook: `</div><script>alert("x")</script>`, recipe: clampRecipe({ ...CLEAN, broll: { amount: "lots", layout: "split" }, captions: { ...CLEAN.captions, highlight: "spoken_word", highlight_box: true, reveal: "word_by_word" } }) }, faces: [face] });
assert.ok(split.broll[0].split && split.splitShift > 0);
assert.ok(split.captions.some((c) => c.y === 0.5) && split.captions.some((c) => c.y > 0.5), "captions move to the seam while split");
const html = buildContentPage(split, CLEAN, { captions: [400, 700], title: [400] });
const wordwise = buildContentPage(split, clampRecipe({ ...CLEAN, captions: { ...CLEAN.captions, reveal: "word_by_word" } }), { captions: [400], title: [400] });
assert.match(wordwise, /\.cap span\{[^}]*opacity:0/, "a word is hidden until it's said");
assert.ok(!html.includes("<script>alert"), "on-screen text is escaped");

// Nobody talking: the whole video, no captions
const quiet = buildContentPlan({ clips: [{ words: [], seconds: 12 }], direction: cleanDirection({}, 0, 0), faces: [] });
assert.equal(quiet.seconds, 12);
assert.equal(quiet.captions.length, 0);

const long = fitText("Supercalifragilisticexpialidocious", 150, TEXT_WIDTH, 2);
assert.ok(long.px < 60, "one long word shrinks to fit");
// Several clips: they play in the order given, whatever was decided about each
assert.deepEqual(moved(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
assert.deepEqual(moved(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
assert.deepEqual(moved(["a", "b"], 0, -1), ["a", "b"], "the first can't go earlier");
const talk = (line: string) => line.split(" ").map((word, i) => ({ word, start: 0.5 + i * 0.4, end: 0.8 + i * 0.4 }));
const one = { seconds: 4.017, words: talk("First we say hello um there.") };
const silent = { seconds: 9, words: [] };
const three = { seconds: 3.5, words: talk("Now this one is last.") };
const order = (clips: (typeof one)[], decided: object) => buildContentPlan({ clips, direction: cleanDirection(decided, clips.reduce((n, c) => n + c.words.length, 0), 0, BUILT_IN.natural, clips.length), faces: [face, { ...face, y: 700 }] });
const joined = order([one, silent, three], { quiet: [{ clip: 2, from: 2, to: 5 }, { clip: 9, from: 0, to: 3 }] });
assert.deepEqual([...new Set(joined.cuts.map((c) => c.clip))], [0, 1, 2], "clip 1, then 2, then 3");
assert.ok(joined.cuts.every((c, i) => !i || c.clip > joined.cuts[i - 1].clip || (c.clip === joined.cuts[i - 1].clip && c.from >= joined.cuts[i - 1].to - 1e-9)), "and never back again");
assert.deepEqual(joined.cuts.filter((c) => c.clip === 1), [{ clip: 1, from: 2, to: 5 }], "the part picked from a clip nobody talks in");
for (const c of joined.cuts) for (const v of [c.from, c.to]) assert.ok(Math.abs(v * 30 - Math.round(v * 30)) < 1e-6, "on a whole frame");
assert.ok(Math.abs(joined.cuts.reduce((n, c) => n + c.to - c.from, 0) - joined.seconds) < 1e-6);
assert.equal(joined.captions.flatMap((c) => c.words.map((w) => w.text)).join(" "), "First we say hello there. Now this one is last.");
assert.deepEqual(order([{ seconds: 3.5, words: talk("And this is the last clip.") }], {}).captions.map((c) => c.words.length), [3, 3], "a long phrase splits evenly, with no word left on its own");
const quietAt = joined.cuts.filter((c) => c.clip === 0).reduce((n, c) => n + c.to - c.from, 0);
assert.ok(joined.captions.every((c) => c.end <= quietAt + 0.3 || c.start >= quietAt + 3 - 0.01), "no captions over the quiet clip");
assert.ok(joined.captions.every((c) => c.y * H - 54 * 1.15 > 700 + face.h * 0.85), "captions clear the face in every clip");
assert.deepEqual([...new Set(order([three, silent, one], {}).cuts.map((c) => c.clip))], [0, 1, 2]);
assert.match(order([three, silent, one], {}).captions[0].words[0].text, /Now/, "swapped clips swap in the video");
// Cutting everything in a clip doesn't lose it; being asked to leave one out does
const all = { cut: [{ from: 6, to: 10, why: "repeat" }] };
assert.deepEqual([...new Set(order([one, three], all).cuts.map((c) => c.clip))], [0, 1]);
assert.deepEqual([...new Set(order([one, silent, three], { leave_out: [2, 2, 7] }).cuts.map((c) => c.clip))], [0, 2]);
assert.equal(new Set(order([one, three], { leave_out: [1, 2] }).cuts.map((c) => c.clip)).size, 2, "never leaves out everything");
assert.equal(joinClips([one, three]).words[6].word, "Now", "words are numbered across the clips");
// A zoomed-in shot never carries into the next clip
const zoomed = buildContentPlan({ clips: [{ words, seconds: total }, three], direction: { ...d, recipe: CLEAN }, faces: [face] });
const second = zoomed.cuts.filter((c) => c.clip === 0).reduce((n, c) => n + c.to - c.from, 0);
assert.ok(zoomed.shots.some((s) => Math.abs(s.start - second) < 1e-6 && s.scale === 1));

// Wide clips: shown whole in the middle, with the text off them and no zoom. Vertical and square ones fill the frame
assert.equal(wholeSize(2160, 3840), null);
assert.equal(wholeSize(1080, 1080), null);
assert.deepEqual(wholeSize(1920, 1080), { w: 1080, h: 608 });
for (const [w, h] of [[2482, 1530], [1920, 1080], [1024, 768], [1100, 1080], [3440, 1440], [640, 360]]) {
  const s = wholeSize(w, h)!;
  assert.ok(s.w <= W && s.h <= 820 && s.w % 2 === 0 && s.h % 2 === 0 && Math.abs(s.w / s.h - w / h) < 0.01, `${w}x${h} keeps its shape and fits`);
}
const screen = wholeSize(2482, 1530)!;
const offPicture = (y: number, height: number, p = screen) => y * H - height / 2 >= (H + p.h) / 2 || y * H + height / 2 <= (H - p.h) / 2;
const busy: Recipe = { ...CLEAN, cuts: { ...CLEAN.cuts, punch_zoom: "lots" }, captions: { ...CLEAN.captions, y: 0.5 } };
const mixed = (clips: Parameters<typeof buildContentPlan>[0]["clips"], recipe = busy, cutaways?: ReturnType<typeof wholeSize>[]) => buildContentPlan({ clips, direction: { ...d, recipe }, faces: [face], cutaways });
const wideFirst = mixed([{ words, seconds: total, whole: screen }, three]);
assert.deepEqual([...new Set(wideFirst.cuts.map((c) => c.clip))], [0, 1]);
const swap = wideFirst.cuts.filter((c) => c.clip === 0).reduce((n, c) => n + c.to - c.from, 0);
assert.ok(wideFirst.shots[0].still && wideFirst.shots.filter((s) => s.start < swap - 1e-6).length === 1 && !wideFirst.pushes.length, "a wide clip never zooms");
assert.ok(wideFirst.shots.some((s) => Math.abs(s.start - swap) < 1e-6 && !s.still), "the vertical clip after it can");
assert.ok(wideFirst.captions.length && wideFirst.captions.every((c) => offPicture(c.y, CLEAN.captions.size * 2.3)), "captions off the wide picture");
assert.ok(wideFirst.cards.every((c) => offPicture(c.y, 150)) && offPicture(wideFirst.title!.y, 80));
assert.ok(buildContentPage(wideFirst, busy, { captions: [700], title: [700] }).includes('tl.set("#creep",{scale:1},0)'), "no slow push either");
assert.ok(mixed([{ words, seconds: total }, three]).captions.every((c) => c.y === mixed([{ words, seconds: total }]).captions[0].y), "vertical clips are as before");
// Wide cut-aways: whole too, with no creep in and the captions below
const cutaway = mixed([{ words, seconds: total }], busy, [screen]);
assert.ok(cutaway.broll[0].whole && cutaway.captions.every((c) => offPicture(c.y, CLEAN.captions.size * 2.3)));
assert.ok(!buildContentPage(cutaway, busy, { captions: [700], title: [700] }).includes("scale:1.07"));
// A split over a wide clip moves it to the middle of the bottom half, and stops where a vertical one starts
const halves = clampRecipe({ ...busy, broll: { amount: "lots", layout: "split" } });
const late = { ...d, recipe: halves, broll: [{ word: 18, clip: 0, seconds: 3.8 }] };
const splitWide = buildContentPlan({ clips: [{ words, seconds: total, whole: screen }, three], direction: late, faces: [face] });
assert.ok(splitWide.broll.length === 1 && splitWide.broll[0].overWide !== splitWide.broll[0].start >= swap - 1e-6);
assert.ok(splitWide.broll.every((b) => b.start >= swap - 1e-6 || b.end <= swap + 1e-6));
assert.ok(buildContentPage(mixed([{ words, seconds: total, whole: screen }], halves), halves, { captions: [700], title: [700] }).includes(`"#stage",{y:${H / 4},`));
const shared = mixed([{ words, seconds: total }], halves, [screen]);
assert.ok(shared.title!.end <= shared.broll[0].start + 1e-6, "the title is gone before a wide cut-away takes the top half");

// Their own sounds: on the words picked, in the built-in styles too
assert.equal(soundProblem({ type: "audio/mpeg", size: 10 }), null);
assert.ok(soundProblem({ type: "video/mp4", size: 10 }) && soundProblem({ type: "toString", size: 10 }) && soundProblem({ type: "audio/wav", size: 0 }) && soundProblem({ type: "audio/wav", size: 11 * 1024 * 1024 }));
const spoken = [...talk("I spoken um the wrong name there."), ...talk("Then I fixed it.").map((w) => ({ ...w, start: w.start + 4, end: w.end + 4 }))];
const buzz = [{ id: "buzzer", seconds: 1 }, { id: "ding", seconds: 0.5 }];
const play = (sounds: unknown[], more = {}, clips = [{ words: spoken, seconds: 7 }]) => {
  const direction = cleanDirection({ sounds, ...more }, joinClips(clips).words.length, 0, BUILT_IN.natural, clips.length, buzz.map((b) => b.id));
  return { direction, plan: buildContentPlan({ clips, direction, faces: [], sounds: buzz }) };
};
const s1 = (word: number, sound = 1, after = true, volume = "normal") => ({ word, sound, after, volume });
assert.deepEqual(play([s1(5), s1(5, 3), s1(5, 0), s1(99), s1(-1), { word: 5 }]).direction.sounds, [{ word: 5, sound: "buzzer", after: true, volume: "normal" }], "only sounds and words that exist");
assert.equal(play([s1(5, 1, true, "deafening")]).direction.sounds[0].volume, "normal");
const onWord = play([s1(5, 1, false)]).plan.sounds[0].at;
const afterWord = play([s1(5)]).plan.sounds[0].at;
assert.ok(Math.abs(afterWord - onWord - (spoken[5].end - spoken[5].start)) < 1e-6, "after plays it as the word ends");
assert.equal(play([s1(5)], { cut: [{ from: 4, to: 6, why: "" }] }).plan.sounds.length, 0, "a cut moment takes its sound with it");
assert.ok(Math.abs(play([s1(2)]).plan.sounds[0].at - play([s1(3, 1, false)]).plan.sounds[0].at) < 1e-6, "an um is taken out, its sound isn't");
const atEnd = play([s1(spoken.length - 1)]).plan;
assert.ok(atEnd.sounds[0].at <= atEnd.seconds - 1 + 1e-6, "a sound on the last word is heard before the end");
assert.deepEqual(play([s1(6, 2), s1(0, 1, false), s1(6, 1)]).plan.sounds.map((s) => s.id), ["buzzer", "ding"], "in order, never two at once");
assert.equal(play([s1(2)], { leave_out: [1] }, [{ words: spoken.slice(0, 3), seconds: 3 }, { words: spoken, seconds: 7 }]).plan.sounds.length, 0, "a clip left out takes its sounds too");
// A built-in effect gives way to theirs
const noisy = cleanDirection({ broll: [{ word: 14, clip: 0, seconds: 2 }], sounds: [s1(14, 1, false)] }, words.length, 1, CLEAN, 1, ["buzzer"]);
const quieter = buildContentPlan({ clips: [{ words, seconds: total }], direction: noisy, faces: [face], sounds: buzz });
assert.ok(quieter.sounds.length === 1 && quieter.broll.length === 1 && !quieter.sfx.some((s) => Math.abs(s.at - quieter.sounds[0].at) <= 0.4));

// The built-in styles: plain, and nothing that pops, flashes or makes a noise
assert.deepEqual(BUILT_IN_STYLES.map((s) => s.id), Object.keys(BUILT_IN));
assert.equal(builtInStyle("nope"), null);
for (const s of Object.values(BUILT_IN)) {
  assert.deepEqual(clampRecipe(s), s);
  assert.ok(s.captions.animation === "none" && s.captions.highlight === "none" && s.cards.amount === "none" && s.sound.effects === "none" && s.sound.music === "none" && !s.cuts.slow_push && s.cuts.zoom <= 1.08);
}
// A shortened pause still has a breath in it
const breath = (id: keyof typeof BUILT_IN) => {
  const pause = [...talk("One two three."), ...talk("Four five six.").map((w) => ({ ...w, start: w.start + 4, end: w.end + 4 }))];
  const p = buildContentPlan({ clips: [{ words: pause, seconds: 7 }], direction: cleanDirection({}, 6, 0, BUILT_IN[id]), faces: [] });
  return p.cuts[0].to - pause[2].end + (pause[3].start - p.cuts[1].from);
};
assert.ok(breath("quick") > 0.15 && breath("quick") < breath("natural") && breath("natural") > 0.35 && breath("natural") < breath("trim") && breath("trim") < 0.8);

console.log("ok: content (links, settings, cuts on whole words, captions off the face, split, escaping, clips in order, wide clips whole, their own sounds, built-in styles)");
