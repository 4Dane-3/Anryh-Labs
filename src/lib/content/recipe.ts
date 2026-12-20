// An editing style as settings: what Claude learns from an example video, and what the editor follows. Pure.
// Claude only ever fills in these settings. It never writes code that runs in the renderer, so an agency's notes
// or a video's on-screen text can't make it do anything else.

import type { BuiltInStyle } from "@/lib/content/types";

export const FONTS = [
  "Inter", "Montserrat", "Poppins", "Roboto", "Open Sans", "DM Sans", "Outfit", "Figtree", "Plus Jakarta Sans", "Work Sans", "Nunito", "Rubik",
  "Space Grotesk", "League Spartan", "Archivo Black", "Anton", "Bebas Neue", "Oswald", "Barlow Condensed", "Bangers", "Permanent Marker", "Caveat",
  "Playfair Display", "Instrument Serif", "Lora", "JetBrains Mono",
] as const;

const E = {
  case: ["as_spoken", "upper", "lower"],
  box: ["none", "box", "pill"],
  outline: ["none", "thin", "thick"],
  highlight: ["none", "key_words", "spoken_word"],
  reveal: ["phrase", "word_by_word"],
  animation: ["none", "fade", "pop", "slide_up"],
  pace: ["tight", "natural", "relaxed"],
  some: ["none", "some", "lots"],
  grade: ["none", "cinematic", "bright", "moody", "black_and_white"],
  layout: ["full", "split"],
  music: ["none", "soft", "upbeat", "educational", "inspiring", "luxury"],
} as const;
type One<K extends keyof typeof E> = (typeof E)[K][number];

export type Recipe = {
  captions: {
    show: boolean;
    y: number; // the middle of the caption, 0 top to 1 bottom
    words: number; // at most this many at a time
    font: string;
    weight: number;
    size: number; // px on a 1080 wide frame
    case: One<"case">;
    color: string;
    highlight: One<"highlight">;
    highlight_color: string;
    highlight_box: boolean; // the highlight is a box behind the word, not a text colour
    background: One<"box">;
    background_color: string;
    outline: One<"outline">;
    shadow: boolean;
    reveal: One<"reveal">;
    animation: One<"animation">;
  };
  title: { show: boolean; y: number; seconds: number; font: string; weight: number; size: number; case: One<"case">; color: string; background: One<"box">; background_color: string };
  cuts: { pace: One<"pace">; punch_zoom: One<"some">; zoom: number; slow_push: boolean };
  cards: { amount: One<"some">; color: string; background_color: string };
  broll: { amount: One<"some">; layout: One<"layout"> };
  look: One<"grade">;
  sound: { effects: One<"some">; music: One<"music"> };
};

/**
 * The built-in styles (named in types.ts). They should look like a person cut them: clean cuts, room to breathe, and
 * nothing on screen that pops, flashes or makes a noise.
 */
const NATURAL: Recipe = {
  captions: { show: true, y: 0.74, words: 5, font: "Inter", weight: 600, size: 54, case: "as_spoken", color: "#FFFFFF", highlight: "none", highlight_color: "#FFFFFF", highlight_box: false, background: "none", background_color: "#000000", outline: "none", shadow: true, reveal: "phrase", animation: "none" },
  title: { show: false, y: 0.15, seconds: 3, font: "Inter", weight: 700, size: 56, case: "as_spoken", color: "#FFFFFF", background: "none", background_color: "#111111" },
  cuts: { pace: "natural", punch_zoom: "none", zoom: 1.06, slow_push: false },
  cards: { amount: "none", color: "#111111", background_color: "#FFFFFF" },
  broll: { amount: "some", layout: "full" },
  look: "none",
  sound: { effects: "none", music: "none" },
};
export const BUILT_IN: Record<BuiltInStyle, Recipe> = {
  natural: NATURAL,
  // A small step closer on some cuts, the way an editor hides a jump
  quick: { ...NATURAL, captions: { ...NATURAL.captions, words: 4, weight: 700, size: 68 }, title: { ...NATURAL.title, show: true }, cuts: { pace: "tight", punch_zoom: "some", zoom: 1.08, slow_push: false } },
  trim: { ...NATURAL, captions: { ...NATURAL.captions, show: false }, cuts: { ...NATURAL.cuts, pace: "relaxed" } },
};

