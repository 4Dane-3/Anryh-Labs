// The edit, worked out from what Claude decided: the kept stretches, captions, title, zooms, cards, cut-aways and
// sounds, each on its word. Pure. Claude points at words by number; every time here comes from the transcript, so
// nothing can land at a made-up moment or cut a word in half.
import { H, overlaps, scaleBox, W, FPS, type Box, type SfxKind } from "@/lib/edit/plan";
import { editedLength, toEdited, type Segment, type Word } from "@/lib/edit/words";
import { applySettings, SETTINGS_SCHEMA, type Recipe } from "@/lib/content/recipe";

export const MAX_FINISHED_SECONDS = 180;
const CLIP_SECONDS = 3.8; // the renderer keeps 4 seconds of a long clip

export const SOUND_VOLUMES = ["quiet", "normal", "loud"] as const;
export type SoundVolume = (typeof SOUND_VOLUMES)[number];

export type Direction = {
  title: string; // what to call the video in the list
  hook: string; // the on-screen title
  cut: { from: number; to: number; why: string }[]; // word numbers, both included
  quiet: { clip: number; from: number; to: number }[]; // the part to show of a clip nobody talks in (clips count from 1)
  leave_out: number[]; // clips they asked not to use, counted from 1
  emphasis: number[];
  zooms: number[];
  cards: { word: number; text: string; sub: string }[];
  broll: { word: number; clip: number; seconds: number }[];
  sounds: { word: number; sound: string; after: boolean; volume: SoundVolume }[]; // their own sounds, by id
  recipe: Recipe;
  summary: string;
  couldnt: string[];
};

const int = { type: "integer" } as const;
const str = { type: "string" } as const;
const list = (items: unknown) => ({ type: "array", items });
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
export const DIRECTION_SCHEMA = obj({
  title: str,
  hook: str,
  cut: list(obj({ from: int, to: int, why: str })),
  quiet: list(obj({ clip: int, from: { type: "number" }, to: { type: "number" } })),
  leave_out: list(int),
  emphasis: list(int),
  zooms: list(int),
  cards: list(obj({ word: int, text: str, sub: str })),
  broll: list(obj({ word: int, clip: int, seconds: { type: "number" } })),
  sounds: list(obj({ word: int, sound: int, after: { type: "boolean" }, volume: str })),
  settings: SETTINGS_SCHEMA,
  summary: str,
  couldnt: list(str),
});

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Claude's answer with every number in range. `sounds` are the ids of the sounds it was shown, which it counts from 1. */
export function cleanDirection(raw: unknown, wordCount: number, cutaways: number, base?: Recipe, clips = 1, sounds: string[] = []): Direction {
  const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const ok = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < wordCount;
  const nums = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter(ok))].sort((a, b) => a - b);
  const isClip = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= clips;
  return {
    title: text(d.title, 80) || "Untitled video",
    hook: text(d.hook, 90),
    cut: arr(d.cut).filter((c) => ok(c.from) && ok(c.to) && c.from <= c.to).map((c) => ({ from: c.from as number, to: c.to as number, why: text(c.why, 160) })),
    quiet: arr(d.quiet)
      .filter((q) => isClip(q.clip) && typeof q.from === "number" && typeof q.to === "number" && q.from >= 0 && q.to > q.from)
      .map((q) => ({ clip: q.clip as number, from: q.from as number, to: q.to as number })),
    leave_out: [...new Set((Array.isArray(d.leave_out) ? d.leave_out : []).filter(isClip))],
    emphasis: nums(d.emphasis),
    zooms: nums(d.zooms),
    cards: arr(d.cards).filter((c) => ok(c.word) && text(c.text, 60)).map((c) => ({ word: c.word as number, text: text(c.text, 60), sub: text(c.sub, 80) })),
    broll: arr(d.broll)
      .filter((b) => ok(b.word) && Number.isInteger(b.clip) && (b.clip as number) >= 0 && (b.clip as number) < cutaways)
      .map((b) => ({ word: b.word as number, clip: b.clip as number, seconds: Math.min(CLIP_SECONDS, Math.max(1, Number(b.seconds) || 2.5)) })),
    sounds: arr(d.sounds)
      .filter((s) => ok(s.word) && Number.isInteger(s.sound) && !!sounds[(s.sound as number) - 1])
      .map((s) => ({ word: s.word as number, sound: sounds[(s.sound as number) - 1], after: s.after === true, volume: SOUND_VOLUMES.find((v) => v === s.volume) ?? "normal" })),
    recipe: applySettings(d.settings, base),
    summary: text(d.summary, 600),
    couldnt: (Array.isArray(d.couldnt) ? d.couldnt : []).map((s) => text(s, 200)).filter(Boolean).slice(0, 6),
  };
}

