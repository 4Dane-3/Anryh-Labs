import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getAdminOverview } from "@/lib/admin/overview";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { VERTICAL_LABELS } from "@/lib/verticals";
import { PageHead } from "@/components/admin/AdminShell";
import { Badge, EmptyState, Panel } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";
import { providerHealth } from "@/lib/providers/health";
import { ProviderHealth } from "@/components/admin/accounts/ProviderHealth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Accounts · Admin" };

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

// Every client account staff run, with what needs a decision first. Open one to run it.
export default async function AccountsPage() {
  const [overview, { data: proposed }, { data: waiting }, health] = await Promise.all([
    getAdminOverview(),
    supabaseAdmin.from("ad_actions").select("agent_id").eq("status", "proposed"),
    supabaseAdmin.from("creative_jobs").select("agent_id").eq("stage", "awaiting_approval"),
    providerHealth(), // free checks, cached 10 minutes: HeyGen balance, Higgsfield, Meta, render worker
  ]);
  const needs = new Map<string, number>();
  for (const r of [...(proposed ?? []), ...(waiting ?? [])]) needs.set(r.agent_id, (needs.get(r.agent_id) ?? 0) + 1);
  const accounts = [...overview.agents].sort((a, b) => (needs.get(b.id) ?? 0) - (needs.get(a.id) ?? 0) || Number(b.setupDone) - Number(a.setupDone) || a.name.localeCompare(b.name));

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 pb-16 pt-6 sm:px-8">
      <PageHead eyebrow="Accounts" title="Client accounts" description="Every account you run. Open one to see its campaigns, creatives and Migz, and to approve what Migz wants to do." />
      <ProviderHealth health={health} />
      {accounts.length ? (
        <Panel className="overflow-hidden">
          <ul className="divide-y divide-line">
            {accounts.map((a) => {
              const n = needs.get(a.id) ?? 0;
              return (
                <li key={a.id}>
                  <Link href={`/admin/accounts/${a.slug}`} className="grid items-center gap-4 px-5 py-4 transition-colors hover:bg-white/[0.04] md:grid-cols-[minmax(0,1.6fr)_1fr_1fr_1fr_auto]">
                    <div className="flex min-w-0 items-center gap-3">
                      {a.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.photoUrl} alt="" crossOrigin="anonymous" className="size-10 shrink-0 rounded-xl object-cover" />
                      ) : (
                        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 font-semibold">{a.name.slice(0, 1)}</div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-medium text-fg">{a.name}</p>
                        <p className="truncate text-[12px] text-fg-muted">{VERTICAL_LABELS[a.vertical]}</p>
                      </div>
                    </div>
                    <div className="text-[13px]">
                      {!a.setupDone ? <Badge tone="accent">Setting up</Badge> : !a.connected ? <Badge tone="bad">Meta not linked</Badge> : <Badge tone={a.mode === "auto" ? "good" : a.mode === "off" ? "neutral" : "accent"}>{a.mode === "approve" ? "Asks first" : a.mode === "auto" ? "Automatic" : "Migz off"}</Badge>}
                      {a.alerts.critical + a.alerts.warn > 0 && <p className={cn("mt-1 text-[12px]", a.alerts.critical ? "text-bad" : "text-brand")}>{a.alerts.critical + a.alerts.warn} issue{a.alerts.critical + a.alerts.warn === 1 ? "" : "s"}</p>}
                    </div>
                    <div className="font-mono text-[12px]">
                      <p className="text-fg">{a.today ? usd(a.today.spendCents) : "–"} <span className="text-fg-faint">today</span></p>
                      <p className="text-fg-faint">{a.liveAds} ads live</p>
                    </div>
                    <div className="font-mono text-[12px] text-fg-muted">{a.working ? <span className="text-brand">● {a.working}</span> : a.lastRun ? `review ${a.lastRun.status}` : "no review yet"}</div>
                    <div className="flex items-center justify-end gap-3">
                      {n > 0 && <span className="rounded-full bg-brand px-2 py-0.5 text-[12px] font-semibold text-brand-fg">{n} to approve</span>}
                      <ArrowRight className="size-4 text-fg-faint" />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : (
        <Panel>
          <EmptyState title="No accounts yet">Invite a clinic from Overview. Their account shows up here.</EmptyState>
        </Panel>
      )}
    </div>
  );
}
