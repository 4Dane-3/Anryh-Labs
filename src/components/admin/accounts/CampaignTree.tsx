"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Film, ImageIcon, Sparkles } from "lucide-react";
import { setAdSetBudget, setObjectStatus } from "@/app/admin/accounts/actions";
import type { Results, TreeAd, TreeAdSet, TreeCampaign } from "@/lib/accounts/campaigns";
import { Badge, Button, EmptyState, Panel, Switch, inputClass } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: cents < 10_000 ? 2 : 0 })}`;
const on = (status: string) => status === "ACTIVE";
// The client portal shows the same tree with every control swapped for plain text
const ReadOnly = createContext(false);

function Stats({ r, booking, className }: { r: Results; booking: string; className?: string }) {
  const cpl = r.booked ? usd(Math.round(r.spendCents / r.booked)) : "–";
  const ctr = r.impressions ? `${((r.linkClicks / r.impressions) * 100).toFixed(2)}%` : "–";
  return (
    <dl className={cn("grid grid-cols-4 gap-3 font-mono text-[12px]", className)}>
      {[
        ["Spend", usd(r.spendCents)],
        ["CTR", ctr],
        [booking, String(r.booked)],
        ["Cost each", cpl],
      ].map(([k, v]) => (
        <div key={k}>
          <dt className="text-[10px] uppercase tracking-wide text-fg-faint">{k}</dt>
          <dd className="text-fg">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One toggle for any level; the change goes to Meta right away. */
function Toggle(props: { agentId: string; level: "campaign" | "adset" | "ad"; metaId: string; status: string; name: string; disabled?: boolean }) {
  if (useContext(ReadOnly)) return props.level === "campaign" ? null : <Badge tone={on(props.status) ? "good" : "neutral"}>{on(props.status) ? "On" : "Paused"}</Badge>;
  return <LiveToggle {...props} />;
}

function LiveToggle({ agentId, level, metaId, status, name, disabled }: { agentId: string; level: "campaign" | "adset" | "ad"; metaId: string; status: string; name: string; disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="max-w-[220px] truncate text-[12px] text-bad" title={error}>{error}</span>}
      <Switch
        checked={on(status)}
        disabled={pending || disabled}
        label={`${on(status) ? "Pause" : "Turn on"} ${name}`}
        onChange={(next) =>
          start(async () => {
            setError(null);
            const r = await setObjectStatus(agentId, level, metaId, next);
            if (!r.ok) setError(r.error);
            router.refresh();
          })
        }
      />
    </span>
  );
}

function Budget(props: { agentId: string; set: TreeAdSet }) {
  if (useContext(ReadOnly)) return <span className="font-mono text-[13px] text-fg-muted">{usd(props.set.dailyBudgetCents)}/day</span>;
  return <LiveBudget {...props} />;
}

function LiveBudget({ agentId, set }: { agentId: string; set: TreeAdSet }) {
  const router = useRouter();
  const [value, setValue] = useState(String(set.dailyBudgetCents / 100));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const changed = Math.round(Number(value) * 100) !== set.dailyBudgetCents;
  return (
    <form
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await setAdSetBudget(agentId, set.metaId, Number(value));
          if (!r.ok) setError(r.error);
          router.refresh();
        });
      }}
    >
      <label className="relative">
        <span className="sr-only">Daily budget for {set.name}</span>
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-fg-faint">$</span>
        <input value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" className={cn(inputClass, "h-8 w-24 py-1 pl-5 font-mono text-[13px]")} />
      </label>
      <span className="text-[12px] text-fg-faint">/day</span>
      {changed && (
        <Button size="sm" variant="primary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      )}
      {error && <span className="text-[12px] text-bad">{error}</span>}
    </form>
  );
}

function AdCard({ agentId, ad, booking }: { agentId: string; ad: TreeAd; booking: string }) {
  const c = ad.creative;
  return (
    <li className={cn("overflow-hidden rounded-xl border border-line bg-white/[0.03]", !on(ad.status) && "opacity-70")}>
      <div className="relative aspect-[4/5] bg-black/30">
        {c?.url ? (
          c.kind === "video" ? (
            <video src={`${c.url}#t=0.5`} crossOrigin="anonymous" className="size-full object-cover" muted playsInline controls preload="metadata" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.url} alt={ad.headline ?? ad.name} crossOrigin="anonymous" className="size-full object-cover" loading="lazy" />
          )
        ) : (
          <div className="grid size-full place-items-center text-[12px] text-fg-faint">No preview</div>
        )}
        <span className="absolute left-2 top-2 flex gap-1">
          <Badge tone={on(ad.status) ? "good" : "neutral"}>{on(ad.status) ? "Live" : ad.status.toLowerCase()}</Badge>
          {c && (
            <Badge>
              {c.kind === "video" ? <Film className="size-3" /> : <ImageIcon className="size-3" />}
              {c.source === "migz" ? <Sparkles className="size-3" /> : null}
            </Badge>
          )}
        </span>
      </div>
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-2 text-[13px] font-medium text-fg">{ad.headline || c?.hook || ad.name}</p>
          <Toggle agentId={agentId} level="ad" metaId={ad.metaId} status={ad.status} name={ad.name} />
        </div>
        {ad.primaryText && <p className="line-clamp-3 text-[12px] leading-snug text-fg-muted">{ad.primaryText}</p>}
        <Stats r={ad.results} booking={booking} />
      </div>
    </li>
  );
}

