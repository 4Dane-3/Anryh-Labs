import { Badge, Panel, PanelHeader } from "@/components/dashboard/ui";
import type { ProviderHealth as Health, ProviderKey, ProviderState } from "@/lib/providers/health";

// Presentational: renders providerHealth() (src/lib/providers/health.ts). The page that mounts it fetches the
// result on the server and passes it in; `action` is room for a "Check again" button.

const ORDER: ProviderKey[] = ["meta", "higgsfield", "heygen", "renderWorker"];

const STATE: Record<ProviderState, { word: string; tone: "good" | "bad" | "neutral"; className?: string }> = {
  ok: { word: "OK", tone: "good" },
  warn: { word: "Needs attention", tone: "neutral", className: "bg-amber-400/15 text-amber-300" },
  down: { word: "Down", tone: "bad" },
  off: { word: "Not set up", tone: "neutral" },
};

const DOT: Record<ProviderState, string> = { ok: "bg-good", warn: "bg-amber-400", down: "bg-bad", off: "bg-white/20" };

export function ProviderHealth({ health, action }: { health: Health; action?: React.ReactNode }) {
  const rows = ORDER.map((key) => ({ key, ...health.providers[key] }));
  const problems = rows.filter((r) => r.state === "down" || r.state === "warn").length;
  const checked = new Date(health.checkedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return (
    <Panel>
      <PanelHeader
        title="Providers"
        description={`${problems ? `${problems} need${problems === 1 ? "s" : ""} attention` : "Everything Migz depends on is answering"} · checked ${checked}`}
        action={action}
      />
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const s = STATE[r.state];
          return (
            <li key={r.key} className="flex items-start gap-3 px-5 py-3">
              <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[r.state]}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-fg">{r.label}</p>
                <p className="text-[13px] text-fg-muted">{r.detail}</p>
              </div>
              <Badge tone={s.tone} className={s.className}>
                {s.word}
              </Badge>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
