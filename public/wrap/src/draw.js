/* The art engine. Every animal and flower is described once as simple shapes,
   and a "pen" decides how those shapes look: painted, cut out, glowing, chalked, printed or pixelled. */
const NS = "http://www.w3.org/2000/svg", R = Math.random;
export const rand = (a, b) => a + R() * (b - a), pick = a => a[Math.floor(R() * a.length)], clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = t => 1 - (1 - t) ** 3;
const gauss = () => (R() + R() + R() + R() - 2) / 1.2;
const probe = document.createElementNS(NS, "path"), memo = new Map();
export function points(d, n = 48, open = false) {
  if (typeof d !== "string") return d; const key = d + n + open; if (memo.has(key)) return memo.get(key);
  probe.setAttribute("d", d); const L = probe.getTotalLength(), o = Array.from({ length: open ? n + 1 : n }, (_, i) => { const p = probe.getPointAtLength(L * i / n); return [p.x, p.y]; }); memo.set(key, o); return o;
}
const trace = (g, p, close = true) => { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); if (close) g.closePath(); };
/* a soft tube along a curve: tails, legs, stems, necks */
export function tube(d, w0, w1 = w0, n = 14) {
  const p = points(d, n, true), a = [], b = []; p.forEach((q, i) => { const s = p[Math.max(0, i - 1)], e = p[Math.min(n, i + 1)], l = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1, w = (w0 + (w1 - w0) * i / n) / 2, nx = -(e[1] - s[1]) / l * w, ny = (e[0] - s[0]) / l * w; a.push([q[0] + nx, q[1] + ny]); b.unshift([q[0] - nx, q[1] - ny]); });
  const cap = (c, from, r, s) => Array.from({ length: 5 }, (_, i) => { const t = from + s * (i + 1) / 6 * Math.PI; return [c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r]; }), end = p[n], pe = p[n - 1], st = p[0], ps = p[1];
  const ae = Math.atan2(end[1] - pe[1], end[0] - pe[0]), as = Math.atan2(st[1] - ps[1], st[0] - ps[0]);
  return [...a, ...cap(end, ae + Math.PI / 2, w1 / 2, -1), ...b, ...cap(st, as + Math.PI / 2, w0 / 2, -1)];
}
export const oval = (x, y, rx, ry = rx, rot = 0, n = 36) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832, c = Math.cos(a) * rx, s = Math.sin(a) * ry; return [x + c * Math.cos(rot) - s * Math.sin(rot), y + c * Math.sin(rot) + s * Math.cos(rot)]; });

