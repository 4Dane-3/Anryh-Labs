// The HyperFrames page for a Content tab video: one 1080x1920 HTML page with a paused GSAP timeline, which the
// render worker turns into frames. Pure. Everything on it comes from the plan and the recipe's checked settings.
// Files the worker puts next to it: talk.mp4 (cut and graded, silent), broll0.mp4.., fonts/captions-{w}.woff2,
// fonts/title-{w}.woff2, gsap.min.js.
import { luminance } from "@/lib/edit/brand";
import { H, W } from "@/lib/edit/plan";
import { fitText, TEXT_WIDTH, type ContentPlan } from "@/lib/content/plan";
import type { Recipe } from "@/lib/content/recipe";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (x: number) => Number(x.toFixed(3));
export type ContentFonts = { captions: number[]; title: number[] };

/** The closest weight we have a file for. */
const nearest = (have: number[], want: number) => (have.length ? have.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) : want);

export function buildContentPage(plan: ContentPlan, r: Recipe, fonts: ContentFonts) {
  const D = plan.seconds;
  const c = r.captions;
  const faces = (name: "captions" | "title") => fonts[name].map((w) => `@font-face{font-family:"${name}";src:url(./fonts/${name}-${w}.woff2) format("woff2");font-weight:${w};font-display:block}`).join("");
  const outline = { none: 0, thin: Math.max(2, c.size * 0.05), thick: Math.max(4, c.size * 0.12) }[c.outline];
  const boxed = (kind: "none" | "box" | "pill", color: string, px: number) => (kind === "none" ? "" : `background:${color};padding:${n(px * 0.28)}px ${n(px * 0.5)}px;border-radius:${kind === "pill" ? 999 : n(px * 0.24)}px;`);
  const onHot = luminance(c.highlight_color) > 0.4 ? "#111111" : "#FFFFFF";
  const center = (y: number) => `left:${n((W - TEXT_WIDTH) / 2)}px;width:${n(TEXT_WIDTH)}px;top:${n(y * H)}px`;

  const css = `
${faces("captions")}${faces("title")}
*{box-sizing:border-box;margin:0;padding:0}
body{margin:0;background:#000}
#root{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#000;isolation:isolate;font-family:"captions",system-ui,sans-serif}
.layer{position:absolute;inset:0}
#cam,#push,#creep{transform-origin:${n(plan.eye.x)}px ${n(plan.eye.y)}px;will-change:transform}
#creep video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.broll{position:absolute;left:0;top:0;width:100%;overflow:hidden;visibility:hidden}
.broll video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.line{position:absolute;display:flex;justify-content:center;visibility:hidden}
.line>div{transform:translateY(-50%);text-align:center}
.cap{font-family:"captions",system-ui,sans-serif;font-weight:${nearest(fonts.captions, c.weight)};line-height:1.15;color:${c.color};letter-spacing:-.01em;${boxed(c.background, c.background_color, c.size)}${outline ? `-webkit-text-stroke:${n(outline)}px #000;paint-order:stroke fill;` : ""}${c.shadow ? "text-shadow:0 3px 12px rgba(0,0,0,.6),0 1px 3px rgba(0,0,0,.5);" : ""}}
.cap span{display:inline-block;margin:0 .11em;border-radius:.16em;${c.reveal === "word_by_word" ? "opacity:0;" : ""}${c.highlight_box ? "padding:0 .14em;" : ""}}
.title{font-family:"title",system-ui,sans-serif;font-weight:${nearest(fonts.title, r.title.weight)};line-height:1.15;color:${r.title.color};text-wrap:balance;letter-spacing:-.01em;${boxed(r.title.background, r.title.background_color, r.title.size)}${r.title.background === "none" ? "text-shadow:0 3px 14px rgba(0,0,0,.6);" : ""}}
.card{font-family:"title",system-ui,sans-serif;font-weight:${nearest(fonts.title, 800)};background:${r.cards.background_color};color:${r.cards.color};border-radius:32px;padding:26px 46px 30px;line-height:1.1;box-shadow:0 18px 50px rgba(0,0,0,.35)}
.card small{display:block;font-family:"captions",system-ui,sans-serif;font-weight:${nearest(fonts.captions, 500)};font-size:34px;opacity:.75;margin-top:8px;line-height:1.2}
`;

  const tl: string[] = [];
  const set = (sel: string, vars: string, t: number) => tl.push(`tl.set("${sel}",{${vars}},${n(t)});`);
  const to = (sel: string, vars: string, t: number) => tl.push(`tl.to("${sel}",{${vars}},${n(t)});`);
  const fromTo = (sel: string, a: string, b: string, t: number) => tl.push(`tl.fromTo("${sel}",{${a}},{${b},immediateRender:false},${n(t)});`);

  // Framing: jumps on cuts, a smooth move in on a word, and (some styles) a slow creep through each shot
  plan.shots.forEach((s, i) => {
    set("#cam", `scale:${n(s.scale)}`, s.start);
    const next = plan.shots[i + 1]?.start ?? D;
    if (s.still) set("#creep", "scale:1", s.start);
    else if (r.cuts.slow_push && next - s.start > 0.8) fromTo("#creep", "scale:1", `scale:1.045,duration:${n(next - s.start)},ease:"none"`, s.start);
  });
  for (const p of plan.pushes) {
    fromTo("#push", "scale:1", `scale:${n(p.to)},duration:0.35,ease:"power3.out"`, p.start);
    to("#push", `scale:1,duration:0.3,ease:"power2.inOut"`, p.end - 0.3);
  }

  const caps = plan.captions
    .map((cap, i) => {
      const line = cap.words.map((w) => w.text).join(" ");
      const { px } = fitText(line, c.size, TEXT_WIDTH, 2);
      set(`#cap${i}`, "autoAlpha:1", cap.start);
      // Whole words only ever start on their own time; a phrase comes in together
      const enter = (sel: string, t: number) => {
        const room = Math.min(0.18, Math.max(0.06, (cap.end - t) * 0.5));
        if (c.animation === "pop") fromTo(sel, "opacity:0,scale:0.7", `opacity:1,scale:1,duration:${n(room)},ease:"back.out(2)"`, t);
        else if (c.animation === "slide_up") fromTo(sel, "opacity:0,y:26", `opacity:1,y:0,duration:${n(room)},ease:"power3.out"`, t);
        else if (c.animation === "fade") fromTo(sel, "opacity:0", `opacity:1,duration:${n(room)},ease:"none"`, t);
        else fromTo(sel, "opacity:0", `opacity:1,duration:0.01,ease:"none"`, t);
      };
      if (c.reveal === "phrase") enter(`#cap${i}b`, cap.start);
      const lit = c.highlight_box ? `backgroundColor:"${c.highlight_color}",color:"${onHot}"` : `color:"${c.highlight_color}"`;
      const unlit = c.highlight_box ? `backgroundColor:"rgba(0,0,0,0)",color:"${c.color}"` : `color:"${c.color}"`;
      const spans = cap.words
        .map((w, k) => {
          const id = `cap${i}w${k}`;
          if (c.reveal === "word_by_word") enter(`#${id}`, Math.max(cap.start, w.start));
          let style = "";
          if (c.highlight === "key_words" && w.hot) style = c.highlight_box ? `background-color:${c.highlight_color};color:${onHot}` : `color:${c.highlight_color}`;
          if (c.highlight === "spoken_word") {
            set(`#${id}`, lit, Math.max(cap.start, w.start));
            const off = cap.words[k + 1]?.start;
            if (off !== undefined) set(`#${id}`, unlit, off);
          }
          return `<span id="${id}"${style ? ` style="${style}"` : ""}>${esc(w.text)}</span>`;
        })
        .join(" ");
      set(`#cap${i}`, "autoAlpha:0", cap.end);
      return `<div id="cap${i}" class="line" style="${center(cap.y)}"><div><div id="cap${i}b" class="cap" style="font-size:${px}px">${spans}</div></div></div>`;
    })
    .join("\n");

  let title = "";
  if (plan.title) {
    const { px } = fitText(plan.title.text, r.title.size, TEXT_WIDTH, 3);
    // There from frame 0, so it's readable in the feed's still
    title = `<div id="title" class="line" style="${center(plan.title.y)};visibility:visible"><div><div id="titleb" class="title" style="font-size:${px}px">${esc(plan.title.text)}</div></div></div>`;
    if (plan.title.end < D) {
      to("#titleb", `opacity:0,y:-18,duration:0.25,ease:"power2.in"`, plan.title.end - 0.25);
      set("#title", "autoAlpha:0", plan.title.end);
    }
  }

  const cards = plan.cards
    .map((k, i) => {
      set(`#card${i}`, "autoAlpha:1", k.start);
      fromTo(`#card${i}b`, "opacity:0,scale:0.8,y:40", `opacity:1,scale:1,y:0,duration:0.35,ease:"back.out(1.7)"`, k.start);
      to(`#card${i}b`, `opacity:0,y:-20,duration:0.2,ease:"power2.in"`, k.end - 0.2);
      set(`#card${i}`, "autoAlpha:0", k.end);
      return `<div id="card${i}" class="line" style="${center(k.y)}"><div><div id="card${i}b" class="card" style="font-size:${fitText(k.text, 64, TEXT_WIDTH - 100, 2).px}px">${esc(k.text)}${k.sub ? `<small>${esc(k.sub)}</small>` : ""}</div></div></div>`;
    })
    .join("\n");

  const broll = plan.broll
    .map((b) => {
      const d = b.end - b.start;
      set(`#b${b.index}`, "autoAlpha:1", b.start);
      if (b.split) {
        // The speaker slides down, the clip slides in above
        to("#stage", `y:${n(b.overWide ? H / 4 : plan.splitShift)},duration:0.3,ease:"power3.out"`, b.start);
        fromTo(`#bw${b.index}`, "yPercent:-100", `yPercent:0,duration:0.3,ease:"power3.out"`, b.start);
        to(`#bw${b.index}`, `yPercent:-100,duration:0.25,ease:"power2.in"`, b.end - 0.25);
        to("#stage", `y:0,duration:0.25,ease:"power2.in"`, b.end - 0.25);
      } else if (!b.whole) fromTo(`#bw${b.index}`, "scale:1", `scale:1.07,duration:${n(d)},ease:"none"`, b.start);
      set(`#b${b.index}`, "autoAlpha:0", b.end);
      return `<div id="b${b.index}" class="broll" style="height:${b.split ? 50 : 100}%" data-start="${n(b.start)}" data-duration="${n(d)}"><div id="bw${b.index}" class="layer"><video id="bv${b.index}" src="./broll${b.index}.mp4" data-start="${n(b.start)}" data-duration="${n(d)}" data-media-start="0" muted playsinline></video></div></div>`;
    })
    .join("\n");
  set("#root", "opacity:1", D - 1 / plan.fps); // pins the timeline's length to the video's

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=${W}, height=${H}">
<script src="./gsap.min.js"></script>
<style>${css}</style>
</head>
<body>
<div id="root" data-composition-id="content" data-start="0" data-duration="${n(D)}" data-width="${W}" data-height="${H}">
<div id="stage" class="layer"><div id="cam" class="layer"><div id="push" class="layer"><div id="creep" class="layer">
<video id="talk" src="./talk.mp4" data-start="0" data-duration="${n(D)}" data-media-start="0" muted playsinline data-track-index="0"></video>
</div></div></div></div>
${broll}
${title}
${cards}
${caps}
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
${tl.join("\n")}
window.__timelines.content = tl;
</script>
</body>
</html>
`;
}