export type Caption = { start: number; end: number; y: number; words: { text: string; start: number; end: number; hot: boolean }[] };
export type ContentPlan = {
  fps: number;
  seconds: number;
  segments: Segment[]; // the kept stretches, as if the clips were one long video
  cuts: { clip: number; from: number; to: number }[]; // the same stretches in each clip's own time (clips from 0)
  eye: { x: number; y: number };
  captions: Caption[];
  title: { text: string; y: number; end: number } | null;
  shots: { start: number; scale: number; still?: boolean }[]; // the framing from each cut on (still: a wide clip, which never zooms)
  pushes: { start: number; end: number; to: number }[]; // a smooth move in on a word, and back out
  cards: { start: number; end: number; y: number; text: string; sub: string }[];
  broll: { index: number; clip: number; start: number; end: number; split: boolean; whole: boolean; overWide: boolean }[]; // whole: a wide cut-away. overWide: it plays over a wide clip
  splitShift: number; // how far the speaker moves down in a split (a wide clip moves to the middle of the bottom half)
  sfx: { kind: SfxKind; at: number }[];
  sounds: { id: string; at: number; volume: SoundVolume }[]; // their own sounds
};

const FILLER = /^(um+|uh+|erm+|hmm+|mm+|uh-huh)[.,!?]*$/i;
// A pause longer than `over` is shortened to about `before` + `after`, so what's left still sounds like a breath
const PAUSE = { tight: { over: 0.25, before: 2 / FPS, after: 4 / FPS }, natural: { over: 0.45, before: 4 / FPS, after: 8 / FPS }, relaxed: { over: 0.9, before: 6 / FPS, after: 14 / FPS } } as const;
const NUMBER = /\d|[$%]/;

/** The words that stay: Claude's cuts and the ums taken out. If that would leave fewer than `least`, everything stays. */
export function keptWords(words: Word[], cut: Direction["cut"], least = 3): number[] {
  const gone = new Set<number>();
  for (const c of cut) for (let i = c.from; i <= c.to; i++) gone.add(i);
  const kept = words.map((_, i) => i).filter((i) => !gone.has(i) && !FILLER.test(words[i].word.trim()));
  return kept.length >= Math.min(least, words.length) ? kept : words.map((_, i) => i);
}

/** The stretches of the source to keep, on whole frames so sound, picture and captions can't drift apart. */
export function segmentsFor(words: Word[], kept: number[], maxPause: number, fps: number, sourceSeconds: number, room = { before: 2 / fps, after: 2 / fps }): Segment[] {
  if (!kept.length) return [{ from: 0, to: sourceSeconds }];
  const runs: { first: number; last: number }[] = [];
  for (const i of kept) {
    const run = runs.at(-1);
    if (run && i === run.last + 1 && words[i].start - words[run.last].end <= maxPause) run.last = i;
    else runs.push({ first: i, last: i });
  }
  const out: Segment[] = [];
  for (const r of runs) {
    // Breathing room on each side, never reaching into the word next door (it may be one that was cut)
    const before = r.first > 0 ? words[r.first - 1].end : 0;
    const after = r.last < words.length - 1 ? words[r.last + 1].start : sourceSeconds;
    let from = Math.floor(Math.max(words[r.first].start - room.before, Math.min(before, words[r.first].start), 0) * fps) / fps;
    const to = Math.min(sourceSeconds, Math.ceil(Math.min(words[r.last].end + room.after, Math.max(after, words[r.last].end)) * fps) / fps);
    const prev = out.at(-1);
    if (prev && from < prev.to) from = prev.to;
    if (to - from >= 3 / fps) out.push({ from, to });
  }
  return out.length ? out : [{ from: 0, to: sourceSeconds }];
}