/* ---------- colour helpers ---------- */
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), toHex = a => "#" + a.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, t) => { const A = hex(a), B = hex(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
export const lum = c => { const [r, g, b] = hex(c); return (r * .3 + g * .59 + b * .11) / 255; };

/* ---------- pens ---------- */
function rough(p, amt, times = 2) { for (let k = 0; k < times; k++) { const o = []; p.forEach((a, i) => { const b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); o.push(a, [(a[0] + b[0]) / 2 + gauss() * l * amt, (a[1] + b[1]) / 2 + gauss() * l * amt]); }); p = o; } return p; }
export function wash(g, p, c, { layers = 14, alpha = .085, amt = .28, edge = .3, bleed = 5 } = {}) {
  const cols = Array.isArray(c) ? c : [c, mix(c, "#4a3b34", .22), mix(c, "#33261f", .45)], xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, S = Math.max(w, h);
  for (let i = 0; i < layers; i++) { trace(g, rough(p, amt)); g.globalAlpha = alpha; g.fillStyle = cols[0]; g.fill(); }
  g.save(); trace(g, rough(p, amt * .6)); g.clip();
  for (let i = 0; i < bleed * cols.length; i++) { const x = x0 + R() * w, y = y0 + R() * h, r = S * rand(.18, .5), G = g.createRadialGradient(x, y, 0, x, y, r), k = cols[i % cols.length]; G.addColorStop(0, k); G.addColorStop(1, k + "00"); g.globalAlpha = .3; g.fillStyle = G; g.fillRect(x0, y0, w, h); }
  g.restore(); g.globalAlpha = edge; g.strokeStyle = cols.at(-1); g.lineWidth = Math.min(1, S * .02); trace(g, rough(p, amt * .4)); g.stroke(); g.globalAlpha = 1;
}
function inkLine(g, p, w, col, a = .8) { g.strokeStyle = col; g.lineCap = "round"; const ph = rand(0, 6); for (let i = 1; i < p.length; i++) { g.globalAlpha = a * (.7 + .3 * Math.sin(i * .5 + ph)); g.lineWidth = w * (.7 + .4 * Math.sin(i * .33 + ph)); g.beginPath(); g.moveTo(...p[i - 1]); g.lineTo(...p[i]); g.stroke(); } g.globalAlpha = 1; }
/* a printer's screen: tone 0 is paper, 1 is solid */
const screens = new Map();
function screen(col, tone) { const k = col + tone.toFixed(1); if (screens.has(k)) return screens.get(k); const c = document.createElement("canvas"); c.width = c.height = 12; const g = c.getContext("2d"); g.fillStyle = col; const r = Math.sqrt(tone) * 5.6; for (const [x, y] of [[0, 0], [12, 0], [0, 12], [12, 12], [6, 6]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } screens.set(k, c); return c; }

const LEAD = "#231c26", bounds = p => { const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys); return [x, y, Math.max(...xs) - x, Math.max(...ys) - y]; };
export const vivid = (c, k) => { const v = hex(c), m = lum(c) * 255; return toHex(v.map(q => m + (q - m) * k)); };
/* rows of short strokes across a box, the base of thread and crayon */
function stitches(g, x, y, w, h, c, a, gap, len, alpha = 1) { const S = Math.hypot(w, h) / 2 + 2; g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(a); g.lineCap = "round"; g.globalAlpha = alpha; for (let r = -S, n = 0; r < S; r += gap, n++) for (let q = -S - (n % 2) * len / 2; q < S; q += len) { g.strokeStyle = mix(c, R() < .5 ? "#ffffff" : "#2a1a10", R() * .22); g.lineWidth = gap * .95; g.beginPath(); g.moveTo(q, r + gauss() * gap * .15); g.lineTo(q + len * .92, r + gauss() * gap * .15); g.stroke(); } g.restore(); }

/* pass: some pens draw the whole picture more than once (outline first, colour after) */
export const pens = {
  paint: { passes: ["all"], fill: (g, p, c) => wash(g, p, c), line: (g, p, w, c) => inkLine(g, p, w * .8, mix(c, "#3d322d", .4)), dot: (g, x, y, r, c) => { g.fillStyle = c; g.globalAlpha = .92; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = 1; } },
  sticker: { passes: ["cut", "ink", "colour"],
    fill(g, p, c, way, pass) { g.lineJoin = "round"; trace(g, p); if (pass === "cut") { g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = 8; g.stroke(); g.fill(); } else if (pass === "ink") { g.strokeStyle = way.ink; g.lineWidth = 2.6; g.stroke(); } else { g.fillStyle = c; g.fill(); g.save(); g.clip(); g.translate(1.6, 1.8); trace(g, p); g.strokeStyle = "#ffffff66"; g.lineWidth = 2; g.stroke(); g.restore(); g.strokeStyle = way.ink; g.lineWidth = .7; trace(g, p); g.stroke(); } },
    line(g, p, w, c, way, pass) { if (pass !== "colour") return; trace(g, p, false); g.strokeStyle = way.ink; g.lineCap = "round"; g.lineWidth = w * 1.1; g.stroke(); }, dot(g, x, y, r, c, way, pass) { if (pass === "colour") { g.fillStyle = lum(c) < .4 ? way.ink : c; g.beginPath(); g.arc(x, y, r * 1.1, 0, 7); g.fill(); } } },
  glow: { passes: ["all"],
    fill(g, p, c, way) { trace(g, p); g.fillStyle = mix(way.paper, way.line, .1); g.fill(); g.save(); g.strokeStyle = way.line; g.lineWidth = .7; g.lineJoin = "round"; g.shadowColor = way.line; g.shadowBlur = 9; g.stroke(); g.restore(); const n = p.length; g.fillStyle = mix(way.line, "#ffffff", .7); for (let i = 0; i < n; i += Math.max(7, Math.round(n / 5))) { g.beginPath(); g.arc(...p[i], rand(.7, 1.5), 0, 7); g.fill(); } },
    line(g, p, w, c, way) { trace(g, p, false); g.strokeStyle = way.line; g.globalAlpha = .75; g.lineWidth = w * .7; g.lineCap = "round"; g.stroke(); g.globalAlpha = 1; }, dot(g, x, y, r, c, way) { g.fillStyle = mix(way.line, "#ffffff", .7); g.beginPath(); g.arc(x, y, r * .9, 0, 7); g.fill(); } },
  chalk: { passes: ["all", "pencil"],
    fill(g, p, c, way, pass) { trace(g, p); if (pass === "all") { const v = 60 + lum(c) * 185; g.fillStyle = toHex([v, v * .985, v * .96]); g.fill(); g.strokeStyle = "#0c0b0b"; g.lineWidth = .8; g.stroke(); } else if (p.length >= 40) { g.strokeStyle = way.line; g.lineCap = "round"; for (let k = 0; k < 2; k++) { g.globalAlpha = .55; g.lineWidth = rand(1, 1.7); trace(g, p.map(q => [q[0] + gauss() * .7 + 1, q[1] + gauss() * .7 - .6])); g.stroke(); } g.globalAlpha = 1; } },
    line(g, p, w, c, way, pass) { if (pass !== "all") return; trace(g, p, false); g.strokeStyle = lum(c) > .5 ? "#fff" : "#141313"; g.lineCap = "round"; g.lineWidth = w; g.stroke(); }, dot(g, x, y, r, c, way, pass) { g.fillStyle = lum(c) > .6 ? "#fff" : "#0c0b0b"; if (pass === "pencil") { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } } },
  print: { passes: ["first", "second"],
    fill(g, p, c, way, pass) { const L = lum(c); trace(g, p); if (pass === "first") { g.fillStyle = way.paper; g.fill(); if (L < .75) { g.save(); g.clip(); const t = clamp(1.05 - L * 1.3, .12); if (t > .85) { g.fillStyle = way.a; g.fillRect(-200, -200, 400, 400); } else { const s = g.createPattern(screen(way.a, t), "repeat"); s.setTransform(new DOMMatrix().rotate(22).scale(.2)); g.fillStyle = s; g.fillRect(-200, -200, 400, 400); } g.restore(); } trace(g, p); g.strokeStyle = way.a; g.lineWidth = 1.5; g.lineJoin = "round"; g.stroke(); } else if (L > .34) { g.save(); g.translate(1.5, 1.1); g.globalCompositeOperation = "multiply"; g.globalAlpha = L > .85 ? .22 : .9; trace(g, p); g.fillStyle = way.b; g.fill(); g.restore(); } },
    line(g, p, w, c, way, pass) { if (pass !== "second") return; trace(g, p, false); g.strokeStyle = way.a; g.lineCap = "round"; g.lineWidth = w * 1.3; g.stroke(); }, dot(g, x, y, r, c, way, pass) { if (pass === "second") { g.fillStyle = lum(c) > .6 ? way.paper : way.a; g.beginPath(); g.arc(x, y, r * 1.15, 0, 7); g.fill(); } } },
  pixel: { passes: ["all"], low: .42, fill(g, p, c) { trace(g, p); g.fillStyle = c; g.fill(); }, line(g, p, w, c) { trace(g, p, false); g.strokeStyle = c; g.lineWidth = Math.max(2.2, w); g.stroke(); }, dot(g, x, y, r, c) { g.fillStyle = c; const s = Math.max(2.4, r * 1.6); g.fillRect(x - s / 2, y - s / 2, s, s); } },
  /* layered card: every piece throws a small shadow on the one below */
  cut: { passes: ["all"], fill(g, p, c) { g.save(); g.shadowColor = "#2a160e70"; g.shadowBlur = 7; g.shadowOffsetX = 1.5; g.shadowOffsetY = 4; trace(g, p); g.fillStyle = vivid(c, 1.15); g.fill(); g.restore(); g.save(); trace(g, p); g.clip(); trace(g, p); g.strokeStyle = "#ffffff59"; g.lineWidth = 1.3; g.stroke(); g.restore(); }, line(g, p, w, c) { trace(g, p, false); g.strokeStyle = c; g.globalAlpha = .7; g.lineCap = "round"; g.lineWidth = w * .9; g.stroke(); g.globalAlpha = 1; }, dot(g, x, y, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } },
  /* satin stitch: rows of short threads, each a slightly different shade */
  thread: { passes: ["all"], fill(g, p, c) { const C = vivid(c, 1.2), [x0, y0, w, h] = bounds(p); g.save(); g.shadowColor = "#2a1a0e55"; g.shadowBlur = 3; g.shadowOffsetY = 2; trace(g, p); g.fillStyle = mix(C, "#2a1a10", .22); g.fill(); g.restore(); g.save(); trace(g, p); g.clip(); stitches(g, x0, y0, w, h, C, h > w ? .35 : -.9, 1.25, 7); g.restore(); g.setLineDash([3.2, .7]); g.lineWidth = 1.5; g.strokeStyle = mix(C, "#2a1a10", .12); trace(g, p); g.stroke(); g.setLineDash([]); },
    line(g, p, w, c) { trace(g, p, false); g.setLineDash([3, 1]); g.strokeStyle = c; g.lineWidth = Math.max(1.1, w); g.stroke(); g.setLineDash([]); }, dot(g, x, y, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r * 1.05, 0, 7); g.fill(); g.strokeStyle = mix(c, "#ffffff", .35); g.lineWidth = r * .25; g.beginPath(); g.arc(x, y, r * .55, 0, 4.5); g.stroke(); } },
  crayon: { passes: ["all"], fill(g, p, c, way) { const C = vivid(c, 1.45), [x0, y0, w, h] = bounds(p), a = rand(-.9, -.6); g.save(); trace(g, rough(p, .05, 1)); g.clip(); g.fillStyle = mix(C, way.paper, .45); g.fillRect(x0, y0, w, h); stitches(g, x0, y0, w, h, C, a, 2.1, 60, .75); g.globalAlpha = .5; g.fillStyle = way.paper; for (let i = 0; i < w * h / 26; i++) g.fillRect(x0 + R() * w, y0 + R() * h, rand(.4, 1.1), rand(.4, 1.1)); g.restore(); const e = way.dark ? mix(C, "#ffffff", .45) : mix(C, "#2b1a14", .5); for (let k = 0; k < 2; k++) { g.globalAlpha = .6; g.strokeStyle = e; g.lineWidth = rand(1.1, 1.8); trace(g, p.map(q => [q[0] + gauss() * .55, q[1] + gauss() * .55])); g.stroke(); } g.globalAlpha = 1; },
    line(g, p, w, c, way) { g.strokeStyle = way.dark ? mix(c, "#ffffff", .5) : c; g.globalAlpha = .85; g.lineCap = "round"; g.lineWidth = w * 1.4; trace(g, p.map(q => [q[0] + gauss() * .4, q[1] + gauss() * .4]), false); g.stroke(); g.globalAlpha = 1; }, dot(g, x, y, r, c) { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, r * 1.2, r * 1.05, .4, 0, 7); g.fill(); } },
  glass: { passes: ["lead", "colour"], fill(g, p, c, way, pass) { g.lineJoin = "round"; trace(g, p); if (pass === "lead") { g.strokeStyle = LEAD; g.lineWidth = 3.4; g.stroke(); return; } const C = vivid(c, 2), [x0, y0, w, h] = bounds(p), G = g.createLinearGradient(x0, y0, x0 + w, y0 + h); G.addColorStop(0, mix(C, "#ffffff", .42)); G.addColorStop(.5, C); G.addColorStop(1, mix(C, "#1a0f2a", .22)); g.fillStyle = G; g.fill(); g.save(); g.clip(); g.globalAlpha = .28; g.fillStyle = "#fff"; for (let i = 0; i < 3; i++) { const x = x0 + R() * w; g.beginPath(); g.ellipse(x, y0 + R() * h, w * .07, h * .5, .5, 0, 7); g.fill(); } g.restore(); trace(g, p); g.strokeStyle = LEAD; g.lineWidth = Math.min(w, h) < 9 ? .8 : 1.7; g.stroke(); g.strokeStyle = "#ffffff38"; g.lineWidth = .5; g.stroke(); },
    line(g, p, w, c, way, pass) { if (pass !== "colour") return; trace(g, p, false); g.strokeStyle = LEAD; g.lineCap = "round"; g.lineWidth = w * 1.2; g.stroke(); }, dot(g, x, y, r, c, way, pass) { if (pass === "colour") { g.fillStyle = lum(c) > .6 ? c : LEAD; g.beginPath(); g.arc(x, y, r * 1.1, 0, 7); g.fill(); } } },
  /* an engraver has one ink, so darkness is made with closer lines */
  engrave: { passes: ["all"], fill(g, p, c, way) { const L = lum(c), [x0, y0, w, h] = bounds(p); trace(g, p); g.fillStyle = mix(way.paper, vivid(c, 1.3), .5); g.fill(); g.save(); g.clip(); g.strokeStyle = way.ink; const hatch = (a, gap, lw) => { g.save(); g.translate(x0 + w / 2, y0 + h / 2); g.rotate(a); const S = Math.hypot(w, h) / 2; g.lineWidth = lw; g.beginPath(); for (let y = -S; y < S; y += gap) { g.moveTo(-S, y); g.quadraticCurveTo(0, y + 2.4, S, y); } g.stroke(); g.restore(); }; if (L < .9) hatch(-.5, 2 + L * 3, .55); if (L < .5) hatch(.75, 2.6, .5); if (L < .3) hatch(0, 1.8, .7); g.restore(); trace(g, p); g.strokeStyle = way.ink; g.lineWidth = 1.25; g.lineJoin = "round"; g.stroke(); },
    line(g, p, w, c, way) { trace(g, p, false); g.strokeStyle = way.ink; g.lineCap = "round"; g.lineWidth = w; g.stroke(); }, dot(g, x, y, r, c, way) { g.fillStyle = lum(c) > .6 ? way.paper : way.ink; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } },
  gloss: { passes: ["all"], fill(g, p, c) { const C = vivid(mix(c, "#ffffff", .12), 1.9), [x0, y0, w, h] = bounds(p), G = g.createLinearGradient(x0, y0, x0, y0 + h); G.addColorStop(0, mix(C, "#ffffff", .5)); G.addColorStop(.55, C); G.addColorStop(1, mix(C, "#5a1f9a", .22)); trace(g, p); g.fillStyle = G; g.fill(); g.save(); g.clip(); trace(g, p); g.strokeStyle = mix(C, "#4a1a8a", .32); g.lineWidth = 2; g.stroke(); if (w > 9 && h > 9) { const H = g.createLinearGradient(0, y0, 0, y0 + h * .5); H.addColorStop(0, "#ffffffe0"); H.addColorStop(1, "#ffffff10"); g.fillStyle = H; g.beginPath(); g.ellipse(x0 + w * .45, y0 + h * .22, w * .33, h * .13, -.12, 0, 7); g.fill(); g.strokeStyle = "#ffffff70"; g.lineWidth = 1.2; g.beginPath(); g.ellipse(x0 + w / 2, y0 + h / 2, w * .42, h * .42, 0, .5, 1.5); g.stroke(); } g.restore(); },
    line(g, p, w, c) { trace(g, p, false); g.strokeStyle = vivid(c, 1.3); g.globalAlpha = .7; g.lineCap = "round"; g.lineWidth = w * 1.1; g.stroke(); g.globalAlpha = 1; }, dot(g, x, y, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r * 1.25, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x - r * .35, y - r * .4, r * .42, 0, 7); g.fill(); } }
};

