// The edit, worked out from what Claude decided: the kept stretches, captions, title, zooms, cards, cut-aways and
// sounds, each on its word. Pure. Claude points at words by number; every time here comes from the transcript, so
// nothing can land at a made-up moment or cut a word in half.
import { H, overlaps, scaleBox, W, FPS, type Box, type SfxKind } from "@/lib/edit/plan";
import { editedLength, toEdited, type Segment, type Word } from "@/lib/edit/words";
import { clampRecipe, RECIPE_SCHEMA, type Recipe } from "@/lib/content/recipe";

export const MAX_FINISHED_SECONDS = 180;
const CLIP_SECONDS = 3.8; // the renderer keeps 4 seconds of a long clip

export type Direction = {
  title: string; // what to call the video in the list
  hook: string; // the on-screen title
  cut: { from: number; to: number; why: string }[]; // word numbers, both included
  emphasis: number[];
  zooms: number[];
  cards: { word: number; text: string; sub: string }[];
  broll: { word: number; clip: number; seconds: number }[];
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
  emphasis: list(int),
  zooms: list(int),
  cards: list(obj({ word: int, text: str, sub: str })),
  broll: list(obj({ word: int, clip: int, seconds: { type: "number" } })),
  recipe: RECIPE_SCHEMA,
  summary: str,
  couldnt: list(str),
});

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Claude's answer with every number in range. */
export function cleanDirection(raw: unknown, wordCount: number, clips: number, base?: Recipe): Direction {
  const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const ok = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < wordCount;
  const nums = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter(ok))].sort((a, b) => a - b);
  return {
    title: text(d.title, 80) || "Untitled video",
    hook: text(d.hook, 90),
    cut: arr(d.cut).filter((c) => ok(c.from) && ok(c.to) && c.from <= c.to).map((c) => ({ from: c.from as number, to: c.to as number, why: text(c.why, 160) })),
    emphasis: nums(d.emphasis),
    zooms: nums(d.zooms),
    cards: arr(d.cards).filter((c) => ok(c.word) && text(c.text, 60)).map((c) => ({ word: c.word as number, text: text(c.text, 60), sub: text(c.sub, 80) })),
    broll: arr(d.broll)
      .filter((b) => ok(b.word) && Number.isInteger(b.clip) && (b.clip as number) >= 0 && (b.clip as number) < clips)
      .map((b) => ({ word: b.word as number, clip: b.clip as number, seconds: Math.min(CLIP_SECONDS, Math.max(1, Number(b.seconds) || 2.5)) })),
    recipe: clampRecipe(d.recipe, base),
    summary: text(d.summary, 600),
    couldnt: (Array.isArray(d.couldnt) ? d.couldnt : []).map((s) => text(s, 200)).filter(Boolean).slice(0, 6),
  };
}

export type Caption = { start: number; end: number; y: number; words: { text: string; start: number; end: number; hot: boolean }[] };
export type ContentPlan = {
  fps: number;
  seconds: number;
  segments: Segment[];
  eye: { x: number; y: number };
  captions: Caption[];
  title: { text: string; y: number; end: number } | null;
  shots: { start: number; scale: number }[]; // the framing from each cut on
  pushes: { start: number; end: number; to: number }[]; // a smooth move in on a word, and back out
  cards: { start: number; end: number; y: number; text: string; sub: string }[];
  broll: { index: number; clip: number; start: number; end: number; split: boolean }[];
  splitShift: number; // how far the speaker moves down in a split
  sfx: { kind: SfxKind; at: number }[];
};

const FILLER = /^(um+|uh+|erm+|hmm+|mm+|uh-huh)[.,!?]*$/i;
const PAUSE = { tight: 0.15, natural: 0.35, relaxed: 0.8 } as const;
const NUMBER = /\d|[$%]/;

/** The words that stay: Claude's cuts and the ums taken out. If that would leave nothing, everything stays. */
export function keptWords(words: Word[], cut: Direction["cut"]): number[] {
  const gone = new Set<number>();
  for (const c of cut) for (let i = c.from; i <= c.to; i++) gone.add(i);
  const kept = words.map((_, i) => i).filter((i) => !gone.has(i) && !FILLER.test(words[i].word.trim()));
  return kept.length >= Math.min(3, words.length) ? kept : words.map((_, i) => i);
}

