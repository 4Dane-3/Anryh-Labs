// Couple wraps: the rules for what a saved page may hold. Pure, so it can be tested alone.
// A page is written by a stranger and opens on our own domain, so it's rebuilt here field by field:
// anything not listed is dropped, and no address, style or markup from the browser is ever kept.

export const PRICE_CENTS = 200;
export const PRICE = `$${PRICE_CENTS / 100}`;
export const BUCKET = "couple-wraps";

const MB = 1024 * 1024;
export const MAX_FILES = 60;
export const MAX_TOTAL = 120 * MB;
const TYPES: Record<string, { ext: string; max: number }> = {
  "image/jpeg": { ext: "jpg", max: 8 * MB },
  "image/png": { ext: "png", max: 8 * MB },
  "image/gif": { ext: "gif", max: 15 * MB },
  "image/webp": { ext: "webp", max: 8 * MB },
  "audio/mpeg": { ext: "mp3", max: 15 * MB },
  "audio/mp3": { ext: "mp3", max: 15 * MB },
  "audio/mp4": { ext: "m4a", max: 15 * MB },
  "audio/x-m4a": { ext: "m4a", max: 15 * MB },
  "audio/aac": { ext: "aac", max: 15 * MB },
  "audio/wav": { ext: "wav", max: 15 * MB },
  "audio/x-wav": { ext: "wav", max: 15 * MB },
  "video/mp4": { ext: "mp4", max: 25 * MB },
  "video/quicktime": { ext: "mov", max: 25 * MB },
  "video/webm": { ext: "webm", max: 25 * MB },
};

export const okId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{20}$/.test(v);
// p = photo, a = song, v = video; the builder names them
const okFile = (v: unknown): v is string => typeof v === "string" && /^[pav][a-z0-9-]{4,20}$/.test(v);

export type Upload = { id: string; name: string; type: string; size: number };

/** The files a browser says it will send. Throws with words a person can act on. */
export function checkUploads(raw: unknown): Upload[] {
  if (!Array.isArray(raw)) throw new Error("Nothing to save.");
  if (raw.length > MAX_FILES) throw new Error(`That's over ${MAX_FILES} photos and songs. Remove a few and try again.`);
  const seen = new Set<string>();
  const files = raw.map((f) => {
    const type = String(f?.type ?? "").split(";")[0].toLowerCase();
    const kind = TYPES[type];
    if (!okFile(f?.id) || seen.has(f.id) || !kind) throw new Error("One of your files is a kind that can't go on a page. Use JPG, PNG or GIF photos and MP3 or M4A songs.");
    seen.add(f.id);
    const size = Number(f.size);
    if (!(size > 0) || size > kind.max) throw new Error(`One of your files is too big. ${type.startsWith("audio") ? "Songs" : type.startsWith("video") ? "Videos" : "Photos"} can be up to ${kind.max / MB} MB.`);
    return { id: f.id as string, name: `${f.id}.${kind.ext}`, type, size };
  });
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) throw new Error("Your photos, songs and videos are too big together. Remove a video or a song and try again.");
  return files;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