/* Paint once into a sprite. res = pixels per drawing unit. */
export function sprite(w, h, ox, oy, res, pen, way, art) {
  const P = pens[pen], k = P.low || res, c = document.createElement("canvas"); c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); const g = c.getContext("2d"); g.scale(k, k); g.translate(ox, oy); g.lineJoin = "round";
  P.passes.forEach(pass => art({ g, fill: (d, col, n) => P.fill(g, points(d, n || 48), col, way, pass), line: (d, lw = 1, col = "#2d2422", n = 16) => P.line(g, points(d, n, true), lw, col, way, pass), dot: (x, y, r, col = "#241d1b") => P.dot(g, x, y, r, col, way, pass), at: (x, y, rot, sx, sy, fn) => { g.save(); g.translate(x, y); g.rotate(rot); g.scale(sx, sy); fn(); g.restore(); } }));
  if (P.low) crisp(c, way.ink); return { c, w, h, ox, oy, pixel: !!P.low };
}
/* hard edges and a one pixel outline */
function crisp(c, ink) { const g = c.getContext("2d"), W = c.width, H = c.height, im = g.getImageData(0, 0, W, H), d = im.data, on = new Uint8Array(W * H), [r, gr, b] = hex(ink); for (let i = 0; i < W * H; i++) { on[i] = d[i * 4 + 3] > 110 ? 1 : 0; if (on[i]) { d[i * 4 + 3] = 255; for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.round(d[i * 4 + k] / 24) * 24; } else d[i * 4 + 3] = 0; } for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (on[i]) continue; if ((x && on[i - 1]) || (x < W - 1 && on[i + 1]) || (y && on[i - W]) || (y < H - 1 && on[i + W])) { d[i * 4] = r; d[i * 4 + 1] = gr; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; } } g.putImageData(im, 0, 0); }
export const put = (g, s, k = 1) => { g.imageSmoothingEnabled = !s.pixel; g.drawImage(s.c, -s.ox * k, -s.oy * k, s.w * k, s.h * k); };

