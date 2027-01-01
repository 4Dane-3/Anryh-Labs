/* Turns a project into the page that gets sent. All sizes are in "u": one hundredth of the paper's width. */
import { mix as blend, sprite, vivid, points, creature, walk, bed, lily, patch, put, rand, pick, clamp, ease } from "./draw.js";
import { getStyle, getWay, fontFor, fontScale } from "./styles.js";
import { effect } from "./effects.js";
import { arrange } from "./layouts.js"; import { place, setPlacing, select } from "./place.js";

const paper = document.getElementById("paper"), NS = "http://www.w3.org/2000/svg", RM = matchMedia("(prefers-reduced-motion: reduce)").matches, DPR = Math.min(2, devicePixelRatio || 1);
let W, u, P, L, S, way, E = 50, flow = {}, urls = {}, layers = [], cues = [], still = false, frozen = false, preview = false, opened = false, said = false, wall = null, run = 0;
const VH = () => innerHeight / u, el = (tag, cls = "", css = "", text = "") => { const n = document.createElement(tag); n.className = cls; n.style.cssText = css; n.textContent = text; return n; };
const box = (x, y, w, h, r = 0) => `left:${x}cqw;top:${y}cqw;width:${w}cqw;${h ? `height:${h}cqw;` : ""}--r:${r}deg;`;

/* ---------- music ---------- */
const FADE = 1.5, VOL = .8, tracks = {}; let ctx, playing = "", muted = false;
const secs = v => String(v ?? 0).split(":").reduce((a, n) => a * 60 + (+n || 0), 0), above = n => () => n.getBoundingClientRect().top < innerHeight * .7;
function cue(song, here) { const src = song && song.id && (urls[song.id] || P.songs?.[song.id]?.src); if (src) cues.push({ key: src + "@" + secs(song.start) + "+" + (+song.len || 0), src, start: secs(song.start), len: +song.len || 0, here }); }
const fade = (g, to) => { const n = ctx.currentTime, v = g.gain.value; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(v, n); g.gain.linearRampToValueAtTime(to, n + FADE); };
function wake() { /* phones only allow sound that began with a tap, so every song is woken here in silence */
  if (!ctx) { try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {} ctx = new (window.AudioContext || window.webkitAudioContext)(); } ctx.resume();
  cues.forEach(({ key, src, start, len }) => { if (tracks[key]) return; const a = new Audio(), g = ctx.createGain(), t = tracks[key] = { a, g, start }; a.crossOrigin = "anonymous"; a.src = src; g.gain.value = 0; ctx.createMediaElementSource(a).connect(g).connect(ctx.destination); /* a chosen part plays round and round, with a short dip where it joins */ if (len) a.addEventListener("timeupdate", () => { if (!t.used || t.dip || a.currentTime < start + len - .6) return; t.dip = true; const n = ctx.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(g.gain.value, n); g.gain.linearRampToValueAtTime(0, n + .5); setTimeout(() => { t.dip = false; a.currentTime = start; if (playing === key) fade(g, muted ? 0 : VOL); }, 550); }); a.addEventListener("ended", () => { a.currentTime = start; a.play().catch(() => {}); }); a.play().then(() => { if (!t.used) { a.pause(); a.currentTime = start; } }).catch(() => {}); }); music();
}
function music() {
  if (!ctx || !opened) return; const c = cues.findLast(c => c.here()), key = c?.key || ""; if (key === playing || (key && !tracks[key])) return;
  const old = tracks[playing], t = tracks[playing = key]; if (old) { fade(old.g, 0); clearTimeout(old.off); old.off = setTimeout(() => { old.a.pause(); old.used = false; }, FADE * 1000 + 50); } if (!t) return;
  clearTimeout(t.off); if (!t.used) { t.used = true; t.a.currentTime = t.start; if (!document.hidden) t.a.play().catch(() => {}); } fade(t.g, muted ? 0 : VOL);
}
const mute = document.getElementById("mute"); mute.onclick = () => { muted = !muted; mute.textContent = muted ? "music off" : "music on"; if (tracks[playing]) fade(tracks[playing].g, muted ? 0 : VOL); };
document.addEventListener("visibilitychange", () => { if (!ctx) return; if (document.hidden) Object.values(tracks).forEach(t => t.a.pause()); else { ctx.resume(); if (tracks[playing]?.used) tracks[playing].a.play().catch(() => {}); } });

/* ---------- words and photos ---------- */
const seen = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); seen.unobserve(e.target); } }), { rootMargin: "0px 0px -14% 0px", threshold: .12 });
const vids = new IntersectionObserver(es => es.forEach(e => e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause()), { threshold: .2 });
const watch = n => still ? n.classList.add("in") : seen.observe(n);
function words(n, text, d) { String(text).split(/(\s+)/).forEach(w => { if (!w) return; if (/^\s+$/.test(w)) return n.append(w.includes("\n") ? document.createElement("br") : " "); const s = el("span", "", `transition-delay:${d.toFixed(2)}s`, w); n.append(s); d += .11; }); return d; }
/* Writes a block and shrinks it until it fits, whatever someone types. Returns the block and where it ends. */
function say(s, lines, x, y, w, { align = "left", max = 66 } = {}) {
  align = s.m.align || align; const b = el("div", "words", box(x, y, w) + `text-align:${align}`); place(b, s, "words"); let d = .1; lines.forEach((t, i) => { if (!t) return; const n = el(i ? "p" : "h2", i ? "small" : "big"); d = words(n, t, d) + .3; b.append(n); }); s.append(b);
  let k = 1; while ((b.offsetHeight / u > max || b.scrollWidth > b.clientWidth + 2) && k > .42) b.style.setProperty("--fit", k -= .06); watch(b); return { b, end: y + (b.textContent ? b.offsetHeight / u : -6) };
}
function crop(id) {
  const p = P.photos[id], f = el("div", "crop"), i = new Image(); if (!p) return f; i.alt = p.alt || ""; i.draggable = false; f.append(i);
  f.fit = () => { const w = f.clientWidth, h = f.clientHeight, A = i.naturalWidth, B = i.naturalHeight; if (!w || !A) return; const z = Math.max(w / A, h / B) * (p.zoom || 1), cl = (v, lo) => Math.min(0, Math.max(lo, v)); Object.assign(i.style, { width: A * z + "px", height: B * z + "px", left: cl(w / 2 - (p.x ?? .5) * A * z, w - A * z) + "px", top: cl(h / 2 - (p.y ?? .5) * B * z, h - B * z) + "px" }); };
  i.onload = f.fit; i.crossOrigin = "anonymous"; i.src = urls[id]; return f;
}
let count = 0;
function print(s, id, css, cls = "") { const f = el("figure", "print " + cls, css); f.dataset.n = String(++count).padStart(2, "0") + (count % 2 ? "" : "A"); f.append(crop(id)); s.append(f); place(f, s, "p" + (s.np = (s.np ?? -1) + 1)); watch(f); return f; }
/* lays out a moment's photos the way it asks for, mirrored on every other moment so the page keeps moving side to side */
function photos(s, ids, y, flip, kind) { ids = (ids || []).filter(i => P.photos[i]); const { boxes, end } = arrange(kind || s.m.arr, ids.length, y, flip); boxes.forEach((b, k) => print(s, ids[k], box(b.x, b.y, b.w, b.h, b.r), b.cls)); return end; }
/* words and photos together, in either order. e is where both have ended */
function blocks(s, lines, ids, x, w, flip, opt) { if (s.m.words === "below") { const p = photos(s, ids, 14, flip), t = say(s, lines, x, p > 14 ? p + 7 : 18, w, opt); return { t, e: Math.max(p, t.end) }; } const t = say(s, lines, x, 18, w, opt); return { t, e: photos(s, ids, t.end + 6, flip) }; }
const tall = H => flow.pace === "pages" ? Math.max(H, VH()) : H;