/** A choice from one of the builder's own lists ("Rosehip", "winding"): plain words only. */
const word = (v: unknown) => (typeof v === "string" && /^[\p{L}\p{N} '’&-]{0,40}$/u.test(v) ? v : "");
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);

const SAMPLE = /^s([1-9]|10)$/;
const MOMENTS = ["cover", "garden", "walk", "pond", "sky", "numbers", "letter", "clip", "heart", "booth", "question"];
const SONGS: Record<string, string> = { garden: "Music box", ducks: "Sunday stroll", pond: "Ripples", night: "Slow waltz", heart: "Piano and strings" };

/** The page, rebuilt from only what the player understands, and the files it needs. */
export function cleanPage(raw: unknown) {
  const p = obj(raw);
  const look = obj(p.look);
  const layout = obj(p.layout);
  const tone = obj(look.tone);

  const photos: Obj = {};
  for (const [id, v] of Object.entries(obj(p.photos)).slice(0, MAX_FILES)) {
    const f = obj(v);
    const sample = SAMPLE.test(id);
    if (!sample && !(okFile(id) && id[0] === "p")) continue;
    photos[id] = { x: num(f.x, 0, 1, 0.5), y: num(f.y, 0, 1, 0.5), zoom: num(f.zoom, 1, 4, 1), alt: text(f.alt, 120), meme: f.meme === true, ...(sample ? { sample: true } : {}) };
  }

  const songs: Record<string, { name: string; src?: string }> = {};
  const song = (v: unknown) => {
    const s = obj(v);
    const id = typeof s.id === "string" ? s.id : "";
    const own = okFile(id) && id[0] === "a";
    if (!own && !Object.hasOwn(SONGS, id)) return null;
    songs[id] = own ? { name: text(obj(obj(p.songs)[id]).name, 120) } : { name: SONGS[id], src: `/wrap/music/${id}.mp3` };
    return { id, start: typeof s.start === "string" && /^\d{1,3}:\d{1,2}(\.\d)?$/.test(s.start) ? s.start : "0:00", len: num(s.len, 0, 900, 0) };
  };

  const moments = list(p.moments, 30).flatMap((v) => {
    const m = obj(v);
    if (!MOMENTS.includes(m.type as string)) return [];
    const place: Obj = {};
    for (const [k, w] of Object.entries(obj(m.place)).slice(0, 40)) {
      const q = obj(w);
      if (/^[a-z0-9-]{1,20}$/i.test(k)) place[k] = { x: num(q.x, -500, 500, 0), y: num(q.y, -1500, 1500, 0), s: num(q.s, 0.2, 4, 1), r: num(q.r, -360, 360, 0), z: num(q.z, 0, 99, 0) };
    }
    const out: Obj = {
      id: word(m.id) || "m",
      type: m.type,
      text: text(m.text, 200),
      sub: text(m.sub, 200),
      button: text(m.button, 40),
      after: text(m.after, 120),
      song: song(m.song),
      afterSong: song(m.afterSong),
      plain: m.plain === true,
    };
    for (const k of ["effect", "finale", "arr", "words", "align", "font"]) if (word(m[k])) out[k] = word(m[k]);
    if (typeof m.body === "string") out.body = text(m.body, 2000);
    if (Array.isArray(m.photos)) out.photos = list(m.photos, 10).filter((id) => typeof id === "string" && Object.hasOwn(photos, id));
    if (Array.isArray(m.stats)) out.stats = list(m.stats, 8).map((s) => [text(list(s, 2)[0], 20), text(list(s, 2)[1], 80)]);
    if (okFile(m.video) && m.video[0] === "v") out.video = m.video;
    if (Object.keys(place).length) out.place = place;
    return [out];
  });
  if (moments.length < 2 || moments[0].type !== "cover" || moments.at(-1)?.type !== "question") throw new Error("This page isn't finished. Go back a step and try again.");

  const page = {
    to: text(p.to, 40),
    title: text(p.title, 60) || "For you",
    look: {
      style: word(look.style),
      way: word(look.way),
      font: word(look.font) || "mixed",
      photoLook: look.photoLook === "natural" ? "natural" : "style",
      cast: [0, 1].map((i) => ({ kind: word(obj(list(look.cast, 2)[i]).kind), coat: word(obj(list(look.cast, 2)[i]).coat) })),
      little: look.little !== false,
      flowers: list(look.flowers, 3).map(word).filter(Boolean),
      ...(Array.isArray(tone.hues) ? { tone: { hues: list(tone.hues, 3).map((h) => num(h, 0, 360, 0)), color: num(tone.color, 0, 1, 0), lead: num(tone.lead, 0, 2, 0) } } : {}),
    },
    layout: { preset: word(layout.preset), path: word(layout.path), pace: word(layout.pace), opening: word(layout.opening) },
    songs,
    moments,
    photos,
  };
  const files = [...Object.keys(photos).filter((id) => !SAMPLE.test(id)), ...Object.keys(songs).filter((id) => !songs[id].src), ...moments.map((m) => m.video).filter((v): v is string => typeof v === "string")];
  return { page, files: [...new Set(files)] };
}

export type WrapPage = ReturnType<typeof cleanPage>["page"];
export const sampleUrls = (page: WrapPage) => Object.fromEntries(Object.keys(page.photos).filter((id) => SAMPLE.test(id)).map((id) => [id, `/wrap/stock/${id}.jpg`]));

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const head = (title: string, home: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#ffffff">
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="Someone made you something. Tap to open it.">
<meta property="og:image" content="${esc(home)}/wrap/cover.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/wrap/fonts/fonts.css">`;

/** The finished page. `<` is escaped in the data, so nothing typed into it can close the tag. */
export function wrapHtml(input: { page: WrapPage; urls: Record<string, string>; nonce: string; home: string }) {
  const data = JSON.stringify({ page: input.page, urls: input.urls }).replace(/</g, "\\u003c");
  return `${head(input.page.title, input.home)}
<link rel="stylesheet" href="/wrap/player.css">
</head>
<body class="shut">
<main id="paper"></main>
<button id="mute" type="button">music on</button>
<noscript>This page needs JavaScript turned on.</noscript>
<script type="application/json" id="data">${data}</script>
<script type="module" nonce="${input.nonce}">
import { show } from "/wrap/src/player.js";
const { page, urls } = JSON.parse(document.getElementById("data").textContent); show(page, urls);
</script>
</body>
</html>`;
}

/** Shown for a link that's missing, taken down or not paid for yet. */
export const missingHtml = (home: string) => `${head("Nothing here", home)}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;text-align:center;background:#fbf4f3;color:#2a1a20;font:18px/1.5 hanken,sans-serif;padding:24px;box-sizing:border-box}h1{font:400 46px/1.1 cormorant,serif;margin:0 0 10px}</style>
</head>
<body><main><h1>Nothing here</h1><p>This page was taken down, or the link is missing a letter.</p></main></body>
</html>`;