/* ---------- animals: facing right, feet on y = 0 ---------- */
export const animals = {
  cat: { label: "Cat", coats: { Ginger: ["#d98f4e", "#f6e6cf", "#a85f2c"], Black: ["#3d3a40", "#6b6670", "#1f1d22"], Grey: ["#9aa0a6", "#ebecec", "#6c7278"], White: ["#f4efe6", "#fffaf2", "#cfc4b4"], Calico: ["#f1e7d8", "#fffaf2", "#c27a3f"] } },
  dog: { label: "Dog", coats: { Golden: ["#dcb069", "#f7e8c8", "#b07f3c"], Brown: ["#8f6142", "#d9b996", "#5f3d28"], Black: ["#3b3838", "#a58a6c", "#201e1f"], White: ["#f3eee6", "#fffaf2", "#c9bba8"], Husky: ["#8d96a1", "#f5f5f3", "#565e69"] } },
  bunny: { label: "Bunny", coats: { White: ["#f4efe8", "#f0c4c0", "#cdbfb2"], Brown: ["#ab8768", "#e9c4b4", "#7c5d44"], Grey: ["#a5a5aa", "#eac3c1", "#75757b"] } },
  duck: { label: "Duck", coats: { Mallard: ["#c9c0b1", "#4a705b", "#8d8173"], Brown: ["#b99a75", "#a07f5b", "#6f553f"], White: ["#f6f1e7", "#f6f1e7", "#d6cbbb"], Yellow: ["#efcf6b", "#efcf6b", "#cfa540"] } },
  penguin: { label: "Penguin", coats: { Classic: ["#363a48", "#fbf7ef", "#e2a03f"], Blue: ["#5b7da3", "#fbf7ef", "#e2a03f"] } },
  capybara: { label: "Capybara", coats: { Brown: ["#a87c53", "#8a6240", "#5f432c"], Sand: ["#c9a477", "#a88358", "#785a3a"] } },
  turtle: { label: "Turtle", coats: { Green: ["#7f9a5e", "#a9b97f", "#4f6a42"], Blue: ["#5f8f92", "#a7bf9f", "#3f6468"] } },
  frog: { label: "Frog", coats: { Green: ["#8fa65a", "#ece2c0", "#5d7138"], Pink: ["#d99a98", "#f7e6da", "#a5635f"] } }
};
const leg = (x, y, len, a, w = 6) => tube(`M${x} ${y}L${x + Math.sin(a) * len} ${y + Math.cos(a) * len}`, w, w * .9, 5);
const EYE = "#241d1b";
const draw = {
  cat(p, [m, l, d], a, coat) {
    p.fill(tube(`M-24-32C-40-34-46-${50 + Math.sin(a) * 4}-38-${66 + Math.sin(a) * 3}`, 6.5, 4.5), m);
    [[-15, 1], [12, 0]].forEach(([x, q]) => p.fill(leg(x + 5, -22, 21, Math.sin(a + (q ? 0 : 3.1)) * .4), d));
    p.fill("M-27-32C-27-46-12-48 4-46C20-46 25-38 24-30C24-20 14-17-2-17C-19-17-27-22-27-32Z", m); p.fill("M-14-19C-6-24 8-24 16-20C10-15-6-15-14-19Z", l, 24);
    if (coat === "Calico") { p.fill("M-22-40C-14-48-4-46-4-38C-6-30-20-30-22-40Z", "#4a4244", 24); p.fill("M4-45C14-47 20-42 18-36C12-32 4-36 4-45Z", d, 24); } else if (coat !== "White") for (const x of [-14, -5, 4]) p.line(`M${x}-46Q${x + 2}-39 ${x - 1}-33`, 2, d);
    [[-15, 0], [12, 1]].forEach(([x, q]) => p.fill(leg(x - 3, -22, 21, Math.sin(a + (q ? 0 : 3.1)) * .4), m));
    p.fill("M18-48C15-58 16-68 18-72C23-70 27-66 29-63C33-64 38-64 42-63C44-66 48-70 53-72C55-66 55-57 52-48C50-39 44-35 35-35C26-35 20-39 18-48Z", m, 60); p.fill("M27-42C29-46 34-46 35-45C36-46 41-46 43-42C42-37 38-36 35-36C32-36 28-37 27-42Z", l, 24);
    p.fill("M20-61L20-68L26-63Z", l, 9); p.fill("M51-61L51-68L45-63Z", l, 9); p.dot(28, -51, 2); p.dot(42, -51, 2); p.line("M33-46L37-46", 2, "#b8655c", 3); p.line("M35-45Q34-41 31-42M35-45", 1); p.line("M35-45Q36-41 39-42", 1); p.line("M46-44L56-46", .6); p.line("M46-42L56-41", .6); p.line("M24-44L14-46", .6); p.line("M24-42L14-41", .6);
  },
  dog(p, [m, l, d], a) {
    p.fill(tube(`M-26-36C-36-40-40-50-${36 + Math.sin(a * 2) * 5}-60`, 7, 4), m);
    [[-15, 1], [13, 0]].forEach(([x, q]) => p.fill(leg(x + 5, -24, 23, Math.sin(a + (q ? 0 : 3.1)) * .42, 7), d));
    p.fill("M-29-34C-29-47-14-50 4-49C20-49 26-42 25-32C24-21 14-18-3-18C-20-18-29-22-29-34Z", m); p.fill("M10-30C16-38 26-40 26-31C24-22 16-18 8-19Z", l, 24);
    [[-15, 0], [13, 1]].forEach(([x, q]) => p.fill(leg(x - 3, -24, 23, Math.sin(a + (q ? 0 : 3.1)) * .42, 7), m));
    p.fill("M18-56C18-68 26-74 36-73C46-72 51-66 51-59C58-58 62-54 60-50C58-45 50-43 43-43C36-39 26-40 21-45C18-49 18-52 18-56Z", m, 60); p.fill("M42-57C50-60 61-56 60-50C58-45 48-43 42-45C38-49 38-54 42-57Z", l, 30);
    p.fill("M20-68C12-68 8-58 10-46C13-40 20-42 22-50C24-58 25-66 20-68Z", d, 30); p.fill(tube("M19-44Q28-37 38-41", 3.6), "#b5473f"); p.dot(40, -61, 2.1); p.fill(oval(58, -55, 3.2, 2.5), EYE, 14); p.line("M56-49Q51-46 46-49", 1); p.fill("M50-47C54-47 55-41 52-39C49-39 48-44 50-47Z", "#d98a86", 14);
  },
  bunny(p, [m, l, d], a) {
    p.fill(oval(-25, -20, 7), "#fffaf2", 18); p.fill("M-26-20C-26-40-8-46 8-40C22-34 24-20 18-10C10-2-14-2-22-8C-25-12-26-16-26-20Z", m); p.fill(tube(`M-10-8C-4-3 4-3 10-${3 + Math.max(0, Math.sin(a)) * 3}`, 9, 7), m); p.fill(tube(`M16-20L${20 + Math.sin(a) * 4}-3`, 6, 5), m); p.line("M-18-22C-14-32 0-32 4-20", 1.1, d);
    p.at(16, -54, -.35 + Math.sin(a) * .08, 1, 1, () => { p.fill("M-5 0C-9-14-8-30-2-34C4-30 5-14 3 0Z", m, 30); p.fill("M-3-4C-6-14-5-24-2-28C1-24 2-14 1-4Z", l, 20); }); p.at(25, -56, .08 + Math.sin(a + .6) * .08, 1, 1, () => { p.fill("M-4 0C-7-14-6-30 0-34C6-30 6-14 4 0Z", m, 30); p.fill("M-2-4C-4-14-3-24 0-28C3-24 3-14 2-4Z", l, 20); });
    p.fill("M8-46C8-56 16-60 24-59C34-58 39-51 38-44C36-36 28-33 20-34C12-35 8-39 8-46Z", m); p.dot(28, -49, 2); p.fill(oval(22, -42, 3.6, 2.4), "#eab3ae", 14); p.fill(oval(37.5, -46, 1.9, 1.5), "#b8655c", 10); p.line("M37-44Q34-40 31-42", 1);
  },
  duck(p, [m, h, d], a, coat) {
    for (const [x, q] of [[-4, 0], [6, 3.1]]) { const s = Math.sin(a + q) * .4, X = x - Math.sin(s) * 14; p.fill(tube(`M${x}-18L${X}-3`, 2.6), "#c48549"); p.fill([[X - 2, -4], [X + 8, 0], [X - 3, 0]], "#c48549"); }
    p.at(-44, -84, 0, 1, 1, () => { p.fill("M4 43C14 40 22 33 34 30C50 25 70 27 80 35C90 43 89 57 77 66C63 75 38 74 25 63C17 57 11 49 4 43Z", m, 60); if (coat === "Mallard") p.fill("M66 40C76 38 87 44 84 56C78 63 68 60 66 40Z", "#8a5a42", 26); p.fill("M12 49C24 45 30 37 42 35C56 34 66 39 69 46C62 58 40 61 12 49Z", d, 40); if (coat === "Mallard" || coat === "Brown") p.fill("M34 53C40 51 46 51 50 52L44 57C40 57 36 56 34 53Z", "#58719a", 14);
      p.fill("M64 42C69 32 70 24 70 17C70 6 78 0 86 1C94 2 98 8 97 14C96 20 90 23 88 29C86 36 90 44 86 52C78 56 68 52 64 42Z", h, 50); if (coat === "Mallard") p.fill("M67 35C74 38 82 37 88 34L88 38C82 41 74 41 66 39Z", "#f7f2e8", 20); p.fill("M95 9C102 10 109 13 113 16C111 19 103 19 95 17Z", "#dba53c", 20); p.dot(88, 9, 2); p.line("M24 50Q42 48 60 42", .9, d); });
  },
  penguin(p, [m, l, d], a) {
    p.at(-7, -1, 0, 1, 1, () => p.fill(oval(Math.sin(a) * 2, -1.5, 7, 3), d, 18)); p.at(9, -1, 0, 1, 1, () => p.fill(oval(-Math.sin(a) * 2, -1.5, 7, 3), d, 18));
    p.at(0, 0, Math.sin(a) * .07, 1, 1, () => { p.fill(tube(`M-18-46Q-32-34-${29 - Math.sin(a) * 4}-20`, 9, 5), m); p.fill("M-20-26C-22-46-18-74 2-75C22-74 25-46 23-26C22-8 12-3 1-3C-10-3-19-8-20-26Z", m, 60); p.fill("M-11-24C-12-42-6-50 4-51C15-50 18-40 17-24C16-10 10-6 3-6C-5-6-10-10-11-24Z", l, 44); p.fill("M-8-60C-7-68 0-68 3-64C7-68 15-68 16-60C16-53 10-50 4-50C-2-50-8-53-8-60Z", l, 36); p.fill(tube(`M20-46Q34-36 ${31 + Math.sin(a) * 4}-22`, 9, 5), m); p.fill("M1-59L12-56L2-53Z", d, 12); p.dot(-1, -61, 2); p.dot(10, -61, 2); p.fill(oval(-4, -55, 2.6, 1.7), "#eab3ae", 10); p.fill(oval(14, -55, 2.6, 1.7), "#eab3ae", 10); });
  },
  capybara(p, [m, l, d], a) {
    [[-16, 1], [13, 0]].forEach(([x, q]) => p.fill(leg(x + 5, -17, 16, Math.sin(a + (q ? 0 : 3.1)) * .36, 8), l));
    p.fill("M-34-28C-36-46-18-54 4-52C22-52 30-44 28-30C28-16 16-12-4-12C-24-12-33-16-34-28Z", m, 60); [[-16, 0], [13, 1]].forEach(([x, q]) => p.fill(leg(x - 3, -17, 16, Math.sin(a + (q ? 0 : 3.1)) * .36, 8), m));
    p.fill("M16-50C16-62 24-68 34-67C44-67 58-62 60-52C62-42 56-36 46-36C34-34 18-36 16-50Z", m, 60); p.fill("M46-60C56-60 62-52 60-44C57-37 48-37 45-42C42-48 41-56 46-60Z", l, 30); p.fill(oval(21, -66, 4.6, 5), l, 18); p.line("M34-56Q38-54 42-56", 1.8, EYE); p.dot(57, -55, 1.6); p.line("M56-44Q50-41 46-44", 1);
    p.fill(oval(33, -73, 7, 6.4), "#e39a3b", 24); p.fill("M33-79C36-85 42-85 44-82C41-78 37-77 33-79Z", "#7d9a56", 14); for (const [x, y] of [[-20, -38], [-10, -42], [0, -38], [8, -30], [-14, -28]]) p.line(`M${x} ${y}q3 1 5 3`, .8, d, 3);
  },
  turtle(p, [m, l, d], a) {
    p.fill("M-34-10L-46-5L-33-4Z", l, 14); for (const [x, q] of [[-20, 0], [16, 3.1]]) p.fill(leg(x, -12, 12, Math.sin(a + q) * .5, 9), l); p.fill(tube(`M22-16C34-16 36-26 42-${28 + Math.sin(a) * 1.5}`, 11, 9), l); p.fill(oval(46, -31 - Math.sin(a) * 1.5, 11, 9, -.15), l); p.dot(50, -34 - Math.sin(a) * 1.5, 1.9); p.line("M56-28Q51-25 47-27", 1);
    p.fill("M-34-12C-34-36-18-50 0-50C18-50 32-34 30-12C16-7-20-7-34-12Z", m, 60); p.fill("M-8-44C-2-48 6-46 10-41L6-30L-8-30Z", d, 20); p.fill("M-26-30L-12-28L-11-15L-28-15Z", d, 20); p.fill("M10-28L23-29L26-16L9-15Z", d, 20); p.fill("M-7-26L5-26L5-15L-7-15Z", d, 20);
  },
  frog(p, [m, l, d], a, coat, pose) {
    if (pose === "leap") return p.at(-28, -50, 0, 1, 1, () => { p.fill("M0 46C8 38 13 33 19 28C26 16 40 8 52 8C54 5 58 6 59 9C63 11 64 14 62 16C58 21 50 23 46 27L57 35L55 37L43 31C36 35 29 34 23 34C17 39 9 43 2 49Z", m, 60); p.fill("M61 16C57 21 50 23 46 27C40 26 46 18 61 16Z", l, 16); p.dot(55.5, 10.5, 2); });
    p.at(-28, -40, 0, 1, 1, () => { p.fill("M4 36C2 26 10 16 22 10C30 5 38 2 44 5C47 2 52 3 53 7C58 9 60 13 57 16C52 20 47 23 46 28C46 33 48 36 52 40L42 40C39 35 36 33 32 35C30 40 24 40 14 40C8 40 5 39 4 36Z", m, 60); p.fill("M56 15C52 20 47 23 45 28C42 25 42 18 47 15Z", l, 18); p.line("M9 37C7 27 16 21 24 25C30 29 26 36 17 37L33 39", 1, d, 26); p.dot(49.4, 7.6, 2.1); p.line("M57 14Q50 16 45 14", .9, d); [[18, 18], [26, 14], [33, 12], [14, 24]].forEach(([x, y]) => p.dot(x, y, 1.1, d)); });
  }
};
const herd = new Map(), FRAMES = 8;
export function creature(kind, coat, pen, way, res = 2.4, pose = "") {
  const A = animals[kind] || animals.cat, name = A.coats[coat] ? coat : Object.keys(A.coats)[0], key = [kind, name, pen, way.name, way.paper, res, pose].join(); if (herd.has(key)) return herd.get(key);
  const n = pose || kind === "frog" ? 1 : FRAMES, f = Array.from({ length: n }, (_, i) => sprite(130, 106, 58, 96, res, pen, way, p => draw[kind](p, A.coats[name], i / n * 6.2832, name, pose))); herd.set(key, f); return f;
}
/* feet land on y; k = paper units per drawing unit */
export function walk(g, frames, kind, x, y, k, t, still = false) {
  const hop = kind === "frog" || kind === "bunny", a = still ? 0 : t * ({ turtle: 4, capybara: 5, penguin: 6.5 }[kind] || 7), i = still ? 0 : Math.floor(a / 6.2832 * frames.length) % frames.length;
  g.save(); g.translate(x, y - (still ? 0 : hop ? Math.max(0, Math.sin(a)) * 12 * k : Math.abs(Math.cos(a)) * 1.4 * k)); if (hop && !still) g.rotate(-Math.cos(a) * .1 * (Math.sin(a) > 0 ? 1 : 0)); put(g, frames[i], k); g.restore();
}

