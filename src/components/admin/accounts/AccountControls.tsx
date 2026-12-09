"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useControl } from "@/components/dashboard/control";
import { Panel, PanelHeader, Switch } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

const MODES = [
  { value: "auto", label: "Automatic", hint: "Migz makes changes itself; spend changes still need its Opus advisor" },
  { value: "approve", label: "Ask first", hint: "Migz proposes; nothing changes until you approve it in Approvals" },
  { value: "off", label: "Off", hint: "Migz doesn't review or change anything" },
] as const;

/** How Migz runs this account, and the account-wide ads switch. */
export function AccountControls({ mode, paused }: { mode: "off" | "approve" | "auto"; paused: boolean }) {
  const act = useControl();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await work();
      if (!r.ok) setError(r.error ?? "That didn't work.");
      router.refresh();
    });

  return (
    <Panel>
      <PanelHeader title="Controls" description="How Migz runs this account. Changes apply right away." />
      <div className="space-y-5 px-5 pb-5 pt-4">
        <div>
          <p className="mb-2 text-[13px] font-medium text-fg">Migz</p>
          <div role="radiogroup" aria-label="How Migz runs this account" className="grid gap-1.5 sm:grid-cols-3">
            {MODES.map((m) => (
              <button
                key={m.value}
                role="radio"
                aria-checked={mode === m.value}
                disabled={pending}
                onClick={() => mode !== m.value && run(() => act("setMigzMode", m.value))}
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60",
                  mode === m.value ? "border-brand/60 bg-brand/[0.12]" : "border-line bg-white/[0.03] hover:bg-white/[0.06]",
                )}
              >
                <span className="block text-[13px] font-medium text-fg">{m.label}</span>
                <span className="mt-0.5 block text-[12px] leading-snug text-fg-muted">{m.hint}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-line bg-white/[0.03] px-4 py-3">
          <div>
            <p className="text-[13px] font-medium text-fg">Ads running</p>
            <p className="text-[12px] text-fg-muted">{paused ? "Every ad set is paused. Turning this on lets the next review start them again." : "Turning this off pauses every ad set in Meta now."}</p>
          </div>
          <Switch checked={!paused} disabled={pending} onChange={(on) => run(() => act("setAdsPaused", !on))} label="Ads running" />
        </div>
        {error && <p className="text-[13px] text-bad">{error}</p>}
      </div>
    </Panel>
  );
}
