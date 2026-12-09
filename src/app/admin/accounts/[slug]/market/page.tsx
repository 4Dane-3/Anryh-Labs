import { accountForStaff } from "@/lib/accounts/staff";
import { latestRun } from "@/lib/competitors/store";
import { summarizeMarket } from "@/lib/accounts/market";
import { getCreativeLibrary } from "@/lib/accounts/creatives";
import { MarketView } from "@/components/admin/accounts/MarketView";

// The market around this client: what competitors run that keeps winning, a short read of why, and how our
// own creatives and tested copy will look in the feed. Research itself runs on /admin/competitors.
export default async function AccountMarket({ params }: { params: Promise<{ slug: string }> }) {
  const agent = await accountForStaff((await params).slug);
  const [run, library] = await Promise.all([latestRun(agent.id, { done: true }).catch(() => null), getCreativeLibrary(agent)]);
  const drafts = run?.drafts
    ? { headlines: run.drafts.kept.headlines, descriptions: run.drafts.kept.descriptions, landing: run.drafts.landing ? { headline: run.drafts.landing.headline, offer: run.drafts.landing.offer } : null }
    : null;
  return (
    <MarketView
      agentId={agent.id}
      client={{ name: agent.full_name, photo: agent.photo_url }}
      summary={run ? summarizeMarket(run) : null}
      researchedAt={run?.finished_at ?? null}
      ours={library.creatives.filter((c) => c.url && c.kind !== "document")}
      drafts={drafts}
    />
  );
}
