/* Ways to lay things out. Everything here is a starting point: people can drag from there. Sizes are in hundredths of the page's width. */
export const arrangements = { overlap: "Overlapping", side: "Side by side", stack: "One per row", big: "One big, rest small", grid: "Grid", scatter: "Scattered", fan: "Fanned out" };
export const special = { booth: { strips: "Photo strips" }, heart: { heart: "Heart" }, numbers: { zigzag: "Zigzag", left: "Left", center: "Centered", grid: "Grid" } };
export const paths = { winding: "Winding", edge: "Straight down the side", none: "No line" }, paces = { scroll: "One long scroll", pages: "One page at a time" }, openings = { bow: "Bow", envelope: "Envelope", gift: "Gift box", plain: "Just a button" }, labels = { bow: "untie me", envelope: "open me", gift: "unwrap me", plain: "tap to start" };
/* whole-page starting points. The first is the original and the default. */
export const presets = {
  thread: { label: "Thread", note: "A winding line joins it all", path: "winding", pace: "scroll", opening: "bow", arr: ["overlap"], booth: "strips", heart: "heart", numbers: "zigzag" },
  album: { label: "Album", note: "Neat grids, a page at a time", path: "none", pace: "pages", opening: "envelope", arr: ["grid", "stack"], align: "center", booth: "grid", heart: "grid", numbers: "center" },
  pile: { label: "Shoebox", note: "Photos tipped out in a pile", path: "edge", pace: "scroll", opening: "gift", arr: ["scatter", "fan"], words: ["above", "below"], booth: "scatter", heart: "scatter", numbers: "left" },
  gallery: { label: "Gallery", note: "Big photos, words underneath", path: "none", pace: "scroll", opening: "plain", arr: ["big", "stack"], words: ["below"], align: "center", booth: "big", heart: "heart", numbers: "grid" }
};
export function applyPreset(project, k) {
  const p = presets[k]; project.layout = { preset: k, path: p.path, pace: p.pace, opening: p.opening };
  project.moments.forEach((m, i) => { delete m.place; const own = p[m.type]; m.arr = own || p.arr[i % p.arr.length]; m.words = p.words ? p.words[i % p.words.length] : "above"; m.align = p.align || ""; if (m.type === "cover" && Object.values(labels).includes(m.button)) m.button = labels[p.opening]; });
}
const wob = i => Math.sin(i * 12.9 + 4) * .5 + Math.sin(i * 7.3) * .5;
export function arrange(kind, n, y, flip) {
  const o = [], r = flip ? -1 : 1, X = (x, w) => flip ? 100 - x - w : x, add = (x, yy, w, h, a = 0, cls = "") => o.push({ x: X(x, w), y: yy, w, h, r: a * r, cls }); let end = y; if (!n) return { boxes: o, end };
  if (kind === "side") { for (let i = 0; i < n; i += 3) { const k = Math.min(3, n - i), w = k === 1 ? 60 : (84 - (k - 1) * 2) / k, h = k === 1 ? 62 : 62 + (k === 2 ? 8 : 0); for (let q = 0; q < k; q++) add((k === 1 ? 20 : 8) + q * (w + 2), end, w, h); end += h + 3; } end -= 3; }
  else if (kind === "stack") { for (let i = 0; i < n; i++) add(14, y + i * 61, 72, 57, [-1, 1.2][i % 2]); end = y + n * 61 - 4; }
  else if (kind === "big") { add(10, y, 80, 92); const k = n - 1, per = k > 4 ? Math.min(4, Math.ceil(k / 2)) : k, w = k ? Math.min(39, (80 - (per - 1) * 2) / per) : 0; for (let i = 0; i < k; i++) { const row = Math.floor(i / per), inRow = Math.min(per, k - row * per); add(50 - (inRow * (w + 2) - 2) / 2 + (i % per) * (w + 2), y + 94.5 + row * (w * 1.15 + 2), w, w * 1.15); } end = y + 92 + Math.ceil(k / (per || 1)) * (w * 1.15 + 2.5); }
  else if (kind === "grid") { const c = n === 1 ? 1 : n <= 4 ? 2 : 3, g = 2, w = (c === 1 ? 70 : 82 - (c - 1) * g) / c; for (let i = 0; i < n; i++) { const row = Math.floor(i / c), inRow = Math.min(c, n - row * c); add(50 - (inRow * (w + g) - g) / 2 + (i % c) * (w + g), y + row * (w * 1.12 + g), w, w * 1.12); } end = y + Math.ceil(n / c) * (w * 1.12 + g) - g; }
  else if (kind === "scatter") { const w = n < 3 ? 52 : n < 7 ? 43 : 32, c = n < 3 ? 1 : n < 7 ? 2 : 3, step = w * (c === 1 ? .8 : .95); let low = y; for (let i = 0; i < n; i++) { const row = Math.floor(i / c), x = c === 1 ? (i % 2 ? 39 : 9) : 8 + (i % c) * ((84 - w) / (c - 1)) + wob(i) * 4, yy = y + row * step + (i % c) * w * .2 + (wob(i + 3) + 1) * 3; add(x, yy, w, w * 1.16, wob(i + 7) * 11, "free"); low = Math.max(low, yy + w * 1.16); } end = low + 2; }
  else if (kind === "fan") { const w = 46, per = 5; for (let i = 0; i < n; i++) { const row = Math.floor(i / per), k = Math.min(per, n - row * per), q = i % per - (k - 1) / 2; add(50 - w / 2 + q * (k > 3 ? 9.5 : 15), y + 4 + row * 70 + Math.abs(q) * 3.5, w, 58, q * (k > 3 ? 7 : 9), "free"); } end = y + Math.ceil(n / per) * 70 + 4; }
  else { for (let i = 0; i < n; i += 2) { const yy = y + i / 2 * 96; if (i === n - 1) { n === 1 ? add(12, yy, 70, 82, -1.6, "tape") : add(22, yy, 56, 62, 1.5, "tape"); end = yy + (n === 1 ? 82 : 62); } else { add(8, yy, 54, 64, -2.4); add(52, yy + 40, 40, 50, 3, "tape"); end = yy + 90; } } }
  return { boxes: o, end };
}