export type Size = { w: number; h: number };
// one uploaded clip, with word times from its own start. whole: the size a wide clip is shown at (null fills the frame)
export type SourceClip = { seconds: number; words: Word[]; whole?: Size | null };

// The most of the height a wide clip takes: it leaves room for a title above and captions below, and fits in half a split
const WHOLE_HEIGHT = 820;
/** A clip wider than tall is shown whole, in the middle of the frame over a blur of itself: its size there. Null for the rest, which fill the frame. */
export function wholeSize(width: number, height: number): Size | null {
  if (width <= height) return null;
  const k = Math.min(W / width, WHOLE_HEIGHT / height);
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { w: even(width), h: even(height) };
}

/**
 * The clips laid end to end in the order they were given, which is the order they play. Every word gets one number
 * across all of them, and a time on that one long video. Offsets sit on whole frames.
 */
export function joinClips(clips: SourceClip[]) {
  let offset = 0;
  let first = 0;
  const parts = clips.map((c) => {
    const seconds = clips.length > 1 ? Math.max(1, Math.floor(c.seconds * FPS + 1e-6)) / FPS : c.seconds;
    const part = { offset, first, seconds, words: c.words.map((w) => ({ ...w, start: Math.min(w.start, seconds), end: Math.min(w.end, seconds) })) };
    offset += seconds;
    first += c.words.length;
    return part;
  });
  return { parts, seconds: offset, words: parts.flatMap((p) => p.words.map((w) => ({ word: w.word, start: w.start + p.offset, end: w.end + p.offset }))) };
}

/** What stays of each clip, in order. Every clip is in the video unless they asked to leave it out. */
function keepFrom(joined: ReturnType<typeof joinClips>, d: Direction) {
  const { parts } = joined;
  const pace = PAUSE[d.recipe.cuts.pace];
  const some = parts.some((_, i) => !d.leave_out.includes(i + 1)); // leaving out everything means nothing was meant
  const kept: number[] = [];
  const cuts: ContentPlan["cuts"] = [];
  const segments: Segment[] = [];
  parts.forEach((p, clip) => {
    if (some && d.leave_out.includes(clip + 1)) return;
    let mine: number[];
    let keep: Segment[];
    if (p.words.length >= 3) {
      mine = keptWords(p.words, d.cut.map((c) => ({ ...c, from: c.from - p.first, to: c.to - p.first })), parts.length > 1 ? 1 : 3);
      keep = segmentsFor(p.words, mine, pace.over, FPS, p.seconds, pace);
    } else {
      // Nobody talks in it: all of it, or the part Claude picked
      const q = d.quiet.find((x) => x.clip === clip + 1);
      const from = q ? Math.floor(q.from * FPS) / FPS : 0;
      const to = q ? Math.min(p.seconds, Math.ceil(q.to * FPS) / FPS) : p.seconds;
      keep = [to - from >= 1 ? { from, to } : { from: 0, to: p.seconds }];
      mine = p.words.map((_, i) => i).filter((i) => p.words[i].start >= keep[0].from && p.words[i].end <= keep[0].to);
    }
    kept.push(...mine.map((i) => i + p.first));
    for (const s of keep) {
      cuts.push({ clip, ...s });
      segments.push({ from: s.from + p.offset, to: s.to + p.offset });
    }
  });
  return { kept, cuts, segments };
}

export function cased(s: string, c: Recipe["captions"]["case"]) {
  return c === "upper" ? s.toUpperCase() : c === "lower" ? s.toLowerCase() : s;
}

/** Roughly how tall a block of text is, and whether it needs a smaller size to fit in `lines`. */
export function fitText(s: string, size: number, width: number, lines: number) {
  let px = size;
  const rows = () => Math.ceil((s.length * px * 0.56) / width);
  const longest = Math.max(1, ...s.split(" ").map((w) => w.length));
  while (px > 30 && (rows() > lines || longest * px * 0.62 > width)) px -= 2;
  return { px, height: Math.max(1, rows()) * px * 1.15 };
}