function AdSetRow({ agentId, set, booking, retired }: { agentId: string; set: TreeAdSet; booking: string; retired: boolean }) {
  const [open, setOpen] = useState(on(set.status));
  const live = set.ads.filter((a) => on(a.status)).length;
  return (
    <li className="border-t border-line">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-3">
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronDown className={cn("size-4 shrink-0 text-fg-faint transition-transform", !open && "-rotate-90")} />
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-medium text-fg">{set.name}</span>
            <span className="block text-[12px] text-fg-muted">
              {live} of {set.ads.length} ads live{set.learning ? ` · ${set.learning === "LEARNING" ? "learning" : set.learning.toLowerCase()}` : ""}
              {set.placements.length ? ` · ${set.placements.join(", ")}` : " · automatic placements"}
            </span>
          </span>
        </button>
        <Stats r={set.results} booking={booking} className="w-[320px]" />
        {!retired && <Budget agentId={agentId} set={set} />}
        <Toggle agentId={agentId} level="adset" metaId={set.metaId} status={set.status} name={set.name} disabled={retired} />
      </div>
      {open && (
        <div className="px-5 pb-5">
          {set.ads.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {set.ads.map((a) => (
                <AdCard key={a.id} agentId={agentId} ad={a} booking={booking} />
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-fg-faint">No ads in this ad set yet.</p>
          )}
        </div>
      )}
    </li>
  );
}

/** Every campaign Migz built for this account, newest first, with its ad sets and ads. */
export function CampaignTree({ agentId, campaigns, booking, days, readOnly = false }: { agentId: string; campaigns: TreeCampaign[]; booking: string; days: number; readOnly?: boolean }) {
  const [showRetired, setShowRetired] = useState(false);
  const current = campaigns.filter((c) => !c.retiredAt);
  const retired = campaigns.filter((c) => c.retiredAt);
  if (!campaigns.length)
    return (
      <Panel>
        <EmptyState title="No campaigns yet">{readOnly ? "Your ads show here as soon as our team launches your campaign." : "Start one from Overview. Migz builds the campaign, its ad sets and the first ads in Meta."}</EmptyState>
      </Panel>
    );
  const list = showRetired ? [...current, ...retired] : current;
  return (
    <ReadOnly.Provider value={readOnly}>
    <div className="space-y-3">
      <p className="text-[13px] text-fg-muted">
        {readOnly
          ? `Every ad we're running for you, with its copy and results over the last ${days} days. Our team manages budgets and changes.`
          : `Results over the last ${days} days. Switches and budgets change Meta right away, and each change is logged in the account's activity.`}
      </p>
      {list.map((c) => (
        <Panel key={c.id} className={cn(c.retiredAt && "opacity-75")}>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[16px] font-semibold text-fg">{c.name}</h2>
                {c.retiredAt ? <Badge>Retired</Badge> : <Badge tone={on(c.status) ? "good" : "neutral"}>{on(c.status) ? "Live" : c.status.toLowerCase()}</Badge>}
              </div>
              <p className="mt-0.5 text-[12px] text-fg-muted">
                {c.adSets.length} ad set{c.adSets.length === 1 ? "" : "s"} · started {new Date(c.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              </p>
            </div>
            <Stats r={c.results} booking={booking} className="w-[320px]" />
            <Toggle agentId={agentId} level="campaign" metaId={c.metaId} status={c.status} name={c.name} disabled={!!c.retiredAt} />
          </div>
          <ul>
            {c.adSets.map((s) => (
              <AdSetRow key={s.id} agentId={agentId} set={s} booking={booking} retired={!!c.retiredAt} />
            ))}
          </ul>
        </Panel>
      ))}
      {retired.length > 0 && (
        <button onClick={() => setShowRetired(!showRetired)} className="text-[13px] text-fg-muted hover:text-fg">
          {showRetired ? "Hide" : "Show"} {retired.length} retired campaign{retired.length === 1 ? "" : "s"}
        </button>
      )}
    </div>
    </ReadOnly.Provider>
  );
}
