// Draws every Anryh Labs logo PNG, and the app's icons, from the three SVGs in docs/brand.
// Run from the repo root: node scripts/brand/make-logo.mjs
import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const SAGE = "#86938b";
const CREAM = "#fffde8";
const INK = "#141413";
const paths = (file) => [...readFileSync(`docs/brand/${file}.svg`, "utf8").matchAll(/<path fill-rule="(\w+)"[^>]* d="([^"]+)"/g)].map((m) => ({ rule: m[1], d: m[2] }));

const [mark] = paths("anryh-mark");
const [small] = paths("anryh-mark-small");
const [, word] = paths("anryh-logo"); // the name: x 235 to 706, y 68 to 152, on a 200-high canvas
const draw = (p, color, transform = "") => `<path fill-rule="${p.rule}" fill="${color}" d="${p.d}" transform="${transform}"/>`;
const svg = (w, h, inner, { bg, radius = 0 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${bg ? `<rect width="${w}" height="${h}" rx="${radius}" fill="${bg}"/>` : ""}${inner}</svg>\n`;
/** A 200-unit mark centred on a square of 200, filling `share` of it. */
const centred = (p, color, share) => draw(p, color, `translate(${100 - 100 * share} ${100 - 100 * share}) scale(${share})`);

async function png(file, markup, width) {
  const [, , w] = markup.match(/viewBox="([\d.]+ [\d.]+) ([\d.]+)/);
  await sharp(Buffer.from(markup), { density: Math.min(2400, (72 * width) / Number(w)) }).resize({ width }).png().toFile(file);
}

// The logo to use anywhere: see-through, in three colours
for (const [name, color] of [["black", INK], ["white", "#ffffff"], ["cream", CREAM]]) {
  await png(`docs/brand/anryh-mark-${name}.png`, svg(200, 200, draw(mark, color)), 2000);
  await png(`docs/brand/anryh-logo-${name}.png`, svg(706.21, 200, draw(mark, color) + draw(word, color)), 2824);
}
// On the brand green: a square for profile pictures, and the wide logo
const square = svg(200, 200, centred(mark, CREAM, 0.7), { bg: SAGE });
await png("docs/brand/anryh-profile.png", square, 1024);
await png("docs/brand/anryh-logo-green.png", svg(906, 400, `<g transform="translate(100 100)">${draw(mark, CREAM)}${draw(word, CREAM)}</g>`, { bg: SAGE }), 2718);

// What the site serves. The square logo stacks the mark over the name (the name is centred on x 470.6)
const stacked = svg(1024, 1024, draw(mark, CREAM, "translate(322 190) scale(1.9)") + draw(word, CREAM, "translate(-194.3 560) scale(1.5)"), { bg: SAGE });
await png("public/anryh-labs-logo.png", stacked, 1024);
await png("public/anryh-mark.png", square, 256);
await png("src/app/apple-icon.png", square, 180); // iOS rounds the corners itself
const tab = svg(200, 200, centred(small, CREAM, 0.86), { bg: SAGE, radius: 44 });
await png("src/app/icon.png", tab, 256);
writeFileSync("public/favicon.svg", tab);