export const TEXT_WIDTH = W * 0.86;

export function buildContentPlan(input: { clips: SourceClip[]; direction: Direction; faces: Box[]; cutaways?: (Size | null)[]; sounds?: { id: string; seconds: number }[] }): ContentPlan {
  const { direction: d, faces } = input;
  const joined = joinClips(input.clips);
  const { words } = joined;
  const clipOf = (i: number) => joined.parts.findLastIndex((p) => p.first <= i && p.words.length > 0);
  const face = faces[0] ?? null; // the framing follows the first clip with someone in it
  const r = d.recipe;
  const { kept, cuts, segments } = keepFrom(joined, d);
  const seconds = Math.max(1, Math.round(editedLength(segments) * FPS) / FPS);
  const at = (i: number) => Math.min(seconds, toEdited(segments, words[i].start));
  const isKept = new Set(kept);
  const eye = face ? { x: face.x + face.w / 2, y: face.y + face.h * 0.42 } : { x: W / 2, y: H * 0.38 };
  const biggest = r.cuts.punch_zoom === "none" && !d.zooms.length ? 1.05 : Math.max(1.05, r.cuts.zoom);
  // Where the face can be at the closest zoom: text stays off it. The box runs from the top of the hair to just
  // under the chin, so a title may sit on the hair and a caption may touch the chin, never the eyes or mouth.
  // With several clips the text keeps one place, so it has to clear the face in all of them.
  const faceBoxes = faces.map((f) => scaleBox(f, eye, biggest)).map((b) => ({ ...b, y: b.y + b.h * 0.22, h: b.h * 0.7 }));

  // When each stretch starts in the finished video, and whether it's a wide clip
  const starts: { t: number; newClip: boolean; wide: boolean }[] = [];
  let t = 0;
  for (const [i, c] of cuts.entries()) {
    starts.push({ t, newClip: i > 0 && cuts[i - 1].clip !== c.clip, wide: !!input.clips[c.clip].whole });
    t += c.to - c.from;
  }
  const swaps = starts.filter((s, i) => i && s.wide !== starts[i - 1].wide).map((s) => s.t);

  // Cut-aways first: captions move for a split screen
  const broll: ContentPlan["broll"] = [];
  if (r.broll.amount !== "none") {
    for (const b of [...d.broll].sort((x, y) => x.word - y.word)) {
      if (!isKept.has(b.word)) continue;
      const split = r.broll.layout === "split";
      const whole = !!input.cutaways?.[b.clip];
      let start = Math.max(0.5, at(b.word));
      let end = Math.min(seconds - 0.4, start + b.seconds);
      if (split) {
        // Wide and vertical clips sit differently in the bottom half, so a split never runs from one into the other
        const swap = swaps.find((s) => s > start);
        if (swap !== undefined && swap - start < 0.8) start = swap;
        end = Math.min(seconds - 0.4, start + b.seconds, swaps.find((s) => s > start) ?? Infinity);
      }
      if (end - start < 0.8 || (broll.length && start < broll.at(-1)!.end + 0.2)) continue;
      broll.push({ index: broll.length, clip: b.clip, start, end, split, whole, overWide: !!starts.findLast((s) => s.t <= start + 1e-6)?.wide });
    }
  }
  const inSplit = (t: number) => broll.some((b) => b.split && t >= b.start - 0.01 && t < b.end);
  // In a split the top of the head sits just under the middle of the frame
  const splitShift = Math.max(0, H * 0.56 - (face?.y ?? H * 0.22));

  // Text also stays off a wide picture: all of it may matter, like a screen recording's small print
  const used = new Set(cuts.map((c) => c.clip));
  const pictures = [...input.clips.filter((_, i) => used.has(i)).map((c) => c.whole), ...broll.filter((b) => b.whole && !b.split).map((b) => input.cutaways![b.clip])].filter((p) => !!p);
  const keepOff = [...faceBoxes, ...pictures.map((p) => ({ x: (W - p.w) / 2, y: (H - p.h) / 2 - 12, w: p.w, h: p.h + 24 }))];
  const lowest = Math.max(0, ...keepOff.map((b) => b.y + b.h));
  const isClear = (y: number, height: number) => !keepOff.some((b) => overlaps({ x: W * 0.07, y: y * H - height / 2, w: TEXT_WIDTH, h: height }, b));

  // Captions: a few words at a time, broken at the end of a sentence or a breath
  const captions: Caption[] = [];
  if (r.captions.show && words.length >= 3) {
    const size = r.captions.size;
    const room = (TEXT_WIDTH / (size * 0.56)) * 2;
    // Phrases end where a sentence, a breath or a clip does; a long one is split evenly, so no word is left on its own
    const phrases: number[][] = [[]];
    kept.forEach((i, k) => {
      phrases.at(-1)!.push(i);
      const next = kept[k + 1];
      if (next !== undefined && (clipOf(next) !== clipOf(i) || /[.!?]["')]?$/.test(words[i].word) || at(next) - toEdited(segments, words[i].end) > 0.45)) phrases.push([]);
    });
    const groups = phrases.flatMap((p) => {
      for (let n = Math.ceil(p.length / r.captions.words); ; n++) {
        const parts = Array.from({ length: n }, (_, k) => p.slice(Math.round((k * p.length) / n), Math.round(((k + 1) * p.length) / n)));
        if (n >= p.length || parts.every((g) => g.length <= r.captions.words && g.reduce((c, j) => c + words[j].word.length + 1, 0) <= room)) return parts;
      }
    });
    let y = r.captions.y;
    const height = size * 1.15 * 2;
    if (!isClear(y, height)) y = [...[0.02, 0.05, 0.08].map((n) => (lowest + height / 2) / H + n), 0.84, 0.8].find((v) => v <= 0.86 && isClear(v, height)) ?? 0.84;
    const hot = new Set(d.emphasis);
    groups.forEach((g, k) => {
      const start = at(g[0]);
      const said = toEdited(segments, words[g.at(-1)!].end);
      const next = groups[k + 1] ? at(groups[k + 1][0]) : seconds;
      const end = next - said < 0.5 ? next : said + 0.25;
      if (end - start < 2 / FPS) return;
      captions.push({
        start,
        end,
        y: inSplit((start + end) / 2) ? 0.5 : y,
        words: g.map((i) => ({ text: cased(words[i].word.trim(), r.captions.case), start: at(i), end: toEdited(segments, words[i].end), hot: hot.has(i) || (r.captions.highlight === "key_words" && NUMBER.test(words[i].word)) })),
      });
    });
  }

  const capY = captions.find((c) => c.y !== 0.5)?.y ?? null;
  const spot = (wanted: number, height: number) => {
    const clear = (y: number) => y * H - height / 2 >= H * 0.07 && y * H + height / 2 <= H * 0.92 && isClear(y, height) && (capY === null || Math.abs(y - capY) * H > height / 2 + r.captions.size * 1.3);
    return [wanted, 0.15, 0.12, 0.2, 0.25, 0.82, 0.88, 0.6].find(clear) ?? null;
  };
  let title: ContentPlan["title"] = null;
  if (r.title.show && d.hook) {
    const h = fitText(d.hook, r.title.size, TEXT_WIDTH, 3).height + 40;
    title = { text: cased(d.hook, r.title.case), y: spot(r.title.y, h) ?? 0.13, end: r.title.seconds === 0 ? seconds : Math.min(seconds, Math.max(1.2, r.title.seconds)) };
    // A wide cut-away in the top half sits where the title is: the title leaves as it comes in
    const arrives = broll.find((b) => b.split && b.whole)?.start ?? seconds;
    if (r.title.seconds !== 0 && arrives >= 1.2) title.end = Math.min(title.end, arrives);
  }

  // Framing: a jump closer on cuts, and a smooth move in on the words Claude picked
  // (never in a wide clip: closer would push its sides out of view)
  const opening = (start: number, wide: boolean) => ({ start, scale: 1, ...(wide ? { still: true } : {}) });
  const shots: ContentPlan["shots"] = [opening(0, starts[0].wide)];
  const gap = r.cuts.punch_zoom === "lots" ? 0.9 : 2.6;
  for (const { t: s, newClip, wide } of starts.slice(1)) {
    const last = shots.at(-1)!;
    // A new clip always opens on its own framing
    if (newClip) shots.push(opening(s, wide));
    else if (!wide && r.cuts.punch_zoom !== "none") {
      if (s - last.start >= gap && seconds - s > 0.5) shots.push({ start: s, scale: last.scale === 1 ? r.cuts.zoom : 1 });
    }
  }
  const pushes: ContentPlan["pushes"] = [];
  for (const i of d.zooms) {
    if (!isKept.has(i)) continue;
    const start = at(i);
    const shot = shots.findLast((s) => s.start <= start + 0.01)!;
    const nextShot = shots.find((s) => s.start > start + 0.01)?.start ?? seconds;
    // A wide clip, already close, too near the last one, or no time left in the shot
    if (shot.still || shot.scale > 1 || (pushes.length && start < pushes.at(-1)!.end + 0.8) || nextShot - start < 0.7) continue;
    pushes.push({ start, end: Math.min(nextShot, start + 1.8), to: r.cuts.zoom });
  }

  const cards: ContentPlan["cards"] = [];
  if (r.cards.amount !== "none") {
    for (const c of [...d.cards].sort((a, b) => a.word - b.word)) {
      if (!isKept.has(c.word)) continue;
      const start = at(c.word);
      const end = Math.min(seconds, start + 2.4);
      const busy = (title && start < title.end + 0.1) || (cards.length && start < cards.at(-1)!.end + 0.3) || broll.some((b) => b.split && b.start < end && start < b.end);
      const y = spot(0.16, fitText(c.text, 64, TEXT_WIDTH - 100, 2).height + (c.sub ? 50 : 0) + 60);
      if (busy || end - start < 1 || y === null) continue;
      cards.push({ start, end, y, text: c.text, sub: c.sub });
    }
  }

  // Their own sounds, on the words Claude picked. A word that was cut takes its sound with it, but an um is always
  // taken out, so a sound meant for one plays where it was.
  const sounds: ContentPlan["sounds"] = [];
  for (const s of d.sounds.map((s) => ({ ...s, at: soundAt(s) })).sort((a, b) => (a.at ?? 0) - (b.at ?? 0))) {
    if (s.at === null) continue;
    // Early enough to be heard before the video ends
    const heard = Math.min(1.5, input.sounds?.find((x) => x.id === s.sound)?.seconds ?? 0.6);
    const start = Math.max(0, Math.min(s.at, seconds - heard));
    if (!sounds.length || start - sounds.at(-1)!.at >= 0.3) sounds.push({ id: s.sound, at: start, volume: s.volume });
  }
  function soundAt(s: Direction["sounds"][number]): number | null {
    if (isKept.has(s.word)) return s.after ? Math.min(seconds, toEdited(segments, words[s.word].end)) : at(s.word);
    if (d.cut.some((c) => s.word >= c.from && s.word <= c.to)) return null;
    const next = kept.find((i) => i > s.word);
    return next !== undefined && clipOf(next) === clipOf(s.word) ? at(next) : null;
  }

  // Sounds sit on something you can see, and never pile up (theirs go first)
  const wanted: ContentPlan["sfx"] = [];
  if (r.sound.effects !== "none") {
    broll.forEach((b) => wanted.push({ kind: "swoosh", at: Math.max(0, b.start - 0.08) }));
    cards.forEach((c) => wanted.push({ kind: "pop", at: c.start }));
    pushes.forEach((p) => wanted.push({ kind: "whoosh", at: p.start }));
    if (r.sound.effects === "lots") shots.slice(1).forEach((s) => wanted.push({ kind: "click", at: s.start }));
  }
  const sfx: ContentPlan["sfx"] = [];
  for (const s of wanted.sort((a, b) => a.at - b.at)) if ((!sfx.length || s.at - sfx.at(-1)!.at > 0.4) && !sounds.some((x) => Math.abs(x.at - s.at) <= 0.4)) sfx.push(s);

  return { fps: FPS, seconds, segments, cuts, eye, captions, title, shots, pushes, cards, broll, splitShift, sfx, sounds };
}
