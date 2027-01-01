import { rand, pick, clamp, mix } from "./draw.js";
/* One mark, drawn the way the style would draw it. */
function mark(g, pen, shape, x, y, r, col, rot = 0, a = 1) {
  g.globalAlpha = a; g.fillStyle = g.strokeStyle = col;
  if (pen === "pixel") { const s = 1.1, q = v => Math.round(v / s) * s; if (shape === "heart") for (const [i, j] of [[-1, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [0, 1]]) g.fillRect(q(x) + i * s, q(y) + j * s, s, s); else { const n = Math.max(s, q(r * 1.4)); g.fillRect(q(x), q(y), n, n); } g.globalAlpha = 1; return; }
  g.save(); g.translate(x, y); g.rotate(rot); if (pen === "glow") { g.shadowColor = col; g.shadowBlur = 8; } g.beginPath();
  if (shape === "petal") { g.moveTo(0, -r); g.bezierCurveTo(r, -r * .6, r * .8, r * .7, 0, r); g.bezierCurveTo(-r * .8, r * .7, -r, -r * .6, 0, -r); }
  else if (shape === "heart") { g.moveTo(0, r); g.bezierCurveTo(-r * 1.7, -r * .2, -r * .7, -r * 1.3, 0, -r * .4); g.bezierCurveTo(r * .7, -r * 1.3, r * 1.7, -r * .2, 0, r); }
  else if (shape === "bit") g.rect(-r, -r * .45, r * 2, r * .9); else if (shape === "spark") { for (let i = 0; i < 8; i++) { const q = i % 2 ? r * .22 : r, t = i / 8 * 6.2832; g[i ? "lineTo" : "moveTo"](Math.cos(t) * q, Math.sin(t) * q); } } else g.arc(0, 0, r, 0, 7);
  if (pen === "sticker") { g.lineWidth = r * .9; g.lineJoin = "round"; g.strokeStyle = "#fff"; g.stroke(); } if (pen === "chalk" && shape !== "dot") { g.lineWidth = .35; g.stroke(); g.globalAlpha = a * .35; } g.fill();
  g.restore(); g.globalAlpha = 1;
}
/* Fireworks: a rising spark, then two rings that open, hang and fall. */
function fireworks(way, pen, W, H, busy = 1) {
  const cols = [way.a, way.b, way.c, way.line], list = []; let next = .2;
  return (g, t) => {
    if (t > next) { const n = rand(0, 1) < .3 ? 2 : 1; for (let i = 0; i < n; i++) list.push({ t: next + i * .2, x: rand(W * .14, W * .86), y: rand(H * .2, H * .55), r: rand(W * .13, W * .25), c: pick(cols), d: pick(cols), n: pick([14, 18, 22]), s: rand(0, 6), k: pick(["dot", "dot", "spark", "heart"]) }); next += rand(.55, 1.15) / busy; if (t - next > 3) next = t; }
    for (let i = list.length - 1; i >= 0; i--) { const f = list[i], a = t - f.t; if (a < 0) continue; if (a > 3.6) { list.splice(i, 1); continue; }
      if (a < .8) { const k = 1 - (1 - a / .8) ** 2; for (let j = 0; j < 5; j++) mark(g, pen, "dot", f.x + Math.sin(k * 5 + f.s) * .8, H * .95 + (f.y - H * .95) * k + j * 1.9, .55 - j * .08, f.c, 0, .9 - j * .17); continue; }
      const b = (a - .8) / 2.8, e = 1 - (1 - b) ** 4, fade = clamp((1 - b) * 1.7), fall = b * b * f.r * .55;
      for (let q = 0; q < f.n; q++) { const w = f.s + q / f.n * 6.2832, c = Math.cos(w), s = Math.sin(w); for (let j = 0; j < 4; j++) { const R = f.r * Math.max(0, e - j * .075 * (1 - b)); mark(g, pen, "dot", f.x + c * R, f.y + s * R + fall, (.85 - j * .14) * W / 100, f.c, 0, fade * (1 - j * .22)); } if (q % 2) mark(g, pen, f.k, f.x + c * f.r * e * .55, f.y + s * f.r * e * .55 + fall, 1.3 * W / 100, f.d, w, fade); } }
  };
}
/* W and H are in paper units */
export function effect(kind, way, pen, W, H, amount = 1) {
  if (kind === "fireworks") return fireworks(way, pen, W, H, amount); const cols = [way.a, way.b, way.c, mix(way.a, way.paper, .35)], light = way.dark || ["glow", "chalk"].includes(pen), n = Math.round(({ petals: 26, snow: 46, stars: 60, fireflies: 24, bubbles: 20, hearts: 22, rain: 60, confetti: 60 }[kind] || 0) * H / 200 * W / 100 * amount);
  const P = Array.from({ length: n }, () => ({ x: rand(0, W), y: rand(0, H), v: rand(.7, 1.3), r: rand(.6, 1.4), p: rand(0, 6.28), c: pick(cols) })), wrap = (v, m) => ((v % m) + m) % m;
  return (g, t) => { const on = clamp(t / 1.5); P.forEach((q, i) => {
    if (kind === "petals") mark(g, pen, "petal", q.x + Math.sin(t * .7 + q.p) * 5, wrap(q.y + t * 6 * q.v, H + 8) - 4, 1.1 + q.r * .5, q.c, q.p + t * .8 * q.v, on * .9);
    else if (kind === "confetti") mark(g, pen, "bit", q.x + Math.sin(t * 1.3 + q.p) * 4, wrap(q.y + t * 13 * q.v, H + 8) - 4, .9 + q.r * .5, q.c, q.p + t * 3 * q.v, on);
    else if (kind === "snow") mark(g, pen, "dot", q.x + Math.sin(t * .6 + q.p) * 3, wrap(q.y + t * 5 * q.v, H), q.r * .55, light ? "#ffffff" : mix(way.c, "#ffffff", .35), 0, on * .75);
    else if (kind === "stars") { const tw = .35 + .65 * Math.abs(Math.sin(t * .9 * q.v + q.p)); mark(g, pen, i % 6 ? "dot" : "spark", q.x, q.y, i % 6 ? q.r * .28 : q.r * 1.3, i % 3 ? way.line : way.b, 0, on * tw); }
    else if (kind === "fireflies") mark(g, pen, "dot", q.x + Math.sin(t * .5 * q.v + q.p) * 7, q.y + Math.cos(t * .4 * q.v + q.p) * 6, .7, way.b, 0, on * clamp(.15 + Math.sin(t * 1.4 * q.v + q.p)));
    else if (kind === "bubbles") { const x = q.x + Math.sin(t * .8 + q.p) * 3, y = wrap(q.y - t * 6 * q.v, H + 10) - 5, r = 1 + q.r * 1.9; if (pen === "pixel") return mark(g, pen, "dot", x, y, r * .7, q.c, 0, on * .8); g.globalAlpha = on * .7; g.strokeStyle = q.c; g.lineWidth = .35; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); g.beginPath(); g.arc(x, y, r * .65, 3.6, 4.6); g.stroke(); g.globalAlpha = 1; }
    else if (kind === "hearts") mark(g, pen, "heart", q.x + Math.sin(t * .9 + q.p) * 4, wrap(q.y - t * 7 * q.v, H + 10) - 5, 1.2 + q.r * .8, q.c, Math.sin(t + q.p) * .3, on * .9);
    else if (kind === "rain") { const y = wrap(q.y + t * 70 * q.v, H); g.globalAlpha = on * .45; g.strokeStyle = way.c; g.lineWidth = pen === "pixel" ? 1 : .3; g.beginPath(); g.moveTo(q.x, y); g.lineTo(q.x - .6, y + 4 + q.r); g.stroke(); g.globalAlpha = 1; }
  });
    if (kind === "stars") { const c = Math.floor(t / 3.2), k = (t % 3.2) / .9, s = Math.sin(c * 91.7) * .5 + .5; if (k < 1) { const x = W * (.1 + s * .5) + k * W * .4, y = H * (.05 + (s * 7 % 1) * .45) + k * W * .22; for (let j = 0; j < 14; j++) mark(g, pen, "dot", x - j * 1.7, y - j * .93, .6 - j * .04, way.line, 0, Math.sin(k * 3.14) * (1 - j / 14)); } }
  };
}