/**
 * How Claude hands settings back: a short list of changes, not the whole style. All ~35 settings with their choices made
 * an answer format the API wouldn't take. applySettings checks every one.
 */
export const SETTINGS_SCHEMA = {
  type: "array",
  items: { type: "object", additionalProperties: false, required: ["setting", "value"], properties: { setting: { type: "string" }, value: { type: "string" } } },
} as const;

const CHOICES = { case: E.case, highlight: E.highlight, background: E.box, outline: E.outline, reveal: E.reveal, animation: E.animation, pace: E.pace, punch_zoom: E.some, amount: E.some, effects: E.some, layout: E.layout, look: E.grade, music: E.music, font: FONTS } as Record<string, readonly string[]>;

/** Every setting by name, with what it can be. */
export const SETTINGS_LIST = (Object.entries(NATURAL) as [string, unknown][])
  .flatMap(([group, v]) => (v && typeof v === "object" ? (Object.entries(v) as [string, unknown][]).map(([key, d]) => ({ name: `${group}.${key}`, key, d })) : [{ name: group, key: group, d: v }]))
  .map(({ name, key, d }) => `${name}: ${CHOICES[key]?.join(" | ") ?? (typeof d === "boolean" ? "true | false" : typeof d === "number" ? "number" : "#RRGGBB")}`)
  .join("\n");

/** What each setting means, for the prompts. */
export const RECIPE_GUIDE = `The style settings. To set one, give its full name and its value as text, like {"setting": "captions.size", "value": "64"}:
${SETTINGS_LIST}

What they mean:
- captions: y is the middle of the caption as a fraction of the height (0 top, 1 bottom). words is the most shown at once. size is in pixels on a 1080x1920 frame (a small neat caption is about 44, a normal one 64-80, a huge one 110+). highlight "key_words" colours only important words, "spoken_word" colours each word as it's said. highlight_box puts the colour in a box behind the word. reveal "word_by_word" makes words appear one at a time; "phrase" shows the group together. Colours are #RRGGBB.
- title: the hook text shown at the start. seconds is how long it stays, 0 means the whole video.
- cuts: pace "tight" keeps only a short beat between sentences, "natural" leaves a normal breath, "relaxed" only takes out long gaps. punch_zoom is how often the framing jumps closer on a cut, zoom is how close (1.05 to 1.35). slow_push is a slow creep in.
- cards: short text callouts that pop up on a key point.
- broll: other footage cut in. "full" covers the frame; "split" puts it in the top half with the speaker in the bottom half.
- look: the colour grade.
- sound: effects (swooshes, pops), and a background music mood.`;

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const hex = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toUpperCase() : d);
const one = <K extends keyof typeof E>(k: K, v: unknown, d: One<K>): One<K> => ((E[k] as readonly unknown[]).includes(v) ? (v as One<K>) : d);
const yes = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const face = (v: unknown, d: string) => FONTS.find((f) => f.toLowerCase() === String(v).toLowerCase()) ?? d;