/* ---------- flowers: seen from the front, centre at 0,0, about 40 wide ---------- */
export const flowers = {
  cosmos: { label: "Cosmos", cols: ["#d58f97", "#efd9d0", "#c4707c"] }, rose: { label: "Rose", cols: ["#b8423f", "#e6a9a4", "#f3e3d3"] }, tulip: { label: "Tulip", cols: ["#d9706a", "#e8b04f", "#b58bbd"] },
  sunflower: { label: "Sunflower", cols: ["#e9b23e", "#f0c660", "#dc9a2c"] }, daisy: { label: "Daisy", cols: ["#fbf5ea", "#f7eadb", "#fbf5ea"] }, lavender: { label: "Lavender", cols: ["#8f86b8", "#a79cc9", "#7c74a5"] }, poppy: { label: "Poppy", cols: ["#d4513b", "#e2755a", "#c23f37"] }
};
const bloom = {
  ring(p, n, d, col, spin = 0) { for (let i = 0; i < n; i++) p.at(0, 0, spin + i * 6.2832 / n, 1, 1, () => p.fill(d, i % 2 ? col : mix(col, "#ffffff", .12), 22)); },
  cosmos(p, c) { bloom.ring(p, 8, "M0 0C-3-5-8-12-7-17C-5-20-3-18-2-20C0-21 1-19 3-20C5-19 7-19 7-16C8-11 3-5 0 0Z", c); p.fill(oval(0, 0, 4), "#cf9a3e", 18); },
  daisy(p, c) { bloom.ring(p, 12, "M0 0C-3-5-4-14-2-18C0-20 2-19 3-17C4-13 3-5 0 0Z", c); p.fill(oval(0, 0, 5), "#dba63c", 18); },
  sunflower(p, c) { bloom.ring(p, 14, "M0 0C-5-8-4-16 0-22C4-16 5-8 0 0Z", c); p.fill(oval(0, 0, 9), "#6b4a2e", 24); for (let i = 0; i < 9; i++) p.dot(Math.cos(i * 2.4) * Math.sqrt(i) * 2.3, Math.sin(i * 2.4) * Math.sqrt(i) * 2.3, .9, "#c18f45"); },
  poppy(p, c) { bloom.ring(p, 4, "M0 0C-12-4-16-14-10-20C-5-23 5-23 10-20C16-14 12-4 0 0Z", c); p.fill(oval(0, 0, 4.6), "#32282c", 18); },
  rose(p, c) { bloom.ring(p, 5, "M0 0C-12-3-15-12-9-18C-4-21 4-21 9-18C15-12 12-3 0 0Z", c); p.fill(oval(0, 0, 11), mix(c, "#3a1a1a", .12), 30); p.fill(oval(.8, -.6, 7), mix(c, "#ffffff", .14), 24); p.line("M-7 2C-6-8 6-8 6 0C6 6-3 6-3 1C-3-3 2-3 2 0", 1.2, mix(c, "#3a1a1a", .5), 26); },
  tulip(p, c) { p.fill("M-10 8C-15-4-12-16-9-19C-5-16-2-12 0-9C2-12 5-16 9-19C12-16 15-4 10 8C5 13-5 13-10 8Z", c, 40); p.fill("M0 11C-7 6-7-10 0-20C7-10 7 6 0 11Z", mix(c, "#ffffff", .18), 30); },
  lavender(p, c) { for (let i = 0; i < 9; i++) for (const s of [-1, 1, 0]) p.at(s * (4.4 - i * .3), 14 - i * 4.2, s * .7, 1, 1, () => p.fill("M0 1C-3-1-2.6-6 0-7.5C2.6-6 3-1 0 1Z", s ? c : mix(c, "#ffffff", .16), 12)); }
};
/* flowers and leaves take their color from the palette, so a page never has more colors than it was given */
const greensOf = way => ["#84956c", "#6f8a6c", "#98a06c"].map((c, i) => mix(c, mix(way.ground[i % 2], "#3c4a3a", .38), .55)), hueOf = { cosmos: "a", rose: "a", poppy: "a", tulip: "b", sunflower: "b", lavender: "c" };
const petals = (k, way) => { const c = (way.petals || way)[hueOf[k]]; return !c ? ["#fbf5ea", "#f5eadb", "#fbf5ea"] : [c, mix(c, "#fff6ea", .34), mix(c, k === "rose" || k === "poppy" ? "#5a2024" : "#fff6ea", .17)]; }, gardens = new Map();
function kit(pen, way, kinds, res) {
  const key = [pen, way.name, way.paper, kinds, res].join(); if (gardens.has(key)) return gardens.get(key);
  const greens = greensOf(way), K = { bloom: {}, leaf: greens.map(c => sprite(24, 44, 9, 40, res, pen, way, p => { p.fill("M0 0C-5-8-4-22 5-33C10-22 9-8 0 0Z", c, 30); p.line("M0-1Q1-16 5-30", .8, mix(c, "#22301f", .4)); })), sprig: greens.map(c => sprite(52, 92, 26, 86, res, pen, way, p => { p.line("M0 0Q4-40-1-76", 1.3, mix(c, "#22301f", .3)); for (let i = 1; i < 10; i++) { const s = i % 2 ? 1 : -1; p.at(2 - i * .3, -i * 7.4, s * .95, 1, 1, () => p.fill(`M0 0C-3.4-3-3-11 0-${15 - i * .8}C3-11 3.4-3 0 0Z`, c, 18)); } })) };
  kinds.forEach(k => K.bloom[k] = petals(k, way).map(c => sprite(52, 60, 26, 32, res, pen, way, p => bloom[k](p, c)))); gardens.set(key, K); return K;
}
/* a flower bed that sprouts, grows and sways. base = ground line */
export function bed({ n = 20, lo = 24, hi = 90, base, kinds, pen, way, res = 2 }) {
  const greens = greensOf(way);
  const K = kit(pen, way, kinds, res), F = Array.from({ length: n }, (_, i) => { const x = 3 + (i + .5) / n * 94 + rand(-2, 2), e = Math.abs(x - 50) / 50, sprig = i % 5 === 3; return { x, h: (lo + (hi - lo) * e ** 1.7) * rand(.72, 1.12), y: base + rand(-1.5, 1.5), bend: rand(-7, 7), size: rand(.8, 1.15), at: rand(0, 1.5), dur: rand(2.4, 3.6), ph: rand(0, 6), s: sprig ? K.sprig[i % 3] : null, b: K.bloom[kinds[i % kinds.length]][i % 3], lav: kinds[i % kinds.length] === "lavender", l: [pick(K.leaf), pick(K.leaf)], col: pick(greens) }; }).sort((a, b) => b.h - a.h);
  const stem = pen === "glow" ? way.line : pen === "chalk" ? "#8d8a85" : pen === "print" ? way.a : pen === "glass" ? LEAD : pen === "engrave" ? way.ink : null;
  return (g, t) => F.forEach(f => {
    const k = clamp((t - f.at) / f.dur), gr = ease(k); if (!gr) return; const sway = Math.sin(t * .7 + f.ph) * f.h * .012;
    if (f.s) { g.save(); g.translate(f.x, f.y); g.rotate((f.bend + sway) * .025); g.globalAlpha = clamp(k * 3); g.scale(.6 + .4 * gr, gr); put(g, f.s, f.h / 86); g.restore(); return; }
    const tx = f.x + f.bend + sway, ty = f.y - f.h, mx = f.x + f.bend * .1, my = f.y - f.h * .6, P = s => [(1 - s) ** 2 * f.x + 2 * (1 - s) * s * mx + s * s * tx, (1 - s) ** 2 * f.y + 2 * (1 - s) * s * my + s * s * ty];
    if (pen === "pixel") { g.fillStyle = f.col; for (let i = 0; i <= f.h * gr / 1.1; i++) { const q = P(i * 1.1 / f.h); g.fillRect(Math.round(q[0] / 1.1) * 1.1, Math.round(q[1] / 1.1) * 1.1, 1.15, 1.15); } }
    else { g.strokeStyle = stem || mix(f.col, "#22301f", .2); g.globalAlpha = pen === "glow" ? .55 : 1; g.lineCap = "round"; g.lineWidth = ["print", "sticker", "glass", "gloss", "crayon", "thread"].includes(pen) ? .8 : .55; g.beginPath(); for (let i = 0; i <= 14; i++) g[i ? "lineTo" : "moveTo"](...P(gr * i / 14)); g.stroke(); g.globalAlpha = 1; }
    f.l.forEach((l, i) => { const s = .2 + i * .22, z = ease(clamp((gr - s) * 2.4)); if (!z) return; g.save(); g.translate(...P(s)); g.scale(i ? -1 : 1, 1); g.rotate(.8); put(g, l, .36 * f.size * z); g.restore(); });
    const open = ease(clamp((t - f.at - f.dur * .6) / 2.2)); g.save(); g.translate(...P(gr)); g.rotate(f.bend * .03 + sway * .02); const S = .36 * f.size * (.25 + .75 * open); if (!f.lav) g.scale(1, .82 + .18 * Math.cos(f.ph)); put(g, f.b, S); g.restore();
  });
}
export const flowerSprite = (k, pen, way, res = 2.4, i = 0) => kit(pen, way, [k], res).bloom[k][i];
export const lily = (pen, way, res) => { const a = rand(-.9, .4), q = Array.from({ length: 40 }, (_, i) => { const t = a + .2 + i / 39 * 5.88; return [Math.cos(t) * 26, Math.sin(t) * 12.5]; }); q.push([0, 0]); const c = pick(greensOf(way)); return sprite(64, 38, 32, 19, res, pen, way, p => { p.fill(q, c); for (let i = 0; i < 6; i++) { const t = a + .5 + i * .95; p.line([[0, 0], [Math.cos(t) * 20, Math.sin(t) * 9.6]], .7, mix(c, "#22301f", .5), 1); } }); };