/* ---------- painted layer: scenery first, then the line that ties the moments together ---------- */
const live = new IntersectionObserver(es => es.forEach(e => { const l = layers.find(l => l.c === e.target); if (!l) return; l.on = e.isIntersecting; if (l.on) { l.c.width = W * DPR; l.c.height = l.H * u * DPR; if (l.lc) { l.lc.width = l.c.width; l.lc.height = l.c.height; l.strands.forEach(k => k.was = -1); } } else { l.c.width = l.c.height = 0; if (l.lc) l.lc.width = l.lc.height = 0; } }), { rootMargin: "120px 0px" });
function layer(s, H, paths, make) {
  if (flow.path === "none") paths = s.keep || []; if (s.m.plain) make = () => () => {};
  s.style.height = H + "cqw"; const c = el("canvas", "art", box(0, 0, 100, H)); s.prepend(c); const lc = el("canvas", "art", box(0, 0, 100, H)); c.after(lc);
  const strands = paths.map(d => { const probe = document.createElementNS(NS, "path"); probe.setAttribute("d", d); const len = probe.getTotalLength(), n = Math.ceil(len / 1.1), pts = points(d, n, true); let m = -1e9; /* how far down the page each point is due. Sideways stretches get a share of the scroll too, so the line never leaps across */ const y0 = pts[0][1], y1 = pts[n][1], key = pts.map((p, i) => (m = Math.max(m, p[1])) * .7 + (y0 + (y1 - y0) * i / n) * .3); return { pts, key, at: 0, n, was: -1 }; });
  const l = { s, c, g: c.getContext("2d"), lc, lg: lc.getContext("2d"), H, strands, make, t: still ? 9 : 0, on: false }; if (still) strands.forEach(k => k.at = k.n); layers.push(l); live.observe(c); return l;
}
function drawLine(g, pts, from, to) {
  if (to - from < 1) return; const kind = S.line, path = (dx = 0, dy = 0) => { g.beginPath(); for (let i = from; i <= to; i++) g[i > from ? "lineTo" : "moveTo"](pts[i][0] + dx, pts[i][1] + dy); }; g.save(); g.lineCap = g.lineJoin = "round";
  if (kind === "yarn") { g.strokeStyle = "#5b3a2a26"; g.lineWidth = .9; path(.5, .8); g.stroke(); g.strokeStyle = way.line; g.lineWidth = .62; path(); g.stroke(); }
  else if (kind === "stars") { g.strokeStyle = way.line; g.globalAlpha = .55; g.lineWidth = .22; path(); g.stroke(); g.globalAlpha = 1; g.fillStyle = "#fff"; g.shadowColor = way.line; g.shadowBlur = 12; for (let i = from; i <= to; i += 9) { const r = i % 27 ? .5 : .95, [x, y] = pts[i]; g.beginPath(); for (let k = 0; k < 8; k++) { const q = k % 2 ? r * .35 : r * 1.5, a = k / 8 * 6.2832; g[k ? "lineTo" : "moveTo"](x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); } }
  else if (kind === "stitch") { g.setLineDash([2.7, 2]); g.strokeStyle = "#0000002e"; g.lineWidth = 1; path(.3, .5); g.stroke(); g.strokeStyle = way.line; g.lineWidth = .95; path(); g.stroke(); }
  else if (kind === "pencil") { g.strokeStyle = way.line; for (let k = 0; k < 2; k++) { g.globalAlpha = .75; g.lineWidth = k ? .5 : .95; g.beginPath(); for (let i = from; i <= to; i++) g[i > from ? "lineTo" : "moveTo"](pts[i][0] + Math.sin(i * 1.7 + k * 2) * .22 + k * .4, pts[i][1] + Math.cos(i * 1.3 + k) * .2); g.stroke(); } }
  else if (kind === "ribbon") { g.globalCompositeOperation = "multiply"; g.strokeStyle = way.line; g.lineWidth = 2.6; path(); g.stroke(); g.strokeStyle = way.a; g.lineWidth = .5; path(.7, .5); g.stroke(); }
  else if (kind === "strip") { g.save(); g.shadowColor = "#2a160e66"; g.shadowBlur = 7; g.shadowOffsetY = 4; g.strokeStyle = way.line; g.lineWidth = 2; path(); g.stroke(); g.restore(); g.strokeStyle = "#ffffff40"; g.lineWidth = .35; path(-.55, -.35); g.stroke(); }
  else if (kind === "floss") { g.strokeStyle = "#0000002b"; g.lineWidth = 1; path(.25, .45); g.stroke(); g.strokeStyle = way.line; g.lineWidth = .62; for (let i = from; i < to; i++) { const [x, y] = pts[i], [X, Y] = pts[i + 1], dx = X - x, dy = Y - y; g.beginPath(); g.moveTo(x - dy * .55 - dx * .4, y + dx * .55 - dy * .4); g.lineTo(X + dx * .1, Y + dy * .1); g.lineTo(x + dy * .55 - dx * .4, y - dx * .55 - dy * .4); g.stroke(); } }
  else if (kind === "wax") { g.strokeStyle = way.line; for (let k = 0; k < 4; k++) { g.globalAlpha = .5; g.lineWidth = .75; g.beginPath(); for (let i = from; i <= to; i++) g[i > from ? "lineTo" : "moveTo"](pts[i][0] + Math.sin(i * 2.1 + k * 1.7) * .32 + k * .28, pts[i][1] + Math.cos(i * 1.6 + k * 2.3) * .32); g.stroke(); } }
  else if (kind === "lead") { g.strokeStyle = way.line; g.lineWidth = 1.5; path(); g.stroke(); g.strokeStyle = "#ffffff50"; g.lineWidth = .3; path(-.3, -.2); g.stroke(); const C = [way.a, way.b, way.c]; for (let i = from + 9; i <= to; i += 18) { const [x, y] = pts[i]; g.fillStyle = C[(i / 9 | 0) % 3]; g.strokeStyle = way.line; g.lineWidth = .7; g.beginPath(); g.moveTo(x, y - 2.3); g.lineTo(x + 1.7, y); g.lineTo(x, y + 2.3); g.lineTo(x - 1.7, y); g.closePath(); g.fill(); g.stroke(); } }
  else if (kind === "route") { g.setLineDash([.1, 2.1]); g.strokeStyle = way.line; g.lineWidth = .95; path(); g.stroke(); g.setLineDash([]); }
  else if (kind === "tube") { g.strokeStyle = blend(way.line, "#4a1a8a", .25); g.lineWidth = 2.3; path(); g.stroke(); g.strokeStyle = way.line; g.lineWidth = 1.8; path(); g.stroke(); g.strokeStyle = "#ffffffb5"; g.lineWidth = .45; path(-.4, -.3); g.stroke(); }
  else { const q = 1.6, done = new Set(); for (const [o, c] of [[q * .5, way.ink + "33"], [0, way.line]]) { done.clear(); g.fillStyle = c; for (let i = from; i <= to; i++) { const x = Math.round(pts[i][0] / q) * q, y = Math.round(pts[i][1] / q) * q, k = x + "," + y; if (done.has(k)) continue; done.add(k); g.fillRect(x - q / 2, y - q / 2 + o, q + .05, q + .05); } } }
  g.restore();
}
/* what leads the line down the page: a needle for thread, a plane for the postcard, a crayon or pencil, a spark */
const plane = [[3.6, 0], [1.2, .7], [-.4, 3.4], [-1.4, 3.4], [-.6, .7], [-2.4, .6], [-3.2, 1.6], [-3.8, 1.6], [-3.4, 0], [-3.8, -1.6], [-3.2, -1.6], [-2.4, -.6], [-.6, -.7], [-1.4, -3.4], [-.4, -3.4], [1.2, -.7]];
function drawTip(g, x, y, a) {
  const k = S.line, shape = p => { g.beginPath(); p.forEach((q, i) => g[i ? "lineTo" : "moveTo"](...q)); g.closePath(); }; g.save(); g.translate(x, y); g.rotate(a);
  if (["yarn", "floss", "stitch"].includes(k)) { const m = way.dark ? "#f3ecdc" : "#57525e"; g.shadowColor = "#0004"; g.shadowBlur = 5; g.shadowOffsetY = 3; g.fillStyle = m; g.beginPath(); g.moveTo(-1.4, 0); g.quadraticCurveTo(0, -1, 2.4, -.7); g.lineTo(11, 0); g.lineTo(2.4, .7); g.quadraticCurveTo(0, 1, -1.4, 0); g.fill(); g.shadowColor = "#0000"; g.fillStyle = way.paper; g.beginPath(); g.ellipse(.7, 0, .95, .22, 0, 0, 7); g.fill(); }
  else if (k === "route") { g.fillStyle = way.line; shape(plane); g.fill(); }
  else if (k === "wax" || k === "pencil") { g.rotate(-a - 1); g.fillStyle = way.line; shape([[0, 0], [2, -.9], [2, .9]]); g.fill(); g.fillStyle = k === "wax" ? way.line : way.ink; g.fillRect(2, -1.1, 8, 2.2); g.fillStyle = "#ffffff38"; g.fillRect(2, -1.1, 8, .7); }
  else if (k === "steps") { g.rotate(-a); g.fillStyle = way.b; [[-1, 0], [1, 0], [-2, 1], [-1, 1], [0, 1], [1, 1], [2, 1], [-1, 2], [0, 2], [1, 2], [0, 3]].forEach(([q, w]) => g.fillRect((q - .5) * 1.25, (w - 1.5) * 1.25, 1.3, 1.3)); }
  else if (k === "stars") { const G = g.createRadialGradient(0, 0, 0, 0, 0, 5); G.addColorStop(0, "#fff"); G.addColorStop(.2, way.line + "aa"); G.addColorStop(1, way.line + "00"); g.fillStyle = G; g.fillRect(-5, -5, 10, 10); }
  else if (k === "ribbon" || k === "strip") { g.fillStyle = way.line; const w = k === "strip" ? 1 : 1.3; shape([[-.5, -w], [2.6, -w], [1.5, 0], [2.6, w], [-.5, w]]); g.fill(); }
  else if (k === "lead") { g.fillStyle = way.a; g.strokeStyle = way.line; g.lineWidth = .7; shape([[3.4, 0], [0, 1.9], [-1.6, 0], [0, -1.9]]); g.fill(); g.stroke(); }
  else { g.fillStyle = way.b; g.beginPath(); g.arc(.6, 0, 1.7, 0, 7); g.fill(); g.fillStyle = "#ffffffb0"; g.beginPath(); g.arc(.1, -.6, .55, 0, 7); g.fill(); }
  g.restore();
}
/* the line is drawn to a point between two samples, so it glides instead of stepping */
function strand(g, k) { const f = Math.floor(k.at), q = k.at - f; if (k.at <= .2) return; if (f >= k.n) return drawLine(g, k.pts, 0, k.n); const [x, y] = k.pts[f], [X, Y] = k.pts[f + 1], tip = [x + (X - x) * q, y + (Y - y) * q], p = k.pts.slice(0, f + 1); p.push(tip); drawLine(g, p, 0, f + 1); if (k.n - k.at > 1.5) { const b = k.pts[Math.max(0, f - 2)], c = k.pts[Math.min(k.n, f + 3)]; drawTip(g, ...tip, Math.atan2(c[1] - b[1], c[0] - b[0])); } }
const due = (k, y) => { if (y <= k.key[0]) return 0; if (y >= k.key[k.n]) return k.n; let a = 0, b = k.n; while (b - a > 1) { const m = a + b >> 1; if (k.key[m] > y) b = m; else a = m; } return a + (y - k.key[a]) / (k.key[b] - k.key[a] || 1); };
function thread(dt, jump) {
  const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
  layers.forEach(l => { if (!l.lc || !l.on || !l.lc.width) return; const cover = l.s.matches(".m-cover"), y = end ? 1e9 : (innerHeight * .66 - l.lc.getBoundingClientRect().top) / u; let dirty = false;
    l.strands.forEach(k => { const to = frozen ? k.n : cover && l.untied == null || !(opened || preview) ? 0 : due(k, y), d = to - k.at; k.at = jump || RM || Math.abs(d) < .02 ? to : k.at + (cover ? Math.max(-70 * dt, Math.min(70 * dt, d)) : d * (1 - Math.exp(-dt * 11))); if (Math.abs(k.at - k.was) > .015) dirty = true; });
    if (!dirty) return; const z = u * DPR; l.lg.setTransform(1, 0, 0, 1, 0, 0); l.lg.clearRect(0, 0, l.lc.width, l.lc.height); l.lg.setTransform(z, 0, 0, z, 0, 0); l.strands.forEach(k => { k.was = k.at; strand(l.lg, k); }); });
}
const settle = (g, sp, x, y, t, d = 3) => { const k = clamp(t / d), e = ease(k); if (!k) return; g.save(); g.globalAlpha = e; g.translate(x, y); g.scale(.75 + .25 * e, .75 + .25 * e); put(g, sp); g.restore(); };
/* the line's route down one side of a moment; it always enters and leaves in the middle */
const route = (H, right, wide = 45) => { if (flow.path === "edge") return `M5 0L5 ${H}`; const x = right ? 50 + wide : 50 - wide; return `M50 0C50 15 ${x} 3 ${x} 28L${x} ${H - 34}C${x} ${H - 8} 50 ${H - 14} 50 ${H}`; };
const kinds = () => { const f = L.flowers?.length ? L.flowers : ["cosmos", "daisy", "lavender"]; return f; };
const cast = n => (L.cast?.[n] || { kind: n ? "duck" : "cat" }), frames = (n, pose) => creature(cast(n).kind, cast(n).coat, S.pen, way, u * DPR * .42, pose);
const sizeOf = k => ({ frog: .3, turtle: .27, capybara: .29, penguin: .28 }[k] || .28);
const bowPaths = y => [`M50 ${y}C45 ${y + 12} 38 ${y + 17} 40 ${y + 30}`, `M50 ${y}C40 ${y - 17} 18 ${y - 19} 20 ${y - 5}C22 ${y + 7} 40 ${y + 6} 50 ${y}`, `M50 ${y}C60 ${y - 17} 82 ${y - 19} 80 ${y - 5}C78 ${y + 7} 60 ${y + 6} 50 ${y}`, `M50 ${y}C54 ${y + 12} 62 ${y + 16} 59 ${y + 27}`, `M47 ${y - 1.8}C49 ${y - 4.4} 52 ${y - 4} 53 ${y}C52 ${y + 4} 48 ${y + 4} 47 ${y - 1.8}`];

/* the other two openings, drawn by the same pen as everything else */
function parcel(how, y, l) {
  if (how === "plain") return () => {}; const res = u * DPR * .42, A = blend(way.a, way.paper, .18), B = blend(way.a, "#ffffff", .22), mk = (w, h, fn) => sprite(w, h, w / 2, h / 2, res, S.pen, way, fn), K = .33;
  const seal = mk(80, 70, p => p.fill("M0 26C-44-4-20-38 0-16C20-38 44-4 0 26Z", way.b)), body = how === "envelope" ? mk(230, 160, p => { p.fill("M-100-62H100V66H-100Z", A, 90); p.line("M-98 64L-8-4", 1.4, blend(way.a, "#000000", .3)); p.line("M98 64L8-4", 1.4, blend(way.a, "#000000", .3)); }) : mk(230, 190, p => { p.fill("M-72-24H72V74H-72Z", A, 90); p.fill("M-12-24H12V74H-12Z", way.b, 50); });
  const top = how === "envelope" ? mk(230, 190, p => p.fill("M-100 0H100L0 82Z", B, 80)) : mk(230, 130, p => { p.fill("M-84 20H84V48H-84Z", B, 80); p.fill("M-13 20H13V48H-13Z", way.b, 40); p.fill("M0 20C-16-26-66-24-54 4C-48 18-20 20 0 20Z", way.b); p.fill("M0 20C16-26 66-24 54 4C48 18 20 20 0 20Z", way.b); }), note = mk(200, 130, p => { p.fill("M-84-52H84V52H-84Z", "#fffaf0", 80); [-22, 0, 22].forEach(v => p.line(`M-54 ${v}H${v ? 54 : 30}`, 1.6, way.soft)); });
  return (g, t) => { const k = l.untied == null ? 0 : clamp((performance.now() - l.untied) / 1900); if (k >= 1) return; const a = ease(clamp(k / .4)), b = ease(clamp((k - .25) / .45)), c = clamp((k - .68) / .32); g.save(); g.globalAlpha = 1 - c; g.translate(50, y + (k ? 0 : Math.sin(t * 1.5) * .7) + c * 6); if (!k) g.rotate(Math.sin(t * 1.1) * .012);
    if (how === "envelope") { const flap = () => { g.save(); g.translate(0, -62 * K); g.scale(1, 1 - 2 * a || .01); put(g, top, K); g.restore(); }; if (a > .5) flap(); if (b) { g.save(); g.translate(0, -b * 30); put(g, note, K); g.restore(); } put(g, body, K); if (a <= .5) flap(); if (a < .5) { g.globalAlpha = 1 - a * 2; g.translate(0, 4); put(g, seal, K); } }
    else { put(g, body, K); if (b) { g.save(); g.globalAlpha = b * (1 - c); g.translate(0, -8 - b * 22); put(g, seal, K * (.5 + b)); g.restore(); } g.save(); g.translate(a * 26, -19 - a * 26); g.rotate(a * .7); put(g, top, K); g.restore(); } g.restore(); };
}

/* ---------- the moments ---------- */
const scenes = {
  cover(s, m) {
    const how = flow.opening || "bow", H = Math.max(150, VH()), y = H * .58, bow = bowPaths(y).map(d => points(d, 60, true)); const t = say(s, [m.text, m.sub], 5, H * .15, 90, { align: "center", max: H * .24 }); if (!opened) { seen.unobserve(t.b); t.b.classList.add("in"); }
    const l = layer(s, H, [`M50 ${y}C46 ${y + 14} 57 ${y + 22} ${E + 1} ${H - 14}Q${E} ${H - 6} ${E} ${H}`], () => how !== "bow" ? parcel(how, y, l) : (g, t) => { const k = l.untied == null ? 0 : clamp((performance.now() - l.untied) / 1700), sway = k ? 0 : Math.sin(t * 1.2) * .016; if (k >= 1) return; g.save(); g.translate(50, y); g.rotate(sway); g.translate(-50, -y); bow.forEach((p, i) => { const q = ease(clamp(k * 1.5 - i * .1)); drawLine(g, p, Math.round(60 * q), 60); }); g.restore(); });
    const b = el("button", "untie o-" + how, `top:${y - 24}cqw`); b.type = "button"; b.append(el("span", "", "", m.button || "untie me")); s.append(b); if (how === "plain") place(b, s, "button"); l.untied = opened ? -1e9 : null; if (!opened && l.strands[0]) l.strands[0].at = 0; b.disabled = opened;
    b.onclick = () => { opened = true; l.untied = performance.now(); b.disabled = true; document.body.classList.remove("shut"); mute.classList.add("in"); wake(); };
  },
  garden(s, m, i) {
    const { t, e } = blocks(s, [m.text, m.sub], m.photos, 9, 80, i % 2), H = tall(e + (m.plain ? 16 : 62)), base = H - 11;
    layer(s, H, [route(H, !(i % 2))], () => { const bg = patch(106, 56, way.ground, S.pen, way), F = bed({ n: 24, lo: 24, hi: m.words === "below" ? 40 : clamp(e * .75, 50, 118), base, kinds: kinds(), pen: S.pen, way, res: u * DPR * .42 }); return (g, t) => { settle(g, bg, 50, H - 32, t); F(g, t); }; }); return t;
  },
  walk(s, m, i) {
    const { t, e } = blocks(s, [m.text, m.sub], m.photos, 11, 78, i % 2), H = tall(e + (m.plain ? 16 : 60)), y = H - 26;
    layer(s, H, [m.plain ? route(H, 0) : `M${E} 0${E === 5 ? "" : "C50 11 5 -2 5 24"}L5 ${y - 26}C5 ${y - 6} 2 ${y} 14 ${y}C40 ${y + .8} 62 ${y - .8} 84 ${y}C98 ${y} 92 ${H - 14} 70 ${H - 12}C54 ${H - 10} ${E} ${H - 8} ${E} ${H}`], () => {
      const bg = patch(108, 34, way.ground, S.pen, way), two = [0, 1].map(n => [frames(n), cast(n).kind, sizeOf(cast(n).kind), n * 36]), all = L.little ? [...two, ...[0, 1, 0].map((n, j) => [frames(n), cast(n).kind, sizeOf(cast(n).kind) * .52, 62 + j * 17])] : two, span = L.little ? 235 : 185;
      return (g, t) => { settle(g, bg, 50, y - 2, t); const f = RM ? 78 : still && t < 9.2 ? 78 : (t * 9 + (still ? 0 : -20)) % span; all.forEach(([fr, k, z, gap], n) => { const x = f - gap; if (x > -26 && x < 122) walk(g, fr, k, x, y, z, t + n * .37, RM); }); }; }); return t;
  },
  pond(s, m, i) {
    const { t, e } = blocks(s, [m.text, m.sub], m.photos, 9, 80, i % 2), H = tall(e + (m.plain ? 16 : 108)), y0 = e + 14, pads = [[20, 8], [52, 20], [80, 8], [26, 42], [66, 48], [86, 68]].map(([x, y]) => [x, y0 + y]), flip = i % 2, a = flip ? 5 : 95, b = 100 - a;
    layer(s, H, [flow.path === "edge" || m.plain ? route(H, flip ? 0 : 1) : `M50 0C50 11 ${a} -2 ${a} 24L${a} ${e - 24}C${a} ${e + 4} ${b} ${e - 4} ${b} ${e + 26}L${b} ${H - 40}C${b} ${H - 10} 50 ${H - 16} 50 ${H}`], () => {
      const res = u * DPR * .5, bg = patch(112, 100, way.water, S.pen, way), leaves = pads.map(() => lily(S.pen, way, res)), coats = [L.frog || "Green", "Pink"], F = coats.map(c => [creature("frog", c, S.pen, way, res)[0], creature("frog", c, S.pen, way, res, "leap")[0]]), fr = [{ i: 0, next: 2.2 }, { i: 4, next: 3.6 }], rings = [];
      return (g, t) => { settle(g, bg, 50, y0 + 38, t, 3.5); g.strokeStyle = way.dark || S.dark ? way.soft : way.ink; g.lineWidth = S.pen === "pixel" ? .8 : .24;
        rings.forEach(q => { for (let n = 0; n < 3; n++) { const k = (t - q.t) / 2.4 - n * .14; if (k > 0 && k < 1) { g.globalAlpha = .4 * (1 - k); g.beginPath(); g.ellipse(q.x, q.y, 9 + k * 13, 4 + k * 6, 0, 0, 7); g.stroke(); } } }); g.globalAlpha = 1; while (rings[0] && t - rings[0].t > 3.4) rings.shift();
        pads.forEach(([x, y], n) => { const hit = rings.reduce((v, q) => q.p === n ? Math.max(v, Math.exp(-(t - q.t) * 3) * Math.sin((t - q.t) * 9) * 1.3) : v, 0); g.save(); g.globalAlpha = clamp(t - .5 - n * .15); g.translate(x, y + Math.sin(t * .8 + n) * .35 + hit); put(g, leaves[n], .4); g.restore(); });
        fr.forEach((f, n) => { if (t < 1.2) return; if (f.next < t - 1.5) f.next = t + n * 1.3; const [x, y] = pads[f.i]; if (!RM && t > f.next && f.to == null) { const o = pads.map((_, k) => k).filter(k => k !== f.i && !fr.some(q => q.i === k || q.to === k) && Math.hypot(pads[k][0] - x, pads[k][1] - y) < 46); if (o.length) f.to = pick(o); else f.next = t + 1; }
          g.save(); g.globalAlpha = clamp(t - 1.2); if (f.to != null) { const [X, Y] = pads[f.to], k = clamp((t - f.next) / .72); f.left = X < x; g.translate(x + (X - x) * k, y + (Y - y) * k - Math.sin(k * Math.PI) * 17); g.scale(f.left ? -1 : 1, 1); g.rotate(-.35 + k * .95); put(g, F[n][1], .3); if (k >= 1) { f.i = f.to; f.to = null; f.next = t + rand(2.4, 5); rings.push({ x: X, y: Y, t, p: f.i }); } } else { g.translate(x, y + 1 + Math.sin(t * .8 + f.i) * .35); g.scale(f.left ? -1 : 1, 1 + Math.sin(t * 2.6 + n) * .012); put(g, F[n][0], .3); } g.restore(); }); }; }); return t;
  },
  sky(s, m, i) {
    const id = (m.photos || []).find(p => P.photos[p]), h = id ? 104 : 40, low = m.words === "below"; let t, y; if (low) { y = 16; t = say(s, [m.text, m.sub], 9, y + h + 8, 82, { align: "center" }); } else { t = say(s, [m.text, m.sub], 9, 18, 82, { align: "center" }); y = t.end + 7; } const H = tall(Math.max(y + h, t.end) + 36); if (id) print(s, id, box(13, y, 74, h, i % 2 ? 1.2 : -1.2), "hero");
    layer(s, H, [route(H, i % 2, 46)], () => { const bg = patch(116, h + (S.pen === "glass" ? 12 : 34), way.water, S.pen, way); return (g, t) => settle(g, bg, 50, y + h / 2, t, 4); }); if (m.effect !== "none") over(s, H, () => effect(m.effect || "stars", way, S.pen, 100, H)); return t;
  },
  numbers(s, m, i) {
    const how = m.arr || "zigzag", zig = !["left", "center", "grid"].includes(how), t = say(s, [m.text], 9, 18, 82, { align: how === "left" ? "left" : "center" }); let y = t.end + 12, row = 0; const at = [];
    (m.stats || []).filter(q => q[0]).forEach(([n, label], k) => { const r = zig && k % 2, grid = how === "grid", b = el("div", "stat", (grid ? box(k % 2 ? 52 : 10, y, 38) : how === "center" ? box(12, y, 76) : box(r ? 26 : 12, y, how === "left" ? 76 : 62)) + `text-align:${r ? "right" : zig || how === "left" ? "left" : "center"}`); place(b, s, "stat" + k); const num = el("strong", "", "", n); b.append(num, el("span", "", "", label)); s.append(b); let z = 1; while (num.scrollWidth > b.clientWidth && z > .3) num.style.fontSize = `calc(var(--stat) * ${z -= .08})`; watch(b); if (!still && /^[\d,.]+$/.test(n)) counting.push({ b, num, n }); const end = y + b.offsetHeight / u; at.push([y, end]); if (grid) { row = Math.max(row, end); if (k % 2) { y = row + 10; row = 0; } } else y = end + 13; });
    let d = "M50 0C50 11 93 0 93 22", x = 93; at.forEach(([, end], k) => { const n = at[k + 1]; d += `L${x} ${end}`; if (n) { const X = 102 - x; d += `C${x} ${end + 11} ${X} ${n[0] - 8} ${X} ${n[0] + 5}`; x = X; } });
    y = Math.max(y, row + 10); const H = tall(y + 22); if (!zig || flow.path === "edge") d = route(H, 1); const last = at.length ? at.at(-1)[1] : 24; if (zig && flow.path !== "edge") d += `C${x} ${last + 18} 50 ${H - 20} 50 ${H}`;
    layer(s, H, [d], () => { const k = [frames(0), frames(1)], ends = [cast(0).kind, cast(1).kind]; return (g, t) => { k.forEach((f, n) => { const a = ease(clamp((t - 1 - n * .4) / 1.6)); if (a) walk(g, f, ends[n], (n ? 78 : 22) + (n ? 1 : -1) * 30 * (1 - a), H - 4, sizeOf(ends[n]) * .8, t, a >= 1); }); }; }); return t;
  },
  letter(s, m, i) {
    const f = el("article", "letter", box(9, 16, 82, 0, i % 2 ? .8 : -.8) + (m.align ? `text-align:${m.align}` : "")); place(f, s, "letter"); const b = el("div", "words"); let d = words(b.appendChild(el("h2", "big")), m.text || "", .1) + .3; d = words(b.appendChild(el("p", "body")), m.body || "", d) + .3; words(b.appendChild(el("p", "small")), m.sub || "", d); f.append(b); b.querySelectorAll("span").forEach((n, k) => n.style.transitionDelay = `${.2 + k * .06}s`); s.append(f); watch(f); watch(b);
    const H = tall(16 + f.offsetHeight / u + (m.plain ? 18 : 40)); layer(s, H, [route(H, i % 2, 46)], () => { const F = bed({ n: 12, lo: 12, hi: 40, base: H - 6, kinds: kinds(), pen: S.pen, way, res: u * DPR * .42 }); return (g, t) => F(g, t); }); return { b };
  },
  clip(s, m, i) {
    const v = m.video && urls[m.video], id = (m.photos || []).find(p => P.photos[p]); let f; if (v) { f = el("figure", "print hero", box(13, 14, 74, 112, -1)); f.dataset.n = "REC"; const e = document.createElement("video"); Object.assign(e, { muted: true, playsInline: true, loop: true, crossOrigin: "anonymous", src: v }); e.setAttribute("muted", ""); e.setAttribute("playsinline", ""); vids.observe(e); f.append(e); s.append(f); place(f, s, "p0"); watch(f); } else if (id) f = print(s, id, box(13, 14, 74, 112, -1), "hero slow");
    const y = f ? 136 : 16, t = say(s, [m.text, m.sub], 8, y, 84, { align: "center" }), H = tall(t.end + 26); layer(s, H, [route(H, i % 2, 46)], () => { const bg = patch(116, 136, way.ground, S.pen, way); return (g, t) => settle(g, bg, 50, 72, t, 4); }); return t;
  },
  heart(s, m, i) {
    const all = Object.keys(P.photos).filter(k => !P.photos[k].meme); if (m.arr && m.arr !== "heart") { const { t, e } = blocks(s, [m.text, m.sub], all.slice(0, 18), 9, 82, i % 2, { align: "center" }), H = tall(e + 26); layer(s, H, [route(H, i % 2, 46)], () => () => {}); return t; } let names = all.slice(0, 18); while (names.length && names.length < 10) names = names.concat(all).slice(0, Math.max(10, names.length)); const H = tall(190), half = r => { const X = x => r ? 100 - x : x; return [`M50 42C${X(44)} 12 ${X(8)} 12 ${X(8)} 52C${X(8)} 88 ${X(40)} 116 50 146`, `M${E} 0C${E === 5 ? "5 12 46 6" : `50 14 ${X(48)} 26`} 50 42C${X(44)} 12 ${X(8)} 12 ${X(8)} 52C${X(8)} 88 ${X(40)} 116 50 146C${X(53)} 160 ${E} ${H - 30} ${E} ${H}`]; }; s.keep = [half(0)[0], half(1)[0]];
    const n = Math.ceil(names.length / 2), w = clamp(122 / names.length, 12, 17); [0, 1].forEach(r => { const p = points(half(r)[0], 100, true); names.filter((_, k) => k % 2 === r).forEach((k, j) => { const a = p[Math.round(100 * (.12 + j * .84 / Math.max(1, n - .5)))] || p[100]; print(s, k, box(a[0] - w / 2, a[1] - 1.5, w, w * 1.2, rand(-5, 5)), "peg"); }); });
    layer(s, H, [half(0)[1], half(1)[1]], () => () => {}); return say(s, [m.text, m.sub], 27, 52, 46, { align: "center", max: 46 });
  },
  booth(s, m, i) {
    const ids = (m.photos || []).filter(p => P.photos[p]); if (m.arr && m.arr !== "strips") { const { t, e } = blocks(s, [m.text], ids, 8, 84, i % 2, { align: "center" }), H = tall(e + 28); layer(s, H, [route(H, !(i % 2), 46)], () => () => {}); return t; }
    const low = m.words === "below", n = Math.ceil(ids.length / 2); let t = low ? null : say(s, [m.text], 8, 18, 84, { align: "center" }), y = low ? 16 : t.end + 9, e = y;
    [ids.slice(0, n), ids.slice(n)].forEach((g, k) => { if (!g.length) return; const f = el("figure", "booth", box(ids.length === 1 ? 30 : k ? 52 : 11, y + k * 14, ids.length === 1 ? 40 : 37, 0, k ? 3 : -2.5)), st = el("div", "strip"); g.forEach(p => st.append(crop(p))); f.append(st); s.append(f); place(f, s, "strip" + k); watch(f); e = Math.max(e, y + k * 14 + f.offsetHeight / u); });
    t ||= say(s, [m.text], 8, e + 9, 84, { align: "center" }); const H = tall(Math.max(e, t.end) + 30); layer(s, H, [route(H, !(i % 2), 46)], () => () => {}); return t;
  },
  question(s, m) {
    const H = Math.max(195, VH()), y = 104, t = say(s, [m.text], 13, 0, 74, { align: "center", max: 46 }); t.b.style.top = 62 - t.b.offsetHeight / u / 2 + "cqw";
    layer(s, H, [`M${E} 0C${E === 5 ? "5 20" : "50 22"} 12 22 8 52C5 82 18 ${y - 7} 43 ${y}`, `M${E} 0C${E === 5 ? "5 14 92 8" : "50 22 88 22"} 92 52C95 82 82 ${y - 7} 57 ${y}`], () => { const bg = patch(110, 60, way.ground, S.pen, way), F = bed({ n: 24, lo: 20, hi: 80, base: H - 7, kinds: kinds(), pen: S.pen, way, res: u * DPR * .42 }), k = [frames(0), frames(1)], q = [cast(0).kind, cast(1).kind]; return (g, t) => { settle(g, bg, 50, H - 28, t); F(g, t); if (S.pen === "glow" || S.pen === "print") { g.save(); g.globalAlpha = clamp(t / 3); g.translate(50, H - 13); g.scale(1, .42); const G = g.createRadialGradient(0, 0, 8, 0, 0, 42); G.addColorStop(0, way.paper); G.addColorStop(.6, way.paper + "e0"); G.addColorStop(1, way.paper + "00"); g.fillStyle = G; g.fillRect(-42, -42, 84, 84); g.restore(); } q.forEach((kind, n) => { const w = 1 - ease(clamp(t / 5)), x = (n ? 67 : 33) + (n ? 1 : -1) * w * 60; g.save(); g.translate(x, 0); if (n) g.scale(-1, 1); walk(g, k[n], kind, 0, H - 4, sizeOf(kind) * 1.05, t, w < .02 || RM); g.restore(); }); }; });
    const b = el("button", "yes", `top:${y - 7}cqw`, m.button || "Yes"); b.type = "button"; s.append(b); watch(b); cue(m.afterSong, () => said); b.onclick = () => { if (said) return; said = true; music(); b.classList.add("done"); scrollTo({ top: 1e9, behavior: "smooth" }); ending(s, m); }; return t;
  }
};
/* an extra layer in front of the photos, for weather and fireworks */
function over(s, H, make) { const c = el("canvas", "art front", box(0, 0, 100, H)); s.append(c); const l = { s, c, g: c.getContext("2d"), H, strands: [], make, t: still ? 3 : 0, on: false }; layers.push(l); live.observe(c); }

/* ---------- after the button ---------- */
function ending(s, m) {
  wall?.remove(); wall = el("div", "wall"); const kind = m.finale || "fireworks", pile = kind === "photos" || kind === "everything", w = innerWidth, h = innerHeight; let n = 0;
  if (pile) { const pics = Object.keys(P.photos), funny = pics.filter(k => P.photos[k].meme), pool = funny.length > 4 ? funny : pics, cols = Math.max(3, Math.round(w / 122)), rows = Math.max(5, Math.round(h / 122)), size = Math.max(w / cols, h / rows) * 1.12, mix = a => a.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]), spots = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) spots.push([c, r]);
    let deck = []; const land = []; mix(spots).forEach(([c, r], i) => { if (!deck.length) deck = mix(pool); const id = deck.pop(), many = i % 4 === 1 ? 4 : i % 4 === 3 ? 2 : 1, x = (c + .5) / cols * 100, y = (r + .5) / rows * 100, dx = x > 50 ? -1 : 1, tilt = rand(-7, 7), z = size * (many > 1 ? .86 : rand(.98, 1.14)); for (let k = 0; k < many; k++) land.push([i + k * .55, id, `left:calc(${x}% + ${(k - (many - 1) / 2) * dx * 13}px);top:calc(${y}% + ${(k - (many - 1) / 2) * 13}px);width:${z}px;height:${z}px;--r:${tilt + k * 1.5 * dx}deg;`]); });
    land.sort((a, b) => a[0] - b[0]).forEach(([, id, css]) => { const f = el("div", "tile", css + `z-index:${++n};animation-delay:${Math.round(3200 * (n / land.length) ** .62)}ms`), i = new Image(); i.crossOrigin = "anonymous"; i.src = urls[id]; i.alt = ""; i.style.objectPosition = `${(P.photos[id].x ?? .5) * 100}% ${(P.photos[id].y ?? .5) * 100}%`; f.append(i); wall.append(f); }); }
  const wait = pile ? 3.4 : .9, card = el("div", "after", `z-index:${n + 3};animation-delay:${wait}s`); card.append(el("h2", "big", "", m.after || "")); wall.append(card); wall.setAttribute("role", "status"); wall.classList.toggle("veil", !pile); const night = kind === "fireworks", lit = () => night && !(S.dark || way.dark) ? { ...way, a: blend(way.a, "#ffffff", .4), b: blend(way.b, "#fff0c8", .35), c: blend(way.c, "#ffffff", .4), line: blend(way.line, "#ffffff", .3) } : way; wall.classList.toggle("night", night);
  if (kind !== "photos") { const c = el("canvas", "sparks", `z-index:${n + 2}`); c.width = w * DPR; c.height = h * DPR; wall.append(c); const g = c.getContext("2d"), z = w / 100 * (w > 600 ? .5 : 1), f = effect(kind === "everything" ? "fireworks" : kind, lit(), S.pen, w / z, h / z, night ? 2.4 : 1.8), t0 = performance.now() + (kind === "everything" ? wait * 1000 : 0), mine = wall; const tick = now => { if (wall !== mine) return; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.setTransform(z * DPR, 0, 0, z * DPR, 0, 0); if (now > t0) f(g, (now - t0) / 1000); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
  document.body.append(wall); let k = 1; const h2 = card.firstChild; while ((h2.scrollWidth > h2.clientWidth + 2 || h2.offsetHeight > h * .4) && k > .3) h2.style.setProperty("--fit", k -= .07); wall.anchor = s;
}

/* ---------- put the page together ---------- */
let counting = [];
export async function show(project, blobs, { focus = null, calm = false, edit = false, freeze = false } = {}) {
  const me = ++run; P = project; flow = P.layout || {}; E = flow.path === "edge" ? 5 : 50; select(null); L = P.look; S = getStyle(L); way = getWay(L); urls = blobs; preview = edit; still = calm; frozen = freeze; if (!edit) opened = opened && calm; else if (calm) opened = focus != null ? focus > 0 : scrollY > innerHeight * .12; else opened = false; said = false; wall?.remove(); wall = null;
  await Promise.all([...new Set(P.moments.map((m, i) => fontFor(L, i, m.font)).concat(S.small || []))].map(f => document.fonts.load(`20px ${f}`))); if (me !== run || !paper.clientWidth) return; /* hidden, as the preview is on phones while editing */
  const keep = scrollY; layers.forEach(l => live.unobserve(l.c)); layers = []; cues = []; counting = []; count = 0; paper.replaceChildren(); W = paper.clientWidth; u = W / 100;
  const b = document.body; b.className = `st-${L.style} pen-${S.pen} ${S.dark || way.dark ? "dark" : ""} ${L.photoLook === "natural" ? "natural" : ""} ${calm ? "calm" : ""} ${opened || edit ? "" : "shut"}`; document.documentElement.classList.toggle("paged", flow.pace === "pages" && !freeze); setPlacing(false); Object.entries({ paper: way.paper, ink: way.ink, soft: way.soft, line: way.line, a: way.a, b: way.b, c: way.c, grid: way.grid || way.paper }).forEach(([k, v]) => document.documentElement.style.setProperty("--" + k, v)); document.querySelector("meta[name=theme-color]").content = way.paper; mute.classList.toggle("in", opened && !!ctx); tinted = -1;
  P.moments.forEach((m, i) => { const f = fontFor(L, i, m.font), s = el("section", "moment m-" + m.type, `--font:${f};--k:${fontScale[f]};--small:${S.small || f};--ks:${fontScale[S.small || f]}`); paper.append(s); s.m = m; const t = scenes[m.type](s, m, i); cue(m.song, m.type === "cover" ? () => true : above(t?.b || s)); });
  if (ctx) Object.keys(tracks).forEach(k => { if (!cues.some(c => c.key === k)) { tracks[k].a.pause(); delete tracks[k]; if (playing === k) playing = ""; } });
  if (focus != null) go(focus, false); else if (calm) scrollTo(0, keep); else scrollTo(0, 0);
  if (calm && !freeze) { /* after an edit, what's on screen stays put and everything further down is ready to happen again */
    still = false; const low = innerHeight; paper.querySelectorAll(".in").forEach(n => { if (n.getBoundingClientRect().top > low) { n.classList.remove("in"); seen.observe(n); } }); layers.forEach(l => { if (l.c.getBoundingClientRect().top > low) l.t = 0; else if (l.strands.length && !opened) l.t = 9; });
    jump = true; requestAnimationFrame(() => requestAnimationFrame(() => { if (me === run) document.body.classList.remove("calm"); })); }
}
export function go(i, smooth = true) { const s = paper.children[i]; if (s) scrollTo({ top: s.offsetTop, behavior: smooth ? "smooth" : "instant" }); }
export { setPlacing };
export const where = () => [...paper.children].findLastIndex(s => s.getBoundingClientRect().top < innerHeight * .5);

let tinted = -1, jump = false, last = performance.now(), slow = 0, rw = innerWidth, rt; history.scrollRestoration = "manual";
addEventListener("resize", () => { if (innerWidth === rw || !P) return; clearTimeout(rt); rt = setTimeout(() => { rw = innerWidth; show(P, urls, { calm: true, edit: preview, focus: Math.max(0, where()) }); }, 200); });
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now; slow += dt; if (!P) return requestAnimationFrame(frame);
  /* scrolling past the bow in the editor unties it */
  if (preview && !opened && !frozen && scrollY > innerHeight * .12) { opened = true; layers.forEach(l => { if (l.untied === null) l.untied = now; }); const b = paper.querySelector(".untie"); if (b) b.disabled = true; }
  const ready = layers.some(l => l.lc?.width); thread(dt, jump); if (ready) jump = false;
  if (slow > .03) { const step = slow; slow = 0;
    layers.forEach(l => { if (!l.on || !l.c.width) return; l.draw ||= l.make(); const r = l.c.getBoundingClientRect(), z = u * DPR; if (l.t || r.top < innerHeight * .74) l.t += RM ? 20 : step;
      l.g.setTransform(1, 0, 0, 1, 0, 0); l.g.clearRect(0, 0, l.c.width, l.c.height); l.g.setTransform(z, 0, 0, z, 0, 0); l.draw(l.g, l.t); });
    /* the paper takes on a little of each moment's color as you reach it */
    const at = where(); if (at !== tinted) { tinted = at; const m = P.moments[at], c = [way.a, way.c, way.b][at % 3]; document.body.style.backgroundColor = !m || ["cover", "question"].includes(m.type) || S.pen === "print" ? "" : blend(way.paper, c, way.dark || S.dark ? .07 : .1); }
    counting.forEach(q => { if (!q.b.classList.contains("in")) return; q.t0 ??= now; const k = clamp((now - q.t0) / 1600), v = +q.n.replace(/,/g, ""); q.num.textContent = k < 1 ? Math.round(v * ease(k)).toLocaleString("en-US") : q.n; q.done = k >= 1; }); counting = counting.filter(q => !q.done); music();
    if (wall?.anchor) { const d = Math.max(0, wall.anchor.getBoundingClientRect().bottom - innerHeight); wall.style.transform = `translateY(${d}px)`; wall.style.visibility = d > innerHeight ? "hidden" : ""; } }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
