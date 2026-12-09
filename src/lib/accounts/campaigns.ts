import "server-only";
import { DateTime } from "luxon";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Agent } from "@/lib/booking/data";

// The campaign → ad set → ad tree for the staff console, with each level's results over the last N days.
// Spend, impressions and clicks come from Meta insights; booked calls from our own bookings (utm_content =
// the Meta ad id), the same attribution the Creatives page uses.

export type Results = { spendCents: number; impressions: number; linkClicks: number; booked: number };
export type TreeAd = {
  id: string;
  metaId: string;
  name: string;
  status: string;
  primaryText: string | null;
  headline: string | null;
  creative: { kind: string; url: string | null; hook: string | null; source: string } | null;
  results: Results;
};
export type TreeAdSet = { id: string; metaId: string; name: string; status: string; dailyBudgetCents: number; learning: string | null; placements: string[]; ads: TreeAd[]; results: Results };
export type TreeCampaign = { id: string; metaId: string; name: string; status: string; retiredAt: string | null; createdAt: string; adSets: TreeAdSet[]; results: Results };

const zero = (): Results => ({ spendCents: 0, impressions: 0, linkClicks: 0, booked: 0 });
const add = (a: Results, b: Results) => {
  a.spendCents += b.spendCents;
  a.impressions += b.impressions;
  a.linkClicks += b.linkClicks;
  a.booked += b.booked;
};

export async function getCampaignTree(agent: Agent, days = 7): Promise<TreeCampaign[]> {
  const since = DateTime.now().setZone(agent.timezone).minus({ days: days - 1 }).startOf("day");
  const [{ data: campaigns }, { data: sets }, { data: ads }, { data: insights }, { data: bookings }] = await Promise.all([
    supabaseAdmin.from("ad_campaigns").select("id, meta_campaign_id, name, status, retired_at, created_at").eq("agent_id", agent.id).order("created_at", { ascending: false }),
    supabaseAdmin.from("ad_sets").select("id, campaign_id, meta_adset_id, name, status, daily_budget_cents, learning_status, placements").eq("agent_id", agent.id).order("created_at"),
    supabaseAdmin
      .from("ads")
      .select("id, adset_id, meta_ad_id, name, status, primary_text, headline, creatives(kind, storage_path, hook, source)")
      .eq("agent_id", agent.id)
      .order("created_at"),
    supabaseAdmin.from("ad_insights_daily").select("meta_ad_id, spend_cents, impressions, link_clicks").eq("agent_id", agent.id).gte("date", since.toISODate()!),
    supabaseAdmin.from("bookings").select("attribution").eq("agent_id", agent.id).gte("created_at", since.toUTC().toISO()!),
  ]);

  const byAd = new Map<string, Results>();
  const bump = (id: string | undefined, r: Partial<Results>) => {
    if (!id) return;
    const cur = byAd.get(id) ?? zero();
    add(cur, { ...zero(), ...r });
    byAd.set(id, cur);
  };
  for (const i of insights ?? []) bump(i.meta_ad_id, { spendCents: i.spend_cents, impressions: i.impressions, linkClicks: i.link_clicks ?? 0 });
  for (const b of bookings ?? []) bump((b.attribution as Record<string, string> | null)?.utm_content, { booked: 1 });

  type CreativeJoin = { kind: string; storage_path: string; hook: string | null; source: string } | null;
  const adRows = (ads ?? []).map((a) => ({ ...a, creative: a.creatives as unknown as CreativeJoin }));
  const paths = adRows.map((a) => a.creative?.storage_path).filter((p): p is string => !!p);
  const { data: signed } = paths.length ? await supabaseAdmin.storage.from("creatives").createSignedUrls([...new Set(paths)], 3600) : { data: [] };
  const urlByPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  const adsBySet = new Map<string, TreeAd[]>();
  for (const a of adRows) {
    const list = adsBySet.get(a.adset_id) ?? [];
    list.push({
      id: a.id,
      metaId: a.meta_ad_id,
      name: a.name,
      status: a.status,
      primaryText: a.primary_text,
      headline: a.headline,
      creative: a.creative ? { kind: a.creative.kind, url: urlByPath.get(a.creative.storage_path) ?? null, hook: a.creative.hook, source: a.creative.source } : null,
      results: byAd.get(a.meta_ad_id) ?? zero(),
    });
    adsBySet.set(a.adset_id, list);
  }
  const setsByCampaign = new Map<string, TreeAdSet[]>();
  for (const s of sets ?? []) {
    const setAds = adsBySet.get(s.id) ?? [];
    const results = zero();
    for (const a of setAds) add(results, a.results);
    const list = setsByCampaign.get(s.campaign_id) ?? [];
    list.push({ id: s.id, metaId: s.meta_adset_id, name: s.name, status: s.status, dailyBudgetCents: s.daily_budget_cents, learning: s.learning_status, placements: s.placements ?? [], ads: setAds, results });
    setsByCampaign.set(s.campaign_id, list);
  }
  return (campaigns ?? []).map((c) => {
    const adSets = setsByCampaign.get(c.id) ?? [];
    const results = zero();
    for (const s of adSets) add(results, s.results);
    return { id: c.id, metaId: c.meta_campaign_id, name: c.name, status: c.status, retiredAt: c.retired_at, createdAt: c.created_at, adSets, results };
  });
}
