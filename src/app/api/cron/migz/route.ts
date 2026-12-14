import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Agent } from "@/lib/booking/data";
import { isCronRequest } from "@/lib/cron-auth";
import { migzReadyFor } from "@/lib/integrations";
import { runMigz } from "@/lib/migz/agent";
import { renewBatches } from "@/lib/dashboard/renew";
import { autoTopUpAll } from "@/lib/dashboard/top-up";
import { settleGuarantees } from "@/lib/dashboard/guarantee";
import { sendAllDueSequenceEmails } from "@/lib/dashboard/followups";
import { sendInspectionReminders } from "@/lib/roofing/notify";
import { sendSpecialChecks } from "@/lib/roofing/special-check";
import { nothingLive } from "@/lib/migz/idle";
import { syncSpend } from "@/lib/migz/sync";
import { runGoogleAdsAll } from "@/lib/google-ads/review";
import { advanceOpenRuns } from "@/lib/competitors/pipeline";

export const maxDuration = 300;

const REVIEW_EVERY_HOURS = 6;
const PROPOSAL_TTL_HOURS = 48;
const REVIEWS_PER_RUN = 10;

// Hourly (pg_cron). Reviews each Migz-enabled agent at most every 6 hours, oldest first, until the
// time budget is used; agents not reached this hour are picked up next hour. Accounts with no live ads
// are left alone (nothingLive): starting a batch runs its first review right away.
export async function GET(req: Request) {
  if (!isCronRequest(req)) return new Response("Unauthorized", { status: 401 });
  const deadline = Date.now() + 240_000;

  // Proposals go stale as results change; expire ones the agent never acted on
  await supabaseAdmin
    .from("ad_actions")
    .update({ status: "expired", decided_at: new Date().toISOString() })
    .eq("status", "proposed")
    .lt("created_at", new Date(Date.now() - PROPOSAL_TTL_HOURS * 3_600_000).toISOString());

  // Booked-call guarantees whose 30 days are over get their verdict (a miss is flagged to staff)
  await settleGuarantees().catch((e) => console.error("settling guarantees failed", e));

  // Auto top-up first, so a balance that dropped below the agent's level is refilled before cycles renew
  const topUps = await autoTopUpAll(deadline - 120_000).catch((e) => {
    console.error("auto top-ups failed", e);
    return {};
  });

  // "Keep going": batches that ended and were set to renew start again from the agent's balance, before reviews
  const renewals = await renewBatches(deadline - 60_000).catch((e) => {
    console.error("renewals failed", e);
    return {};
  });

  // Automated emails now due (the follow-ups after Tried to call or Sent an email). They run here, on the job
  // that's always scheduled, during each agent's daytime
  const emails = await sendAllDueSequenceEmails(deadline - 90_000).catch((e) => {
    console.error("automated emails failed", e);
    return {};
  });

  // Roofers: the morning-of list of today's inspections (7am to noon their time, once a day)
  const inspections = await sendInspectionReminders(deadline - 90_000).catch((e) => {
    console.error("inspection reminders failed", e);
    return {};
  });

  // Roofers: once a week, is the special their ads feature still running?
  const specials = await sendSpecialChecks(deadline - 80_000).catch((e) => {
    console.error("special checks failed", e);
    return {};
  });

  const dueBefore = new Date(Date.now() - REVIEW_EVERY_HOURS * 3_600_000).toISOString();
  const { data } = await supabaseAdmin
    .from("agents")
    .select("*")
    .eq("active", true)
    .neq("migz_mode", "off")
    .not("meta_ad_account_id", "is", null)
    .not("onboarding_completed_at", "is", null) // setup finished: their first batch has started
    .or(`migz_last_run_at.is.null,migz_last_run_at.lt.${dueBefore}`)
    .order("migz_last_run_at", { ascending: true, nullsFirst: true })
    .limit(200);

  const results: Record<string, unknown> = {
    ...(Object.keys(topUps).length ? { topUps } : {}),
    ...(Object.keys(renewals).length ? { renewals } : {}),
    ...(Object.keys(emails).length ? { emails } : {}),
    ...(Object.keys(inspections).length ? { inspections } : {}),
    ...(Object.keys(specials).length ? { specials } : {}),
  };
  let reviewed = 0;
  for (const agent of (data ?? []) as Agent[]) {
    if (Date.now() > deadline || reviewed >= REVIEWS_PER_RUN) break;
    if (!migzReadyFor(agent)) {
      results[agent.slug] = "not configured";
      continue;
    }
    if (await nothingLive(agent)) {
      results[agent.slug] = "idle: no live ads";
      continue;
    }
    reviewed++;
    const run = await runMigz(agent, { trigger: "schedule" });
    results[agent.slug] = run.status;
  }

  // Google Ads (roofers who linked an account): link checks, the campaign build, sync, the monthly cap,
  // conversions back to Google, and a daily review. After the Meta reviews, so it never delays them.
  const google = await runGoogleAdsAll(deadline + 20_000).catch((e) => {
    console.error("google ads failed", e);
    return {};
  });
  if (Object.keys(google).length) results.google = google;

  // Competitor research runs in progress (started from /admin/competitors): the next step of each
  const research = await advanceOpenRuns(deadline + 30_000).catch((e) => {
    console.error("competitor research failed", e);
    return {};
  });
  if (Object.keys(research).length) results.research = research;

  // Between reviews, keep each running batch's spend current on the dashboard (reads Meta, changes nothing)
  const reviewedBefore = new Date(Date.now() - 50 * 60_000).toISOString();
  const { data: running } = await supabaseAdmin
    .from("agents")
    .select("*")
    .eq("active", true)
    .not("meta_ad_account_id", "is", null)
    .not("onboarding_completed_at", "is", null)
    .not("campaign_ends_on", "is", null)
    .lt("migz_last_run_at", reviewedBefore)
    .limit(25);
  const today = new Date().toISOString().slice(0, 10);
  for (const agent of (running ?? []) as Agent[]) {
    if (Date.now() > deadline + 30_000) break;
    if (!migzReadyFor(agent) || (agent.campaign_ends_on ?? "") < today || (await nothingLive(agent))) continue;
    await syncSpend(agent)
      .then(() => ((results[`${agent.slug} spend`] = "synced"), null))
      .catch((e) => ((results[`${agent.slug} spend`] = `failed: ${e instanceof Error ? e.message.slice(0, 120) : "error"}`), null));
  }
  return Response.json(results);
}
