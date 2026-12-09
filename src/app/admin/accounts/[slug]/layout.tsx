import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Eye } from "lucide-react";
import { accountForStaff } from "@/lib/accounts/staff";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { migzReadyFor } from "@/lib/integrations";
import { VERTICAL_LABELS } from "@/lib/verticals";
import { Badge } from "@/components/dashboard/ui";
import { StaffAccountProvider } from "@/components/dashboard/control";
import { AccountTabs } from "@/components/admin/accounts/AccountTabs";

export const dynamic = "force-dynamic";
// "Run review now" and campaign starts run here
export const maxDuration = 300;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return { title: `${(await params).slug} · Accounts · Admin` };
}

// One client's account, run by staff: everything the client used to control, plus what Migz made and what
// it wants to do. Every tab reads the account from the URL; actions run as the client (see control.tsx).
export default async function AccountLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const { slug } = await params;
  const agent = await accountForStaff(slug);
  const [{ count: proposals }, { count: videos }] = await Promise.all([
    supabaseAdmin.from("ad_actions").select("id", { count: "exact", head: true }).eq("agent_id", agent.id).eq("status", "proposed"),
    supabaseAdmin.from("creative_jobs").select("id", { count: "exact", head: true }).eq("agent_id", agent.id).eq("stage", "awaiting_approval"),
  ]);
  const base = `/admin/accounts/${slug}`;
  const connected = migzReadyFor(agent);
  const status = agent.ads_paused ? { tone: "neutral" as const, text: "Ads paused" } : agent.migz_mode === "off" ? { tone: "neutral" as const, text: "Migz off" } : agent.migz_mode === "auto" ? { tone: "good" as const, text: "Migz automatic" } : { tone: "accent" as const, text: "Migz asks first" };

  return (
    <StaffAccountProvider agentId={agent.id}>
      <div className="mx-auto w-full max-w-7xl space-y-5 px-4 pb-16 pt-6 sm:px-8">
        <Link href="/admin/accounts" className="inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
          <ArrowLeft className="size-3.5" /> Accounts
        </Link>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            {agent.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={agent.photo_url} alt="" crossOrigin="anonymous" className="size-14 shrink-0 rounded-2xl object-cover" />
            ) : (
              <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/10 text-xl font-semibold">{agent.full_name.slice(0, 1)}</div>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-3xl font-semibold tracking-tight">{agent.full_name}</h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">
                <span>{agent.vertical ? VERTICAL_LABELS[agent.vertical] : "No business type"}</span>
                <Badge tone={status.tone}>{status.text}</Badge>
                {connected ? <Badge tone="good">Meta connected</Badge> : <Badge tone="bad">Meta not linked</Badge>}
                {!agent.onboarding_completed_at && <Badge tone="accent">Setting up</Badge>}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a href={`/${agent.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-[13px] text-fg-muted hover:bg-white/[0.06] hover:text-fg">
              Booking page <ArrowUpRight className="size-3.5" />
            </a>
            <a href={`/admin/view/${agent.slug}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white/[0.06] px-3 py-2 text-[13px] font-medium text-fg hover:bg-white/[0.1]">
              <Eye className="size-3.5" /> See what they see
            </a>
          </div>
        </header>
        <AccountTabs
          tabs={[
            { href: base, label: "Overview" },
            { href: `${base}/campaigns`, label: "Campaigns" },
            { href: `${base}/creatives`, label: "Creatives" },
            { href: `${base}/approvals`, label: "Approvals", count: (proposals ?? 0) + (videos ?? 0) },
            { href: `${base}/footage`, label: "Footage" },
            { href: `${base}/market`, label: "Market" },
          ]}
        />
        {children}
      </div>
    </StaffAccountProvider>
  );
}
