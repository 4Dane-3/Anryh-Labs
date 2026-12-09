"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Globe, Heart, MessageCircle, Send, Sparkles } from "lucide-react";
import type { CompAd } from "@/lib/competitors/types";
import type { MarketSummary } from "@/lib/accounts/market";
import type { Creative } from "@/components/dashboard/CreativesManager";
import { Badge, EmptyState, Panel, PanelHeader } from "@/components/dashboard/ui";

function CompMedia({ ad }: { ad: CompAd }) {
  const [broken, setBroken] = useState(false);
  const src = ad.media.thumbnail ?? ad.media.image;
  if (!src || broken) return <div className="grid aspect-square w-full place-items-center bg-white/[0.04] p-4 text-center text-[13px] text-fg-muted">{ad.headline ?? ad.body?.slice(0, 90)}</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="aspect-square w-full object-cover" />;
}

/** A Facebook-feed frame, so a creative reads the way a scroller sees it. */
function FeedFrame({ name, photo, text, children, headline, cta, sponsoredBy }: { name: string; photo: string | null; text: string | null; children: React.ReactNode; headline: string | null; cta: string; sponsoredBy?: string }) {
  return (
    <article className="overflow-hidden rounded-2xl border border-white/15 bg-[#18191a] text-[#e4e6eb] shadow-lg">
      <header className="flex items-center gap-2.5 px-3 pb-2 pt-3">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" crossOrigin="anonymous" className="size-9 rounded-full object-cover" />
        ) : (
          <div className="grid size-9 place-items-center rounded-full bg-white/15 text-[13px] font-semibold">{name.slice(0, 1)}</div>
        )}
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[13px] font-semibold">{name}</p>
          <p className="flex items-center gap-1 text-[11px] text-[#b0b3b8]">
            {sponsoredBy ?? "Sponsored"} · <Globe className="size-3" />
          </p>
        </div>
      </header>
      {text && <p className="line-clamp-3 px-3 pb-2 text-[13px] leading-snug">{text}</p>}
      <div className="bg-black">{children}</div>
      <div className="flex items-center justify-between gap-3 bg-[#242526] px-3 py-2.5">
        <p className="line-clamp-2 min-w-0 text-[13px] font-semibold">{headline}</p>
        <span className="shrink-0 rounded-md bg-[#3a3b3c] px-3 py-1.5 text-[12px] font-semibold">{cta}</span>
      </div>
      <footer className="flex justify-around border-t border-white/10 py-2 text-[12px] text-[#b0b3b8]">
        <span className="flex items-center gap-1"><Heart className="size-3.5" /> Like</span>
        <span className="flex items-center gap-1"><MessageCircle className="size-3.5" /> Comment</span>
        <span className="flex items-center gap-1"><Send className="size-3.5" /> Share</span>
      </footer>
    </article>
  );
}

export function MarketView({
  agentId,
  client,
  summary,
  researchedAt,
  ours,
  drafts,
}: {
  agentId: string;
  client: { name: string; photo: string | null };
  summary: MarketSummary | null;
  researchedAt: string | null;
  ours: Creative[];
  drafts: { headlines: string[]; descriptions: string[]; landing: { headline: string; offer: string } | null } | null;
}) {
  const research = `/admin/competitors?agent=${agentId}`;
  return (
    <div className="space-y-3">
      <Panel>
        <PanelHeader
          title="What's working in the market"
          description={summary ? `From ${summary.adsRead} ads by ${summary.advertisers} competitors, researched ${researchedAt ? new Date(researchedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}.` : "Run competitor research to see who advertises against them and what wins."}
          action={
            <Link href={research} className="inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
              {summary ? "Full research" : "Run research"} <ArrowUpRight className="size-3.5" />
            </Link>
          }
        />
        {summary ? (
          <ul className="space-y-2.5 px-5 pb-5 pt-4">
            {summary.points.map((p) => (
              <li key={p} className="flex gap-2.5 text-[14px] leading-relaxed text-fg">
                <Sparkles className="mt-1 size-4 shrink-0 text-brand" />
                {p}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No research yet">It reads every competitor ad on Facebook, Instagram and Google in their area, ranks what keeps running, and writes ads that beat them.</EmptyState>
        )}
      </Panel>

      <Panel>
        <PanelHeader title="How our ads will look" description="Their newest creatives and our tested copy, the way someone scrolling Facebook sees them." />
        {ours.length || drafts ? (
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {ours.slice(0, 3).map((c, i) => (
              <FeedFrame key={c.id} name={client.name} photo={client.photo} text={drafts?.descriptions[i] ?? null} headline={c.hook ?? drafts?.headlines[i] ?? null} cta="Book now">
                {c.url ? (
                  c.kind === "video" ? (
                    <video src={`${c.url}#t=0.5`} crossOrigin="anonymous" controls muted playsInline preload="metadata" className="aspect-[4/5] w-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.url} alt="" crossOrigin="anonymous" className="aspect-[4/5] w-full object-cover" />
                  )
                ) : (
                  <div className="aspect-[4/5]" />
                )}
              </FeedFrame>
            ))}
            {!ours.length && drafts && (
              <FeedFrame name={client.name} photo={client.photo} text={drafts.descriptions[0] ?? null} headline={drafts.headlines[0] ?? null} cta="Book now">
                <div className="grid aspect-[4/5] place-items-center bg-gradient-to-br from-[#2b2f36] to-[#111] p-6 text-center text-[22px] font-semibold leading-tight text-white">{drafts.landing?.headline ?? drafts.headlines[1]}</div>
              </FeedFrame>
            )}
          </div>
        ) : (
          <EmptyState title="Nothing to show yet">Once Migz makes creatives or research writes copy, previews show here.</EmptyState>
        )}
      </Panel>

      {summary && summary.winners.length > 0 && (
        <Panel>
          <PanelHeader title="Competitor ads that keep winning" description="Ranked by how long they run and how widely they're shown." />
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {summary.winners.map((a) => (
              <div key={a.id} className="space-y-2">
                <FeedFrame name={a.advertiser} photo={null} text={a.body} headline={a.headline} cta={a.cta ?? "Learn more"} sponsoredBy={a.platform === "google" ? "Google ad" : "Sponsored"}>
                  <CompMedia ad={a} />
                </FeedFrame>
                <div className="flex flex-wrap items-center gap-1.5 px-1 text-[12px] text-fg-muted">
                  {a.rank && <Badge tone="accent">#{a.rank}</Badge>}
                  {a.daysRunning != null && <span>{a.daysRunning} days running</span>}
                  {a.offer && <Badge tone="good">{a.offer.type}</Badge>}
                  {a.transparencyUrl && (
                    <a href={a.transparencyUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-0.5 hover:text-fg">
                      Source <ArrowUpRight className="size-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
}
