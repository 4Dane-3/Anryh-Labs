import { photoWay } from "./colors.js";
/* A style is a material, not just a colour: its pen, its line, its photo frames and its lettering all change.
   Each style has colourways ("ways"). a, b, c are the accents, ground is what sits under a scene. */
export const styles = {
  garden: { name: "Paper Garden", note: "Watercolor on soft paper, tied with thread", pen: "paint", line: "yarn", fonts: ["cormorant", "shadows", "goudy", "belle", "italiana"], ways: [
    { name: "Rosehip", paper: "#f7efe6", ink: "#3d2b28", soft: "#7b625a", line: "#9e3b3f", a: "#c0727a", b: "#dcae7a", c: "#9aa38a", ground: ["#dcdcc4", "#cfd2b6", "#ecd3c9"], water: ["#b7ced3", "#9dbac3", "#cfd8cf"] },
    { name: "Bluebell", paper: "#eef1f4", ink: "#2b3648", soft: "#64718a", line: "#4a639a", a: "#7f93c2", b: "#e0b7b3", c: "#a79cc4", ground: ["#dbe1e6", "#cdd6dc", "#e6dde4"], water: ["#b9cbdc", "#a0b7cd", "#d0dae2"] },
    { name: "Clementine", paper: "#fbf1e4", ink: "#4b2e20", soft: "#85654f", line: "#c8643a", a: "#dd8a5e", b: "#edc27e", c: "#a9ab7a", ground: ["#f2dfc0", "#ead0a5", "#e4dfc0"], water: ["#c9d6c4", "#b3c5b3", "#dedcc0"] },
    { name: "Sage", paper: "#f0f1e8", ink: "#2d3a31", soft: "#61705f", line: "#5b7a5e", a: "#8fa585", b: "#dcb98a", c: "#c99a92", ground: ["#dbe2cd", "#c8d3b8", "#e8e2cd"], water: ["#bfd2c6", "#a6bfb2", "#d6dfcd"] } ] },
  midnight: { name: "Midnight", note: "Constellations, drawn in light", pen: "glow", dark: true, line: "stars", fonts: ["italiana", "upright", "bodoni"], ways: [
    { name: "Gold", paper: "#10152a", ink: "#f2e8d5", soft: "#a9a8b8", line: "#dfc08a", a: "#dfc08a", b: "#d99a8c", c: "#9fb0dc", ground: ["#33416e", "#222c54"], water: ["#2f5276", "#1e3558"] },
    { name: "Aurora", paper: "#0b1f22", ink: "#e6f1ea", soft: "#9cb5ae", line: "#9fd8bd", a: "#9fd8bd", b: "#a99fd6", c: "#e8cf9c", ground: ["#22685f", "#323a70"], water: ["#22626a", "#184450"] },
    { name: "Plum", paper: "#231327", ink: "#f6e6ea", soft: "#bda3b4", line: "#e6a4b4", a: "#e6a4b4", b: "#e8c39a", c: "#b0aadc", ground: ["#653358", "#432a5e"], water: ["#4c3c74", "#332852"] } ] },
  scrapbook: { name: "Scrapbook", note: "Cut-outs, tape and a running stitch", pen: "sticker", line: "stitch", fonts: ["gaegu", "reenie", "shadows"], ways: [
    { name: "Notebook", paper: "#f8f5ec", ink: "#2b3350", soft: "#646a85", line: "#c9564c", a: "#c9564c", b: "#e3b65c", c: "#6f93b8", ground: ["#c6cfa6", "#b3c090"], water: ["#b5cfd8", "#9bbdca"], grid: "#dbe1e4" },
    { name: "Kraft", paper: "#cfb593", ink: "#3a281d", soft: "#634b38", line: "#fff8ec", a: "#a34a3a", b: "#e2bf7a", c: "#4f6f68", ground: ["#9ca680", "#89956e"], water: ["#a3b8b0", "#8aa39b"], grid: "#c3a783" },
    { name: "Bubblegum", paper: "#fae3e6", ink: "#54283f", soft: "#8c5f74", line: "#d0587f", a: "#d0587f", b: "#efc27a", c: "#9a8ccc", ground: ["#c9d8bd", "#b5c9a9"], water: ["#bfd5e4", "#a5c2d8"], grid: "#f3d3d9" } ] },
  film: { name: "Contact Sheet", note: "Black film, grease pencil, frame numbers", pen: "chalk", dark: true, line: "pencil", fonts: ["cutive", "goudy", "bodoni"], ways: [
    { name: "Red pencil", paper: "#151414", ink: "#f1ece4", soft: "#a8a29a", line: "#dd5a46", a: "#dd5a46", b: "#f1ece4", c: "#dcae68", ground: ["#2a2726", "#1d1b1a"], water: ["#2a2726", "#1d1b1a"] },
    { name: "Yellow pencil", paper: "#171718", ink: "#f2efe6", soft: "#a5a39c", line: "#e8ca5e", a: "#e8ca5e", b: "#f2efe6", c: "#d98f72", ground: ["#2b2b2c", "#1d1d1e"], water: ["#2b2b2c", "#1d1d1e"] },
    { name: "Blue hour", paper: "#111722", ink: "#e6ebf3", soft: "#94a0b3", line: "#8fb2dd", a: "#8fb2dd", b: "#e6ebf3", c: "#dfa594", ground: ["#212b3a", "#19212e"], water: ["#212b3a", "#19212e"] } ] },
  print: { name: "Two-Ink Print", note: "Misprinted posters in two bright inks", pen: "print", line: "ribbon", fonts: ["bagel"], small: "gaegu", ways: [
    { name: "Pink and blue", paper: "#f6f0e6", ink: "#2b3f8f", soft: "#2b3f8f", line: "#f27f96", a: "#2b3f8f", b: "#f27f96", c: "#f27f96", ground: ["#f27f96", "#f27f96"], water: ["#f27f96", "#f27f96"] },
    { name: "Orange and teal", paper: "#f6f0e3", ink: "#1f5457", soft: "#1f5457", line: "#ee8a5a", a: "#1f5457", b: "#ee8a5a", c: "#ee8a5a", ground: ["#ee8a5a", "#ee8a5a"], water: ["#ee8a5a", "#ee8a5a"] },
    { name: "Yellow and violet", paper: "#f9f4e8", ink: "#4f3a7e", soft: "#4f3a7e", line: "#efbf48", a: "#4f3a7e", b: "#efbf48", c: "#efbf48", ground: ["#efbf48", "#efbf48"], water: ["#efbf48", "#efbf48"] } ] },
  pixel: { name: "Player Two", note: "A tiny game about the two of you", pen: "pixel", line: "steps", fonts: ["pixel"], ways: [
    { name: "Daytime", paper: "#f5e6d8", ink: "#3f3557", soft: "#746888", line: "#cf6378", a: "#d9818a", b: "#ecbf78", c: "#8c9cc8", ground: ["#b3bf94", "#9dad80"], water: ["#a5c3cd", "#8cafbd"] },
    { name: "Arcade", paper: "#211c3a", ink: "#f3ecf7", soft: "#aea4cc", line: "#ee7fa6", a: "#ee7fa6", b: "#f0cd74", c: "#84d6c8", ground: ["#4b4378", "#3b3463"], water: ["#3d628f", "#2e4d75"], dark: true },
    { name: "Handheld", paper: "#d3d9b0", ink: "#2b3b25", soft: "#53664a", line: "#5a7a46", a: "#5a7a46", b: "#93a85e", c: "#2b3b25", ground: ["#b0bf80", "#98aa66"], water: ["#bfcc96", "#a5b47a"] } ] },
  cut: { name: "Paper Cut", note: "Layered card with real shadows", pen: "cut", line: "strip", fonts: ["fraunces", "gloock", "cormorant"], ways: [
    { name: "Terracotta", paper: "#f2e4d6", ink: "#472d25", soft: "#7c5a4d", line: "#b8583f", a: "#c9785a", b: "#e2b274", c: "#7d9488", ground: ["#c3c8a6", "#a9b48c", "#8b9c75"], water: ["#b5cac4", "#94b2ae", "#769a9a"] },
    { name: "Forest", paper: "#e3e7da", ink: "#22362d", soft: "#566a5d", line: "#3f6b55", a: "#d08a68", b: "#e4c07c", c: "#6f9480", ground: ["#b0c4a4", "#8dab8c", "#688d72"], water: ["#b0cac9", "#8cb0b3", "#6c949a"] },
    { name: "Lilac", paper: "#ece6f0", ink: "#3d2f52", soft: "#71628a", line: "#80669f", a: "#c986a3", b: "#ecc48c", c: "#a08fc4", ground: ["#cdc4dd", "#b4a8cc", "#978ab4"], water: ["#c3d2e6", "#a5b9d4", "#879fc0"] } ] },
  thread: { name: "Embroidered", note: "Stitched by hand on linen, framed in a hoop", pen: "thread", line: "floss", fonts: ["apple", "formal", "cormorant"], ways: [
    { name: "Linen", paper: "#e8dfcf", ink: "#4a3b31", soft: "#7a6757", line: "#a24550", a: "#b8656c", b: "#d3a45e", c: "#7d95a8", ground: ["#c2c7a8", "#abb592"], water: ["#b2c6ca", "#98b1b9"] },
    { name: "Denim", paper: "#3a4c68", ink: "#f3ecdf", soft: "#c0c8d4", line: "#e6c47c", a: "#e6c47c", b: "#dc9a8a", c: "#b3cbe0", ground: ["#6a8279", "#59716b"], water: ["#65849f", "#536f8c"], dark: true },
    { name: "Blush", paper: "#f0dedb", ink: "#55333c", soft: "#876069", line: "#8f4a60", a: "#b5728a", b: "#d7a870", c: "#94a58c", ground: ["#cbd0b4", "#b5bd9e"], water: ["#bccdd1", "#a4b9c0"] } ] },
  crayon: { name: "Crayon", note: "Scribbled at the kitchen table", pen: "crayon", line: "wax", fonts: ["brush", "mali", "gaegu"], ways: [
    { name: "Sugar paper", paper: "#faf3e3", ink: "#3a3632", soft: "#6d665c", line: "#d0694a", a: "#d0694a", b: "#e8b04f", c: "#6d9cbf", ground: ["#a9c081", "#93ad6b"], water: ["#9cc3da", "#82aecb"] },
    { name: "Chalkboard", paper: "#324a42", ink: "#f7f2e4", soft: "#bccabf", line: "#ecd08a", a: "#ecd08a", b: "#e6a898", c: "#a9d0da", ground: ["#7fa57e", "#69906b"], water: ["#86b2c2", "#6c9aab"], dark: true },
    { name: "Peach", paper: "#fbe4d6", ink: "#55342f", soft: "#88605a", line: "#c9607a", a: "#c9607a", b: "#e5a55e", c: "#7fa39c", ground: ["#b5c48c", "#9eb077"], water: ["#a8cccb", "#8eb7b8"] } ] },
  glass: { name: "Stained Glass", note: "Jewel colors, held in dark lead", pen: "glass", line: "lead", fonts: ["chapel", "gloock", "italiana"], small: "cormorant", ways: [
    { name: "Morning", paper: "#f7eedc", ink: "#2b232e", soft: "#675a62", line: "#2b232e", a: "#a63a4c", b: "#d9a043", c: "#3f6796", ground: ["#6f9d78", "#4a8069", "#a8bd74"], water: ["#6fa9bb", "#4a7fa6", "#93c2b6"] },
    { name: "Evening", paper: "#241d38", ink: "#f8ecd6", soft: "#c3b6c8", line: "#cfb06c", a: "#cf5f78", b: "#e5b65c", c: "#6d9fd0", ground: ["#4a8474", "#3b6a80", "#6b609c"], water: ["#41729e", "#50589c", "#4b9398"], dark: true },
    { name: "Rose window", paper: "#f5e5e4", ink: "#3c1f32", soft: "#7d5668", line: "#3c1f32", a: "#a43d64", b: "#dd9c5c", c: "#7a5a9c", ground: ["#d08a9f", "#b3668e", "#e0ad7e"], water: ["#8f99cc", "#967bb8", "#88b4c6"] } ] },
  post: { name: "Postcard", note: "Engraved stamps and a flight path", pen: "engrave", line: "route", fonts: ["elite", "goudy", "apple"], ways: [
    { name: "Airmail", paper: "#f3ebda", ink: "#2b3c5c", soft: "#5f6d86", line: "#b8453f", a: "#c4625a", b: "#d8a95c", c: "#4d658c", ground: ["#cfd4b8", "#bcc4a2"], water: ["#bfd0d6", "#a5bcc6"] },
    { name: "Riviera", paper: "#faefe0", ink: "#235a61", soft: "#5f868a", line: "#dc7a58", a: "#dc7a58", b: "#eebf72", c: "#4f8a8c", ground: ["#efd8a8", "#e4c68c"], water: ["#b0d6d2", "#93c2c2"] },
    { name: "Sepia", paper: "#ecdfc7", ink: "#4b3424", soft: "#7b604b", line: "#8b4f33", a: "#a8694a", b: "#c69a5e", c: "#7a8266", ground: ["#d1c29c", "#beae84"], water: ["#c3c7b0", "#acb299"] } ] },
  jelly: { name: "Jelly", note: "Glossy, squishy, very online", pen: "gloss", line: "tube", fonts: ["gummy", "fraunces", "mali"], ways: [
    { name: "Grape soda", paper: "#e9e3f7", ink: "#453370", soft: "#776a9e", line: "#d982b8", a: "#d982b8", b: "#f3cf86", c: "#93a6ea", ground: ["#c3e6cf", "#a5d6bb"], water: ["#b9d6f2", "#9fc2ea"] },
    { name: "Peach ice", paper: "#fbe5dc", ink: "#7d3448", soft: "#a8687a", line: "#e98a7c", a: "#e98a7c", b: "#f4c07c", c: "#e6a3c4", ground: ["#f5dba6", "#eecb8a"], water: ["#c6e6e6", "#a8d5d7"] },
    { name: "Mint", paper: "#dcf1e9", ink: "#1f5058", soft: "#54868a", line: "#5bb5a3", a: "#5bb5a3", b: "#f2ae84", c: "#93a6e0", ground: ["#c9e6b4", "#b1d79c"], water: ["#ade0ea", "#90cede"] } ] }
};
export const fontNames = { belle: "Love letter", cormorant: "Garden serif", cutive: "Typewriter", shadows: "Neat hand", goudy: "Old book", italiana: "Fine lines", bodoni: "Magazine", reenie: "Quick note", gaegu: "Marker", upright: "Curled serif", bagel: "Poster", pixel: "Pixel", fraunces: "Soft serif", gloock: "Headline", apple: "Real handwriting", formal: "Invitation", brush: "Crayon", mali: "Schoolbook", chapel: "Chapel", elite: "Old typewriter", gummy: "Gummy" };
/* how large each typeface needs to be to look the same size */
export const fontScale = { belle: 1.05, cormorant: 1.14, cutive: .68, shadows: .92, goudy: 1, italiana: .9, bodoni: .9, reenie: 1.25, gaegu: 1.02, upright: 1.12, bagel: .92, pixel: .86, fraunces: .92, gloock: .92, apple: .74, formal: .78, brush: 1.06, mali: .86, chapel: .78, elite: .78, gummy: 1 };
export const getStyle = l => styles[l?.style] || styles.garden, getWay = l => { const s = getStyle(l); if (l?.way === "photos" && l.tone) return photoWay(l.style, s.ways[0], l.tone); return s.ways.find(w => w.name === l?.way) || s.ways[0]; };
export const fontFor = (l, i, own) => own ? own : l.font && l.font !== "mixed" ? l.font : getStyle(l).fonts[i % getStyle(l).fonts.length];
