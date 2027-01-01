/* Moving things by hand, inside the preview. A change is kept as an offset from where the layout put the item, so switching styles never loses it. */
let frame, cur, opts, on = false; const paper = document.getElementById("paper"), u = () => paper.clientWidth / 100, round = v => Math.round(v * 100) / 100;
export function place(n, s, key) { n.dataset.key = key; n.classList.add("mv"); apply(n, s.m?.place?.[key]); }
function apply(n, v) { n.style.translate = v ? `${v.x}cqw ${v.y}cqw` : ""; n.style.scale = v && v.s !== 1 ? v.s : ""; n.style.rotate = v?.r ? n.matches(".letter,.booth") ? `calc(var(--r) + ${v.r}deg)` : v.r + "deg" : ""; n.style.zIndex = v?.z || ""; }
export const setPlacing = (v, o) => { on = v; opts = o || opts; document.body.classList.toggle("placing", on); if (!on) select(null); };
const item = () => ({ x: 0, y: 0, s: 1, r: 0, ...cur.s.m.place?.[cur.key] }), index = s => [...paper.children].indexOf(s);
function save(v, done) { (cur.s.m.place ||= {}); if (v) cur.s.m.place[cur.key] = v; else delete cur.s.m.place[cur.key]; apply(cur.n, v); fit(); if (done) opts?.onplace?.(index(cur.s), cur.key, v ? { ...v } : null); }
function fit() { if (!cur) return; const r = cur.n.getBoundingClientRect(), p = paper.getBoundingClientRect(), x = Math.max(r.left - p.left, 2), e = Math.min(r.right - p.left, p.width - 2); Object.assign(frame.style, { left: x + "px", top: r.top - p.top + "px", width: e - x + "px", height: r.height + "px" }); }
export function select(n) {
  frame?.remove(); cur = null; if (!n) return; const s = n.closest(".moment"); cur = { n, s, key: n.dataset.key };
  frame = document.createElement("div"); frame.className = "frame"; frame.tabIndex = 0; frame.setAttribute("role", "group"); frame.setAttribute("aria-label", "Selected. Arrow keys move, plus and minus resize, comma and period turn, Backspace puts it back.");
  frame.innerHTML = '<button type="button" class="turn" aria-label="Turn" tabindex="-1"></button><button type="button" class="size" aria-label="Resize" tabindex="-1"></button><button type="button" class="back">Put back</button>'; paper.append(frame); fit(); frame.focus({ preventScroll: true });
  frame.querySelector(".back").onclick = () => save(null, true);
  frame.onkeydown = e => { const v = item(), d = e.shiftKey ? 5 : 1; if (e.key === "Escape") return select(null); if (e.target !== frame) return; if (e.key === "ArrowLeft") v.x -= d; else if (e.key === "ArrowRight") v.x += d; else if (e.key === "ArrowUp") v.y -= d; else if (e.key === "ArrowDown") v.y += d; else if (e.key === "+" || e.key === "=") v.s = Math.min(3, v.s * 1.05); else if (e.key === "-") v.s = Math.max(.3, v.s / 1.05); else if (e.key === ",") v.r -= 2; else if (e.key === ".") v.r += 2; else if (e.key === "Backspace") { e.preventDefault(); return save(null, true); } else return; e.preventDefault(); Object.keys(v).forEach(k => v[k] = round(v[k])); save(v, true); };
}
addEventListener("pointerdown", e => {
  if (!on) return; const grip = e.target.closest(".frame .turn,.frame .size"), inside = e.target.closest(".frame"); if (e.target.closest(".back")) return; let n = cur?.n;
  /* pressing inside the frame still lets someone pick a smaller thing lying on top of the selected one */
  if (!grip) { const hit = document.elementsFromPoint(e.clientX, e.clientY).map(q => q.closest(".mv")).find(Boolean); if (hit) n = hit; else if (!inside) return select(null); }
  if (!n) return; e.preventDefault(); if (cur?.n !== n) { select(n); opts?.onpick?.(index(cur.s)); }
  const v0 = item(), r = n.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, x0 = e.clientX, y0 = e.clientY, d0 = Math.hypot(x0 - cx, y0 - cy) || 1, a0 = Math.atan2(y0 - cy, x0 - cx), kind = grip ? grip.className : "move", S = cur.s.getBoundingClientRect(); let moved = false, v = v0;
  const move = m => { const dx = m.clientX - x0, dy = m.clientY - y0; if (!moved && Math.hypot(dx, dy) < 4) return; if (!moved) { moved = true; const top = Math.max(4, ...Object.values(cur.s.m.place || {}).map(q => q.z || 0)); v0.z = v0.z === top && top > 4 ? top : top + 1; } v = { ...v0 };
    if (kind === "move") { v.x = v0.x + Math.max(-cx + S.left, Math.min(S.right - cx, dx)) / u(); v.y = v0.y + Math.max(S.top - cy, Math.min(S.bottom - cy, dy)) / u(); if (Math.abs(cx + dx - S.left - S.width / 2) < 5) v.x = v0.x + (S.left + S.width / 2 - cx) / u(); }
    else if (kind === "size") v.s = Math.max(.3, Math.min(3, v0.s * Math.hypot(m.clientX - cx, m.clientY - cy) / d0)); else { v.r = v0.r + (Math.atan2(m.clientY - cy, m.clientX - cx) - a0) * 57.3; v.r = (v.r + 540) % 360 - 180; if (Math.abs(v.r) < 3) v.r = 0; }
    Object.keys(v).forEach(k => v[k] = round(v[k])); save(v); };
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); if (moved) save(v, true); }; addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}, true);
addEventListener("click", e => { if (on && !e.target.closest(".frame") && e.isTrusted) { e.preventDefault(); e.stopPropagation(); } }, true);
