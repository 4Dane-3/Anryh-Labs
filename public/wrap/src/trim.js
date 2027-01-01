/* The song picker's waveform: slide the song under the window to choose the part that plays. */
const RATE = 20, heard = new Map();
export const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`, seconds = v => String(v || 0).split(":").reduce((a, n) => a * 60 + (+n || 0), 0);
const lengthOf = src => new Promise(ok => { const a = new Audio(); a.preload = "metadata"; a.onloadedmetadata = () => ok(isFinite(a.duration) ? a.duration : 0); a.onerror = () => ok(0); a.src = src; });
/* how loud the song is, twenty times a second. Read at a low quality so a long song doesn't fill a phone's memory */
async function read(src) {
  try {
    const data = await (await fetch(src)).arrayBuffer(); let c; try { c = new OfflineAudioContext(1, 1, 8000); } catch { c = new OfflineAudioContext(1, 1, 44100); }
    const b = await c.decodeAudioData(data), d = b.getChannelData(0), step = b.sampleRate / RATE, p = new Float32Array(Math.ceil(d.length / step)); let top = 0;
    for (let i = 0; i < p.length; i++) { let s = 0, n = 0; for (let k = Math.floor(i * step); k < Math.min(d.length, (i + 1) * step); k += 2) { s += d[k] * d[k]; n++; } p[i] = Math.sqrt(s / (n || 1)); top = Math.max(top, p[i]); }
    return { dur: b.duration, p: p.map(v => Math.pow(v / (top || 1), .8)) };
  } catch { const dur = await lengthOf(src); return { dur, p: null }; /* playable, but its shape can't be read */ }
}
export const listen = src => { if (!heard.has(src)) heard.set(src, read(src)); return heard.get(src); };

/* h is the builder's own element maker. onchange gets { start, len } in seconds. */
export function trimmer(h, { src, start = 0, len = 30, name = "", onchange }) {
  const audio = new Audio(), big = h("canvas"), small = h("canvas"), frame = h("i.win"), from = h("output"), play = h("button.play", { type: "button", "aria-label": "Play this part" }), lens = h("div.chips", { role: "group", "aria-label": "How long it plays" });
  const reel = h("div.reel", { tabIndex: 0, role: "slider", "aria-label": "Where the song starts" }, big, frame), map = h("div.map", { "aria-hidden": "true" }, small), el = h("div.trim", {}, h("p.hint", { role: "status" }, "Reading the song"), reel, map, h("div.trimrow", {}, play, from), lens);
  let dur = 0, p = null, s = start, L = len, raf = 0, gone = false, dragging = false; audio.src = src; audio.preload = "auto";
  const W = () => reel.clientWidth, win = () => Math.min(W() * .64, 280), spp = () => L / win(), most = () => Math.max(0, dur - L), at = (a, b) => { if (!p) return .45; let v = 0, n = 0; for (let i = Math.max(0, Math.floor(a * RATE)); i < Math.min(p.length, Math.max(a * RATE + 1, b * RATE)); i++) { v += p[i]; n++; } return n ? v / n : 0; };
  const fit = (c, hh) => { const r = Math.min(2, devicePixelRatio || 1), w = c.parentNode.clientWidth; if (c.width !== Math.round(w * r)) { c.width = Math.round(w * r); c.height = Math.round(hh * r); } const g = c.getContext("2d"); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, hh); return g; };
  function draw() {
    if (gone || !dur || !W()) return; const w = W(), x0 = (w - win()) / 2, k = spp(), each = 6 * k, H = 96, now = audio.paused && !dragging ? s : audio.currentTime, g = fit(big, H), hot = g.createLinearGradient(x0, 0, x0 + win(), 0); hot.addColorStop(0, "#c1214a"); hot.addColorStop(1, "#f2843f");
    for (let i = Math.max(0, Math.floor((s - x0 * k) / each)); ; i++) { const t = i * each, x = x0 + (t - s) / k; if (x > w || t >= dur) break; const hh = Math.max(5, at(t, t + each) * (H - 14)), inside = x >= x0 - 2 && x < x0 + win() - 1; g.fillStyle = inside ? hot : "#cdbfc5"; g.globalAlpha = inside && t > now ? .42 : 1; g.beginPath(); g.roundRect(x + 1, (H - hh) / 2, 3.5, hh, 2); g.fill(); } g.globalAlpha = 1;
    const m = fit(small, 28), mw = small.parentNode.clientWidth, n = Math.floor(mw / 4); for (let i = 0; i < n; i++) { const t = i / n * dur, hh = Math.max(2, at(t, t + dur / n) * 24); m.fillStyle = t >= s && t < s + L ? "#c1214a" : "#d9ced2"; m.fillRect(i * 4, 14 - hh / 2, 2.5, hh); }
    from.textContent = `${clock(s)} to ${clock(Math.min(dur, s + L))}`; reel.setAttribute("aria-valuemin", 0); reel.setAttribute("aria-valuemax", Math.floor(most())); reel.setAttribute("aria-valuenow", Math.round(s)); reel.setAttribute("aria-valuetext", `Starts at ${clock(s)}`);
  }
  const loop = () => { cancelAnimationFrame(raf); if (gone) return; if (!audio.paused && audio.currentTime >= Math.min(dur, s + L) - .04) audio.currentTime = s; draw(); if (!audio.paused) raf = requestAnimationFrame(loop); };
  const label = () => { const on = !audio.paused; play.textContent = on ? "Pause" : "Play"; play.setAttribute("aria-label", on ? "Pause" : "Play this part"); }; audio.onplay = audio.onpause = () => { label(); loop(); }; audio.onended = () => { audio.currentTime = s; start2(); };
  const start2 = () => { if (gone) return; audio.currentTime = s; audio.play().catch(label); }, set = (v, tell = true) => { s = Math.round(Math.min(most(), Math.max(0, v)) * 10) / 10; draw(); if (tell) onchange({ start: s, len: L }); };
  play.onclick = () => audio.paused ? start2() : audio.pause();
  const drag = (n, go) => n.onpointerdown = e => { if (!dur) return; e.preventDefault(); reel.focus({ preventScroll: true }); n.setPointerCapture(e.pointerId); const on = !audio.paused; dragging = true; audio.pause(); audio.currentTime = s; const x = e.clientX, was = s; go(e, x, was); n.onpointermove = m => go(m, x, was); n.onpointerup = n.onpointercancel = () => { n.onpointermove = n.onpointerup = n.onpointercancel = null; dragging = false; if (on || n === reel || n === map) start2(); }; };
  drag(reel, (e, x, was) => set(was - (e.clientX - x) * spp())); drag(map, e => { const r = map.getBoundingClientRect(); set((e.clientX - r.left) / r.width * dur - L / 2); });
  reel.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[e.key]; if (d) { e.preventDefault(); set(s + d); if (!audio.paused) audio.currentTime = s; } else if (e.key === " " || e.key === "Enter") { e.preventDefault(); play.click(); } };
  reel.addEventListener("wheel", e => { const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0; if (d) { e.preventDefault(); set(s + d * spp()); if (!audio.paused) audio.currentTime = s; } }, { passive: false });
  const chips = () => { const all = [15, 30, 60].filter(v => v < dur - 1); if (dur <= 90 || !all.length) all.push(dur); lens.replaceChildren(...all.map(v => h("button", { type: "button", "aria-pressed": String(Math.abs(L - v) < .5), onclick: () => { L = v; frame.style.width = win() + "px"; set(s); chips(); if (!audio.paused) audio.currentTime = s; } }, v === dur ? `All of it, ${clock(dur)}` : `${v} seconds`))); };
  const size = new ResizeObserver(() => { frame.style.width = win() + "px"; draw(); }); size.observe(reel);
  listen(src).then(r => { if (gone) return; dur = r.dur; p = r.p; const hint = el.querySelector(".hint"); if (!dur) { hint.textContent = "This song couldn't be opened. Try another file."; return; } if (!L || L > dur) L = dur; hint.textContent = "Slide the wave to the part you want."; frame.style.width = win() + "px"; el.classList.add("on"); set(s); chips(); label(); start2(); });
  label(); return { el, stop: () => { gone = true; audio.pause(); audio.removeAttribute("src"); size.disconnect(); cancelAnimationFrame(raf); } };
}
