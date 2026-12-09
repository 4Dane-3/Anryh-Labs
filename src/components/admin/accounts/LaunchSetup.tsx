"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Circle, Loader2, Rocket } from "lucide-react";
import { useControl } from "@/components/dashboard/control";
import { CreativesStep, PlanStep, type Props as WizardProps } from "@/components/dashboard/start/StartWizard";
import { MigzModeStep } from "@/components/dashboard/start/RequirementSteps";
import { Button, Panel, PanelHeader } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

type Step = { key: string; done: boolean; missing: string | null; required: boolean; staff: boolean };

const LABELS: Record<string, string> = {
  business: "Business details",
  meta: "Meta ad account access",
  profile: "Profile",
  address: "Ad address",
  crm: "CRM",
  details: "Offer and details",
  media: "Voice, photos and clips",
  avatar: "Who's on camera",
  slack: "Slack",
  page: "Booking page",
  card: "Card on their Meta ad account",
  funds: "Ad funds",
  plan: "Campaign plan",
  creatives: "Who makes the creatives",
  mode: "How Migz runs",
};

/**
 * Before an account's first campaign: what the client still owes us (read only, they finish it in their
 * portal), the three steps staff do here (plan, creatives, Migz mode), and the launch button.
 */
export function LaunchSetup({
  steps,
  connected,
  plan,
  balanceCents,
  creativeMode,
  creativeCount,
  migzMode,
  slug,
}: {
  steps: Step[];
  connected: boolean;
  plan: WizardProps["plan"];
  balanceCents: number;
  creativeMode: WizardProps["creativeMode"];
  creativeCount: number;
  migzMode: "auto" | "approve" | null;
  slug: string;
}) {
  const act = useControl();
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(steps.find((s) => s.staff && !s.done)?.key ?? null);
  const [launching, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const client = steps.filter((s) => !s.staff);
  const blocking = steps.filter((s) => s.required && !s.done);
  const ready = connected && blocking.length === 0;
  const body: Record<string, React.ReactNode> = {
    plan: <PlanStep plan={plan} balanceCents={balanceCents} onSaved={() => setOpen("creatives")} />,
    creatives: <CreativesStep mode={creativeMode} count={creativeCount} onSaved={() => setOpen("mode")} creativesHref={`/admin/accounts/${slug}/creatives`} />,
    mode: <MigzModeStep current={migzMode} onSaved={() => setOpen(null)} />,
  };

  return (
    <Panel className={cn(ready && "border-brand/40")}>
      <PanelHeader title="Launch their first campaign" description="They finish their part in their portal; you plan the campaign and launch it here." />
      <div className="grid gap-4 p-5 lg:grid-cols-[240px_minmax(0,1fr)]">
        <div>
          <p className="mb-2 font-mono text-[11px] uppercase tracking-wide text-fg-faint">Their part</p>
          <ul className="space-y-1.5">
            {client.map((s) => (
              <li key={s.key} className="flex items-start gap-2 text-[13px]" title={s.missing ?? undefined}>
                {s.done ? <Check className="mt-0.5 size-3.5 shrink-0 text-good" /> : <Circle className={cn("mt-0.5 size-3.5 shrink-0", s.required ? "text-brand" : "text-fg-faint")} />}
                <span className={s.done ? "text-fg-muted" : "text-fg"}>
                  {LABELS[s.key] ?? s.key}
                  {!s.required && !s.done && <span className="text-fg-faint"> · optional</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <p className="font-mono text-[11px] uppercase tracking-wide text-fg-faint">Your part</p>
          {steps
            .filter((s) => s.staff)
            .map((s) => (
              <div key={s.key} className="rounded-xl border border-line">
                <button type="button" onClick={() => setOpen(open === s.key ? null : s.key)} className="flex w-full items-center gap-2.5 px-4 py-3 text-left">
                  {s.done ? <Check className="size-4 text-good" /> : <Circle className="size-4 text-brand" />}
                  <span className="text-sm font-medium text-fg">{LABELS[s.key]}</span>
                  {!s.done && s.missing && <span className="ml-auto truncate text-[12px] text-fg-faint">{s.missing}</span>}
                </button>
                {open === s.key && <div className="border-t border-line p-4">{body[s.key]}</div>}
              </div>
            ))}
          <div className="pt-2">
            {!connected && <p className="mb-2 text-[13px] text-brand">Their Meta ad account isn&apos;t linked yet: accept the partner request first.</p>}
            {connected && blocking.length > 0 && <p className="mb-2 text-[13px] text-fg-muted">Still needed: {blocking.map((s) => LABELS[s.key] ?? s.key).join(", ")}.</p>}
            {error && <p className="mb-2 text-[13px] text-bad">{error}</p>}
            <Button
              variant="primary"
              disabled={!ready || launching}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await act("launchCampaign");
                  if (!res.ok) return setError(res.error);
                  router.refresh();
                })
              }
            >
              {launching ? <Loader2 className="animate-spin" /> : <Rocket />}
              Launch campaign
            </Button>
          </div>
        </div>
      </div>
    </Panel>
  );
}
