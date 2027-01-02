/* Colors taken from someone's photos. Only the hues come from the pictures: how light, how soft and how readable a page is stays with the style,
   so any set of photos gives a balanced page. Works in OKLCH, where equal steps look equal. */
const rad = Math.PI / 180, lim = (v, a, b) => Math.max(a, Math.min(b, v)), lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export function lch([R, G, B]) { const r = lin(R), g = lin(G), b = lin(B), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b), x = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, y = .0259040371 * l + .7827717662 * m - .808675766 * s; return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(x, y), (Math.atan2(y, x) / rad + 360) % 360]; }
const raw = (L, C, H) => { const a = C * Math.cos(H * rad), b = C * Math.sin(H * rad), l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s]; };
/* softens a color until a screen can show it, rather than letting it shift */
export function hex(L, C, H) { let c = raw(L, C, H); while (C > .002 && c.some(v => v < -.001 || v > 1.001)) c = raw(L, C *= .94, H); return "#" + c.map(v => Math.round(gam(lim(v, 0, 1)) * 255).toString(16).padStart(2, "0")).join(""); }
const light = h => { const [r, g, b] = rgb(h).map(lin); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
export const apart = (a, b) => Math.abs((a - b + 540) % 360 - 180);
const toward = (a, b, k) => (a + ((b - a + 540) % 360 - 180) * k + 360) % 360;

/* pictures: a list of pixel arrays (RGBA). Returns up to three hues that stand out, strongest first, and how colorful the set is. */
export function readHues(pictures) {
  const N = 72, all = new Float64Array(N); let color = 0, seen = 0;
  for (const d of pictures) { const h = new Float64Array(N); let sum = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; const [L, C, H] = lch([d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]); seen++; color += C; if (L < .16 || L > .97 || C < .03) continue;
      /* skin and sky are in nearly every photo, so they only win when nothing else stands out */
      const skin = H > 30 && H < 78 && C < .13 && L > .35 && L < .9, sky = H > 215 && H < 275, w = Math.min(C, .2) * (skin ? .35 : sky ? .45 : 1) * (L < .3 ? .5 : 1); h[H / 360 * N | 0] += w; sum += w; }
    /* each photo counts about equally, and a nearly gray one counts for little */
    if (sum) { const k = Math.min(1, sum / (d.length / 4) / .012) / sum; h.forEach((v, i) => all[i] += v * k); } }
  const soft = all.map((_, i) => [-3, -2, -1, 0, 1, 2, 3].reduce((a, k) => a + all[(i + k + N) % N] * (4 - Math.abs(k)), 0)), top = Math.max(...soft), hues = [], mean = seen ? color / seen : 0;
  if (mean < .012 || !top) return { hues: [], color: mean };
  while (hues.length < 3) { let best = -1; soft.forEach((v, i) => { if (v > (best < 0 ? top * .05 : soft[best]) && hues.every(h => apart(h, (i + .5) * 5) >= 38)) best = i; }); if (best < 0) break; hues.push(Math.round((best + .5) * 5)); }
  return { hues, color: mean };
}

const keep = new Map();
/* base is one of the style's own color sets. tone = { hues, color, lead } */
export function photoWay(style, base, tone) {
  const key = [style, tone.hues, tone.lead, Math.round(tone.color * 200)].join(); if (keep.has(key)) return keep.get(key);
  const gray = !tone.hues.length, n = tone.hues.length, H = k => tone.hues[(k + (tone.lead || 0)) % n]; let h = gray ? [60, 60, 60] : n === 1 ? [H(0), H(0) + 32, H(0) - 32] : n === 2 ? [H(0), H(1), toward(H(0), H(1), .5)] : [H(0), H(1), H(2)]; h = h.map(v => (v + 360) % 360);
  const k = gray ? .22 : lim(tone.color / .07, .8, 1.15), of = c => lch(rgb(c)), dark = of(base.paper)[0] < .55, out = { ...base, name: `photos ${key}` };
  /* gray accents in a style (film's white pencil) stay gray. Yellows turn olive when dark, so they are lifted */
  const paint = (c, hue, min = .05) => { const [L, C] = of(c); return C < .03 ? c : hex(hue > 78 && hue < 118 && L < .72 ? L + .07 : L, Math.max(C, gray ? 0 : min) * k, hue); };
  const pair = (c, bg, want) => { let [L, C, hue] = of(c), v = c; const step = dark ? .012 : -.012; while (contrast(v, bg) < want && L > .05 && L < .98) v = hex(L += step, C, hue); return v; };
  if (base.line === base.b && base.b === base.ground[0]) { /* two inks: every color is one or the other */
    let second = h[1]; if (!gray && apart(h[0], second) < 50) second = (h[0] + 150) % 360; const ink = hex(of(base.ink)[0], Math.max(.1, of(base.ink)[1]) * k, h[0]), hot = paint(base.line, second); out.paper = hex(of(base.paper)[0], .012, second);
    const a = pair(ink, out.paper, 7); Object.assign(out, { ink: a, soft: a, a, line: hot, b: hot, c: hot, ground: [hot, hot], water: [hot, hot] }); keep.set(key, out); return out; }
  const [pL, pC] = of(base.paper); /* paper keeps its warmth. Cool paper looks tinted much sooner than warm paper does */
  const tint = dark ? h[0] : h.reduce((a, b) => apart(a, 65) <= apart(b, 65) ? a : b), cool = lim((apart(tint, 65) - 50) / 70, 0, 1); out.paper = hex(pL, gray ? .006 : dark ? lim(pC, .012, .05) : lim(pC, .01, .03) * (1 - .55 * cool), tint);
  out.ink = pair(hex(of(base.ink)[0], Math.min(of(base.ink)[1], gray ? .01 : .05), h[0]), out.paper, 8); out.soft = pair(hex(of(base.soft)[0], Math.min(of(base.soft)[1], gray ? .01 : .05), h[0]), out.paper, 4.6);
  out.line = pair(paint(base.line, h[0]), out.paper, 3.2); out.a = paint(base.a, h[0]); out.b = paint(base.b, h[1]); out.c = paint(base.c, h[2]);
  /* green petals read as leaves, so flowers use the other photo colors, or a warm rose when there are none */
  const green = v => v > 100 && v < 178, bright = h.filter(v => !green(v)), petal = (c, i) => paint(c, green(h[i]) ? bright.length ? bright[i % bright.length] : 20 : h[i]);
  out.petals = { a: petal(base.a, 0), b: petal(base.b, 1), c: petal(base.c, 2) };
  /* grass stays grassy and water stays watery, each leaning toward the photos */
  const lean = (c, hue, t) => { const [L, C, q] = of(c); return hex(L, C * (gray ? .3 : .9), toward(q, hue, t)); };
  out.ground = base.ground.map(c => lean(c, apart(h[2], 130) < apart(h[1], 130) ? h[2] : h[1], .3)); out.water = base.water.map(c => lean(c, h.reduce((a, b) => apart(a, 220) < apart(b, 220) ? a : b), .35)); if (base.grid) out.grid = lean(base.grid, h[0], .8);
  keep.set(key, out); return out;
}
