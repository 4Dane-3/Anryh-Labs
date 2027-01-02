import { POSTS, type Block } from "@/lib/blog/posts";
import { CLINIC_COVERED, CLINIC_NOT_COVERED } from "@/lib/clinic-offer";
import { HOME_FAQS } from "@/lib/seo/faqs";
import { absoluteUrl } from "@/lib/site";

// /llms.txt (an index) and /llms-full.txt (the same, with the answers inline): plain markdown for AI assistants
// and the crawlers behind them. Built from the same data as the pages, so it never drifts.

const ABOUT =
  "Anryh Labs fills consultation calendars for hair transplant clinics in the US with Meta (Facebook and Instagram) ads. Migz AI, its AI media buyer, makes the ads and runs them every day, and Emma, its AI assistant, calls every inquiry within about a minute to book the consultation. It partners with one clinic per city.";

const bodyText = (b: Block) => ("h" in b ? `\n### ${b.h}\n` : "p" in b ? b.p : b.ul.map((x) => `- ${x}`).join("\n"));

export function llmsIndex() {
  return [
    "# Anryh Labs",
    "",
    `> ${ABOUT}`,
    "",
    "## Key pages",
    `- [Home](${absoluteUrl()}): the AI we build`,
    `- [Marketing for hair transplant clinics](${absoluteUrl("/marketing")}): what Migz AI and Emma do for a clinic`,
    `- [Couple Wraps](${absoluteUrl("/couple-wraps")}): build an animated page for your partner`,
    `- [For agencies](${absoluteUrl("/agencies")}): the waitlist for our community of agency owners (the CRM, prompts, a setup guide and pointers)`,
    `- [Blog](${absoluteUrl("/blog")})`,
    "",
    "## Blog",
    ...POSTS.map((p) => `- [${p.title}](${absoluteUrl(`/blog/${p.slug}`)}): ${p.description}`),
    "",
    "## Optional",
    `- [Full text of these pages](${absoluteUrl("/llms-full.txt")})`,
    `- [Privacy](${absoluteUrl("/privacy")})`,
    `- [Terms](${absoluteUrl("/terms")})`,
    "",
  ].join("\n");
}

export function llmsFull() {
  return [
    "# Anryh Labs",
    "",
    `> ${ABOUT}`,
    "",
    "## What a clinic gets",
    ...CLINIC_COVERED.map((c) => `- ${c.title}: ${c.text}`),
    "Not included:",
    ...CLINIC_NOT_COVERED.map((x) => `- ${x}`),
    "",
    "## Frequently asked questions",
    ...HOME_FAQS.flatMap((f) => [`### ${f.q}`, f.a, ""]),
    "## Blog",
    ...POSTS.flatMap((p) => [`## ${p.title} (${absoluteUrl(`/blog/${p.slug}`)})`, p.answer, ...p.body.map(bodyText), ""]),
  ].join("\n");
}
