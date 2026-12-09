import type { CompAd } from "@/lib/competitors/types";
import type { Run } from "@/lib/competitors/run-types";

// "What's working in the market", read straight from the latest competitor research run (no model call):
// what the ads that keep running have in common. Ranked ads only; copies, brand-new ads and ads with no
// landing page were already left out by the ranking.

export type MarketSummary = {
  points: string[];
  winners: CompAd[];
  advertisers: number;
  adsRead: number;
  formats: { format: string; share: number }[];
  offers: { text: string; advertiser: string }[];
};

const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

export function summarizeMarket(run: Run): MarketSummary {
  const ranked = run.ads.filter((a) => !a.excluded && !a.duplicateOf && a.rank != null);
  const winners = ranked.filter((a) => a.top).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
  const pool = winners.length >= 3 ? winners : ranked.slice(0, 12);
  const meta = pool.filter((a) => a.platform === "meta");

  const formatCount = new Map<string, number>();
  for (const a of meta) if (a.format) formatCount.set(a.format, (formatCount.get(a.format) ?? 0) + 1);
  const formats = [...formatCount.entries()].sort((a, b) => b[1] - a[1]).map(([format, n]) => ({ format, share: share(n, meta.length) }));

  const offers = ranked
    .filter((a) => a.offer)
    .sort((a, b) => (a.offerRank ?? 99) - (b.offerRank ?? 99))
    .slice(0, 4)
    .map((a) => ({ text: a.offer!.text, advertiser: a.advertiser }));

  const days = pool.map((a) => a.daysRunning).filter((d): d is number => d != null).sort((a, b) => a - b);
  const medianDays = days.length ? days[Math.floor(days.length / 2)] : null;
  const withOffer = pool.filter((a) => a.offer).length;
  const leaders = new Map<string, number>();
  for (const a of pool) leaders.set(a.advertiser, (leaders.get(a.advertiser) ?? 0) + 1);
  const top = [...leaders.entries()].sort((a, b) => b[1] - a[1])[0];

  const points: string[] = [];
  if (formats[0]) points.push(`${formats[0].share}% of the winning Facebook and Instagram ads are ${formats[0].format === "video" ? "videos" : `${formats[0].format}s`}${formats[1] ? `; the rest mostly ${formats[1].format === "video" ? "videos" : `${formats[1].format}s`}` : ""}.`);
  if (medianDays != null) points.push(`Winners keep running: the typical one has been live ${medianDays} days, so these are ads that pay for themselves.`);
  points.push(withOffer ? `${share(withOffer, pool.length)}% of winners lead with a real offer (a price, something free, a guarantee). The strongest is "${offers[0]?.text ?? ""}".` : "Almost no winner leads with a real offer: a clear price or guarantee would stand out.");
  if (top && top[1] > 1) points.push(`${top[0]} has the most winners (${top[1]}): the one to beat.`);
  const kept = run.drafts?.kept.headlines.slice(0, 3) ?? [];
  if (kept.length) points.push(`Our lines that beat theirs in blind tests: "${kept.join('", "')}".`);

  return { points, winners: pool.slice(0, 9), advertisers: run.advertisers.length, adsRead: run.ads.length, formats, offers };
}