/** Any value (Claude's answer, a stored row) as a recipe the editor can always draw. */
export function clampRecipe(input: unknown, base: Recipe = NATURAL): Recipe {
  const r = (input && typeof input === "object" ? input : {}) as { [K in keyof Recipe]?: Record<string, unknown> };
  const c = r.captions ?? {};
  const t = r.title ?? {};
  const k = r.cuts ?? {};
  const b = base;
  return {
    captions: {
      show: yes(c.show, b.captions.show),
      y: clamp(c.y, 0.12, 0.86, b.captions.y),
      words: Math.round(clamp(c.words, 1, 8, b.captions.words)),
      font: face(c.font, b.captions.font),
      weight: Math.round(clamp(c.weight, 300, 900, b.captions.weight)),
      size: Math.round(clamp(c.size, 34, 150, b.captions.size)),
      case: one("case", c.case, b.captions.case),
      color: hex(c.color, b.captions.color),
      highlight: one("highlight", c.highlight, b.captions.highlight),
      highlight_color: hex(c.highlight_color, b.captions.highlight_color),
      highlight_box: yes(c.highlight_box, b.captions.highlight_box),
      background: one("box", c.background, b.captions.background),
      background_color: hex(c.background_color, b.captions.background_color),
      outline: one("outline", c.outline, b.captions.outline),
      shadow: yes(c.shadow, b.captions.shadow),
      reveal: one("reveal", c.reveal, b.captions.reveal),
      animation: one("animation", c.animation, b.captions.animation),
    },
    title: {
      show: yes(t.show, b.title.show),
      y: clamp(t.y, 0.1, 0.86, b.title.y),
      seconds: clamp(t.seconds, 0, 600, b.title.seconds),
      font: face(t.font, b.title.font),
      weight: Math.round(clamp(t.weight, 300, 900, b.title.weight)),
      size: Math.round(clamp(t.size, 34, 140, b.title.size)),
      case: one("case", t.case, b.title.case),
      color: hex(t.color, b.title.color),
      background: one("box", t.background, b.title.background),
      background_color: hex(t.background_color, b.title.background_color),
    },
    cuts: { pace: one("pace", k.pace, b.cuts.pace), punch_zoom: one("some", k.punch_zoom, b.cuts.punch_zoom), zoom: clamp(k.zoom, 1.03, 1.4, b.cuts.zoom), slow_push: yes(k.slow_push, b.cuts.slow_push) },
    cards: { amount: one("some", r.cards?.amount, b.cards.amount), color: hex(r.cards?.color, b.cards.color), background_color: hex(r.cards?.background_color, b.cards.background_color) },
    broll: { amount: one("some", r.broll?.amount, b.broll.amount), layout: one("layout", r.broll?.layout, b.broll.layout) },
    look: one("grade", r.look, b.look),
    sound: { effects: one("some", r.sound?.effects, b.sound.effects), music: one("music", r.sound?.music, b.sound.music) },
  };
}

/** The style with Claude's changes made. Names it doesn't know and values that don't fit are left out. */
export function applySettings(changes: unknown, base: Recipe = NATURAL): Recipe {
  const next = structuredClone(base) as unknown as Record<string, unknown>;
  for (const c of Array.isArray(changes) ? changes : []) {
    if (typeof c?.setting !== "string" || typeof c.value !== "string") continue;
    const [group, key] = c.setting.trim().split(".");
    const inside = key !== undefined;
    const holder = inside ? (Object.hasOwn(next, group) ? next[group] : null) : next;
    const name = inside ? key : group;
    if (!holder || typeof holder !== "object" || !Object.hasOwn(holder, name)) continue;
    const at = holder as Record<string, unknown>;
    const v = c.value.trim();
    if (typeof at[name] === "boolean") at[name] = /^true$/i.test(v) ? true : /^false$/i.test(v) ? false : at[name];
    else if (typeof at[name] === "number") at[name] = v && Number.isFinite(Number(v)) ? Number(v) : at[name];
    else if (typeof at[name] === "string") at[name] = CHOICES[name] ? (CHOICES[name].find((o) => o.toLowerCase() === v.toLowerCase()) ?? at[name]) : v;
  }
  return clampRecipe(next, base);
}

/** The style in a few short tags, for its card. */
export function recipeTags(r: Recipe): string[] {
  const out: string[] = [];
  if (r.captions.show) out.push(`${r.captions.font} captions, ${r.captions.words === 1 ? "one word" : `up to ${r.captions.words} words`}`);
  else out.push("No captions");
  if (r.captions.show && r.captions.highlight !== "none") out.push(r.captions.highlight === "spoken_word" ? "Word lights up as it's said" : "Key words highlighted");
  if (r.title.show) out.push(r.title.seconds === 0 ? "Title all the way through" : "Title at the start");
  out.push({ tight: "Fast cuts", natural: "Natural pace", relaxed: "Relaxed pace" }[r.cuts.pace]);
  if (r.cuts.punch_zoom !== "none") out.push("Zooms on cuts");
  if (r.broll.amount !== "none" && r.broll.layout === "split") out.push("Split screen clips");
  return out;
}
