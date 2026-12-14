import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Agent } from "@/lib/booking/data";
import { campaignEnded } from "@/lib/campaign";
import { isIdle } from "@/lib/migz/idle-core";

/** True when no ads are live or about to be, from our own tables (never asks Meta). If it can't tell, it says false: keep checking. */
export async function nothingLive(agent: Pick<Agent, "id" | "timezone" | "ads_paused" | "campaign_ends_on">) {
  const [sets, batch] = await Promise.all([
    supabaseAdmin
      .from("ad_sets")
      .select("id, ad_campaigns!inner(retired_at)", { count: "exact", head: true })
      .eq("agent_id", agent.id)
      .eq("status", "ACTIVE")
      .is("ad_campaigns.retired_at", null),
    supabaseAdmin.from("campaign_batches").select("ends_on").eq("agent_id", agent.id).eq("status", "active").limit(1).maybeSingle(),
  ]);
  if (sets.error || batch.error || sets.count === null) return false;
  return isIdle({
    adsPaused: agent.ads_paused,
    ended: campaignEnded(agent.campaign_ends_on, agent.timezone),
    liveAdsets: sets.count,
    batch: batch.data ? { over: campaignEnded(batch.data.ends_on, agent.timezone) } : null,
  });
}