/* the patch of ground, water or light behind a scene */
export function patch(w, h, cols, pen, way) {
  const blob = Array.from({ length: 64 }, (_, i) => { const a = i / 64 * 6.2832, r = .88 + .06 * Math.sin(a * 3) + .04 * Math.sin(a * 5 + 1); return [Math.cos(a) * w / 2 * r, Math.sin(a) * h / 2 * r]; }), res = pen === "pixel" ? .8 : 3, c = document.createElement("canvas"), W = w * 1.2, H = h * 1.25; c.width = W * res; c.height = H * res; const g = c.getContext("2d"); g.scale(res, res); g.translate(W / 2, H / 2); const [a, b] = cols;
  if (pen === "paint") for (let k = 0; k < 3; k++) wash(g, blob, cols, { layers: 10, alpha: .035, amt: .34, edge: .08, bleed: 3 });
  else if (pen === "sticker") { const torn = rough(blob, .16, 2); g.shadowColor = "#0003"; g.shadowBlur = 5; g.shadowOffsetY = 3; trace(g, torn.map(q => [q[0] * 1.03, q[1] * 1.04])); g.fillStyle = "#fffdf8"; g.fill(); g.shadowColor = "#0000"; trace(g, torn); g.fillStyle = mix(a, "#ffffff", .15); g.fill(); g.save(); g.clip(); g.fillStyle = "#ffffff30"; for (let x = -W; x < W; x += 6) g.fillRect(x, -H, 3, H * 2); g.restore(); }
  else if (pen === "glow") { const G = g.createRadialGradient(0, 0, 0, 0, 0, w / 2); G.addColorStop(0, a + "55"); G.addColorStop(.6, b + "22"); G.addColorStop(1, b + "00"); g.scale(1, h / w); g.fillStyle = G; g.fillRect(-w, -w, w * 2, w * 2); }
  else if (pen === "chalk") { g.fillStyle = "#232120"; g.beginPath(); g.roundRect(-w / 2, -h * .42, w, h * .84, 2); g.fill(); g.strokeStyle = "#4a4643"; g.lineWidth = .4; g.stroke(); }
  else if (pen === "print") { trace(g, oval(0, 0, w * .46, h * .46)); const s = g.createPattern(screen(way.b, .42), "repeat"); s.setTransform(new DOMMatrix().rotate(35).scale(.26)); g.fillStyle = s; g.fill(); }
  else if (pen === "cut") cols.concat(cols[1]).slice(0, 3).forEach((c, k) => { g.save(); g.shadowColor = "#2a160e55"; g.shadowBlur = 9; g.shadowOffsetY = 4; trace(g, blob.map(([x, y], i) => { const s = 1 - k * .2, z = 1 + Math.sin(i * .6 + k * 2) * .03; return [x * s * z, y * s * z + k * h * .05]; })); g.fillStyle = c; g.fill(); g.restore(); });
  else if (pen === "thread") { g.save(); trace(g, blob); g.clip(); g.globalAlpha = .9; stitches(g, -w / 2, -h / 2, w, h, a, .12, .95, 5, .8); g.restore(); g.setLineDash([1.8, .9]); g.strokeStyle = mix(b, "#2a1a10", .2); g.lineWidth = .7; trace(g, blob); g.stroke(); }
  else if (pen === "crayon") { g.save(); trace(g, rough(blob, .1, 1)); g.clip(); stitches(g, -w / 2, -h / 2, w, h, a, -.5, 2.3, 90, .55); stitches(g, -w / 2, -h / 2, w, h, b, -.7, 4.4, 90, .4); g.restore(); }
  else if (pen === "glass") { g.save(); trace(g, blob); g.clip(); for (let i = 0; i < 9; i++) { const t = i / 9 * 6.2832 + .3, u = t + .6981, S = w; const G = g.createRadialGradient(0, 0, 0, 0, 0, w / 2); G.addColorStop(0, mix(cols[i % 3], "#ffffff", .6)); G.addColorStop(1, cols[i % 3]); g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(t) * S, Math.sin(t) * S); g.lineTo(Math.cos(u) * S, Math.sin(u) * S); g.closePath(); g.fillStyle = G; g.globalAlpha = .88; g.fill(); g.globalAlpha = 1; g.strokeStyle = LEAD; g.lineWidth = .8; g.stroke(); } g.beginPath(); g.ellipse(0, 0, w * .24, h * .24, 0, 0, 7); g.stroke(); g.restore(); trace(g, blob); g.strokeStyle = LEAD; g.lineWidth = 1.2; g.stroke(); }
  else if (pen === "engrave") { g.save(); trace(g, blob); g.fillStyle = mix(way.paper, a, .7); g.fill(); g.clip(); g.strokeStyle = way.ink; g.globalAlpha = .4; g.lineWidth = .22; for (let y = -h / 2; y < h / 2; y += 1.7) { g.beginPath(); for (let x = -w / 2; x <= w / 2; x += 3) g.lineTo(x, y + Math.sin(x * .16 + y) * .5); g.stroke(); } g.restore(); }
  else if (pen === "gloss") { const G = g.createLinearGradient(0, -h / 2, 0, h / 2); G.addColorStop(0, mix(a, "#ffffff", .6)); G.addColorStop(1, b); trace(g, blob); g.fillStyle = G; g.fill(); g.save(); g.clip(); g.fillStyle = "#ffffff66"; g.beginPath(); g.ellipse(-w * .05, -h * .33, w * .32, h * .07, -.03, 0, 7); g.fill(); g.restore(); }
  else { trace(g, blob); g.fillStyle = a; g.fill(); g.save(); g.clip(); g.fillStyle = mix(a, "#ffffff", .3); for (let y = -H; y < H; y += 5) for (let x = -W; x < W; x += 10) g.fillRect(x + (y / 5 % 2 ? 5 : 0), y, 2.6, 1.3); g.restore(); }
  return { c, w: W, h: H, ox: W / 2, oy: H / 2, pixel: pen === "pixel" };
}