/** The stretches of the source to keep, on whole frames so sound, picture and captions can't drift apart. */
export function segmentsFor(words: Word[], kept: number[], maxPause: number, fps: number, sourceSeconds: number): Segment[] {
  if (!kept.length) return [{ from: 0, to: sourceSeconds }];
  const runs: { first: number; last: number }[] = [];
  for (const i of kept) {
    const run = runs.at(-1);
    if (run && i === run.last + 1 && words[i].start - words[run.last].end <= maxPause) run.last = i;
    else runs.push({ first: i, last: i });
  }
  const handle = 2 / fps;
  const out: Segment[] = [];
  for (const r of runs) {
    // Breathing room on each side, never reaching into the word next door (it may be one that was cut)
    const before = r.first > 0 ? words[r.first - 1].end : 0;
    const after = r.last < words.length - 1 ? words[r.last + 1].start : sourceSeconds;
    let from = Math.floor(Math.max(words[r.first].start - handle, Math.min(before, words[r.first].start), 0) * fps) / fps;
    const to = Math.min(sourceSeconds, Math.ceil(Math.min(words[r.last].end + handle, Math.max(after, words[r.last].end)) * fps) / fps);
    const prev = out.at(-1);
    if (prev && from < prev.to) from = prev.to;
    if (to - from >= 3 / fps) out.push({ from, to });
  }
  return out.length ? out : [{ from: 0, to: sourceSeconds }];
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

export function buildContentPlan(input: { words: Word[]; sourceSeconds: number; direction: Direction; face: Box | null }): ContentPlan {
  const { words, sourceSeconds, direction: d, face } = input;
  const r = d.recipe;
  const kept = keptWords(words, d.cut);
  const segments = segmentsFor(words, words.length >= 3 ? kept : [], PAUSE[r.cuts.pace], FPS, sourceSeconds);
  const seconds = Math.max(1, Math.round(editedLength(segments) * FPS) / FPS);
  const at = (i: number) => Math.min(seconds, toEdited(segments, words[i].start));
  const isKept = new Set(kept);
  const eye = face ? { x: face.x + face.w / 2, y: face.y + face.h * 0.42 } : { x: W / 2, y: H * 0.38 };
  const biggest = r.cuts.punch_zoom === "none" && !d.zooms.length ? 1.05 : Math.max(1.05, r.cuts.zoom);
  // Where the face can be at the closest zoom: text stays off it. The box runs from the top of the hair to just
  // under the chin, so a title may sit on the hair and a caption may touch the chin, never the eyes or mouth.
  const whole = face ? scaleBox(face, eye, biggest) : null;
  const faceBox = whole ? { ...whole, y: whole.y + whole.h * 0.22, h: whole.h * 0.7 } : null;
  const clearOfFace = (y: number, height: number) => !faceBox || !overlaps({ x: W * 0.07, y: y * H - height / 2, w: TEXT_WIDTH, h: height }, faceBox);

  // Cut-aways first: captions move for a split screen
  const broll: ContentPlan["broll"] = [];
  if (r.broll.amount !== "none") {
    for (const b of [...d.broll].sort((x, y) => x.word - y.word)) {
      if (!isKept.has(b.word)) continue;
      const start = Math.max(0.5, at(b.word));
      const end = Math.min(seconds - 0.4, start + b.seconds);
      if (end - start < 0.8 || (broll.length && start < broll.at(-1)!.end + 0.2)) continue;
      broll.push({ index: broll.length, clip: b.clip, start, end, split: r.broll.layout === "split" });
    }
  }
  const inSplit = (t: number) => broll.some((b) => b.split && t >= b.start - 0.01 && t < b.end);
  // In a split the top of the head sits just under the middle of the frame
  const splitShift = Math.max(0, H * 0.56 - (face?.y ?? H * 0.22));

  // Captions: a few words at a time, broken at the end of a sentence or a breath
  const captions: Caption[] = [];
  if (r.captions.show && words.length >= 3) {
    const size = r.captions.size;
    const room = (TEXT_WIDTH / (size * 0.56)) * 2;
    let cur: number[] = [];
    const groups: number[][] = [];
    kept.forEach((i, k) => {
      cur.push(i);
      const next = kept[k + 1];
      const chars = cur.reduce((n, j) => n + words[j].word.length + 1, 0);
      if (next === undefined || cur.length >= r.captions.words || /[.!?]["')]?$/.test(words[i].word) || at(next) - toEdited(segments, words[i].end) > 0.45 || chars + words[next].word.length > room) {
        groups.push(cur);
        cur = [];
      }
    });
    let y = r.captions.y;
    const height = size * 1.15 * 2;
    if (!clearOfFace(y, height)) y = [...[0.02, 0.05, 0.08].map((n) => (faceBox!.y + faceBox!.h + height / 2) / H + n), 0.84, 0.8].find((v) => v <= 0.86 && clearOfFace(v, height)) ?? 0.84;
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
    const clear = (y: number) => y * H - height / 2 >= H * 0.07 && y * H + height / 2 <= H * 0.92 && clearOfFace(y, height) && (capY === null || Math.abs(y - capY) * H > height / 2 + r.captions.size * 1.3);
    return [wanted, 0.15, 0.12, 0.2, 0.25, 0.82, 0.88, 0.6].find(clear) ?? null;
  };
  let title: ContentPlan["title"] = null;
  if (r.title.show && d.hook) {
    const h = fitText(d.hook, r.title.size, TEXT_WIDTH, 3).height + 40;
    title = { text: cased(d.hook, r.title.case), y: spot(r.title.y, h) ?? 0.13, end: r.title.seconds === 0 ? seconds : Math.min(seconds, Math.max(1.2, r.title.seconds)) };
  }

  // Framing: a jump closer on cuts, and a smooth move in on the words Claude picked
  const starts: number[] = [];
  let t = 0;
  for (const s of segments) {
    starts.push(t);
    t += s.to - s.from;
  }
  const shots: ContentPlan["shots"] = [{ start: 0, scale: 1 }];
  if (r.cuts.punch_zoom !== "none") {
    const gap = r.cuts.punch_zoom === "lots" ? 0.9 : 2.6;
    for (const s of starts.slice(1)) {
      const last = shots.at(-1)!;
      if (s - last.start >= gap && seconds - s > 0.5) shots.push({ start: s, scale: last.scale === 1 ? r.cuts.zoom : 1 });
    }
  }
  const pushes: ContentPlan["pushes"] = [];
  for (const i of d.zooms) {
    if (!isKept.has(i)) continue;
    const start = at(i);
    const shot = shots.findLast((s) => s.start <= start + 0.01)!;
    const nextShot = shots.find((s) => s.start > start + 0.01)?.start ?? seconds;
    // Already close, too near the last one, or no time left in the shot
    if (shot.scale > 1 || (pushes.length && start < pushes.at(-1)!.end + 0.8) || nextShot - start < 0.7) continue;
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

  // Sounds sit on something you can see, and never pile up
  const wanted: ContentPlan["sfx"] = [];
  if (r.sound.effects !== "none") {
    broll.forEach((b) => wanted.push({ kind: "swoosh", at: Math.max(0, b.start - 0.08) }));
    cards.forEach((c) => wanted.push({ kind: "pop", at: c.start }));
    pushes.forEach((p) => wanted.push({ kind: "whoosh", at: p.start }));
    if (r.sound.effects === "lots") shots.slice(1).forEach((s) => wanted.push({ kind: "click", at: s.start }));
  }
  const sfx: ContentPlan["sfx"] = [];
  for (const s of wanted.sort((a, b) => a.at - b.at)) if (!sfx.length || s.at - sfx.at(-1)!.at > 0.4) sfx.push(s);

  return { fps: FPS, seconds, segments, eye, captions, title, shots, pushes, cards, broll, splitShift, sfx };
}
