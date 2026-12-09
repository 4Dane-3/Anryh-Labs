import { DateTime } from "luxon";
import { accountForStaff } from "@/lib/accounts/staff";
import { billsMetaDirect } from "@/lib/campaign";
import { words } from "@/lib/verticals";
import { migzReadyFor } from "@/lib/integrations";
import { getMigzUpdate } from "@/lib/dashboard/status";
import { getAdActions, getBalanceCents, getDailyMetrics, getLiveAdCount, getProposedActions } from "@/lib/dashboard/queries";
import { getBatchProgress, getOpenBatch, getRecentBatches } from "@/lib/dashboard/batches";
import { getCampaignStart } from "@/lib/dashboard/campaign-plan";
import { getBrainLive } from "@/lib/migz/brain";
import { pct, usd } from "@/lib/dashboard/format";
import { MetricRow } from "@/components/dashboard/MetricRow";
import { BarChart } from "@/components/dashboard/BarChart";
import { EmptyState, Panel, PanelHeader } from "@/components/dashboard/ui";
import { MigzPanel } from "@/components/dashboard/MigzPanel";
import { LiveBrainCard } from "@/components/dashboard/brain/BrainCard";
import { BatchCard } from "@/components/dashboard/batch/BatchCard";
import { StartBatchButton } from "@/components/dashboard/batch/StartBatch";
import { AccountControls } from "@/components/admin/accounts/AccountControls";
import { LaunchSetup } from "@/components/admin/accounts/LaunchSetup";
import { getSetupState, STAFF_STEPS } from "@/lib/dashboard/setup";

export default async function AccountOverview({ params }: { params: Promise<{ slug: string }> }) {
  const agent = await accountForStaff((await params).slug);
  const [metrics, balance, actions, proposals, brain, openBatch, pastBatches, liveAds, update, start] = await Promise.all([
    getDailyMetrics(agent, 30),
    getBalanceCents(agent.id),
    getAdActions(agent.id, 8),
    getProposedActions(agent.id),
    getBrainLive(agent),
    getOpenBatch(agent.id),
    getRecentBatches(agent.id, 4),
    getLiveAdCount(agent.id),
    getMigzUpdate(agent),
    getCampaignStart(agent),
  ]);
  const setup = agent.onboarding_completed_at ? null : await getSetupState(agent);
  const activeBatch = openBatch?.status === "active" ? openBatch : null;
  const batchProgress = activeBatch ? await getBatchProgress(agent, activeBatch) : null;
  const connected = migzReadyFor(agent);
  const direct = billsMetaDirect(agent);
  const w = words(agent);

  const spend = metrics.reduce((s, d) => s + d.spend_cents, 0);
  const booked = metrics.reduce((s, d) => s + d.leads, 0);
  const clicks = metrics.reduce((s, d) => s + d.clicks, 0);
  const impressions = metrics.reduce((s, d) => s + d.impressions, 0);
  const hasMetrics = spend > 0 || impressions > 0;
  const recentlyRan = !!agent.migz_last_operator_at && DateTime.now().diff(DateTime.fromISO(agent.migz_last_operator_at), "minutes").minutes < 10;
  const startBlocked = !connected ? "Link their Meta ad account first" : activeBatch ? `A campaign is running: this cycle ends ${activeBatch.ends_on}` : null;

  return (
    <div className="space-y-3">
      <MetricRow
        items={[
          { label: "Daily budget", value: usd(agent.daily_budget_cents), hint: agent.ads_paused ? "Ads are paused" : direct ? "Billed by Meta to their card" : `Balance ${usd(balance)}` },
          { label: "Spent · 30 days", value: usd(spend), hint: `${liveAds} ad${liveAds === 1 ? "" : "s"} live` },
          { label: `${w.Bookings} from ads`, value: booked.toLocaleString(), hint: clicks ? `${clicks.toLocaleString()} clicks · ${pct(clicks / Math.max(impressions, 1))} click rate` : undefined },
          { label: `Cost per ${w.booking}`, value: booked ? usd(Math.round(spend / booked)) : null, hint: booked ? `Spend ÷ ${w.bookings}` : `Needs a ${w.booking}` },
        ]}
      />

      {setup && (
        <LaunchSetup
          steps={setup.steps.map((s) => ({ key: s.key, done: s.done, missing: s.missing, required: s.required, staff: STAFF_STEPS.includes(s.key) }))}
          connected={connected}
          plan={{ topics: agent.ad_focus ?? [], batch: setup.batch, start: start.initial, own: start.own, fundsNeeded: setup.fundsNeeded }}
          balanceCents={setup.balanceCents}
          creativeMode={agent.creative_mode ?? null}
          creativeCount={setup.creativeCount}
          migzMode={agent.migz_mode_chosen_at ? (agent.migz_mode === "auto" ? "auto" : "approve") : null}
          slug={agent.slug}
        />
      )}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-3">
          <AccountControls mode={agent.migz_mode} paused={agent.ads_paused} />
          <Panel>
            <MigzPanel connected={connected} mode={agent.migz_mode} recentlyRan={recentlyRan} proposals={proposals} actions={actions} update={update} canReview />
          </Panel>
        </div>
        <div className="space-y-3">
          {connected ? (
            <LiveBrainCard initial={brain} />
          ) : (
            <Panel>
              <PanelHeader title="Migz AI Brain" description="Shows Migz working live once their Meta ad account is linked." />
            </Panel>
          )}
          <Panel>
            <BatchCard active={activeBatch} planned={openBatch?.status === "planned" ? openBatch : null} progress={batchProgress} past={pastBatches} timezone={agent.timezone} balanceCents={balance} fundsUsedUp={!direct && !!agent.funds_used_up} direct={direct} />
            <div className="border-t border-line px-5 py-4">
              <StartBatchButton balanceCents={balance} disabledReason={startBlocked} start={start.initial} own={start.own} />
            </div>
          </Panel>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Spend per day" description={`${usd(spend)} over 30 days`} />
          <div className="px-4 pb-3 pt-4">
            {hasMetrics ? <BarChart label="Ad spend per day, last 30 days" format="usd" data={metrics.map((d) => ({ date: d.date, value: d.spend_cents }))} /> : <EmptyState title="No spend yet">Daily spend shows here once ads run.</EmptyState>}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title={`${w.Bookings} per day`} description={`${booked} from ads over 30 days`} />
          <div className="px-4 pb-3 pt-4">
            {hasMetrics ? <BarChart label={`${w.Bookings} per day, last 30 days`} format="number" data={metrics.map((d) => ({ date: d.date, value: d.leads }))} /> : <EmptyState title={`No ${w.bookings} yet`}>Bookings from their ads show here.</EmptyState>}
          </div>
        </Panel>
      </div>
    </div>
  );
}
