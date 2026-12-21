"use client";

import { useRouter } from "next/navigation";
import { Check, Loader2, Mic, TriangleAlert, Undo2 } from "lucide-react";
import { undoDelete } from "@/app/admin/crm/actions";
import { applyCard } from "@/app/crm/ask/actions";
import { setCard, type CardState } from "@/components/crm/ask/chat";
import { Button } from "@/components/dashboard/ui";
import type { Proposal } from "@/lib/crm/ask/core";
import { cn } from "@/lib/utils";

const OFFLINE = "Couldn't reach the server. Check whether it went through before trying again.";

/** A change Migz got ready: exactly what it touches, and the button that does it. */
export function ChangeCard({ chatKey, msgId, card, state, heard }: { chatKey: string; msgId: string; card: Proposal; state: CardState; heard?: string }) {
  const router = useRouter();
  const set = (s: CardState) => setCard(chatKey, msgId, card.id, s);

  async function go() {
    if (state.step !== "ready" && state.step !== "failed") return;
    set({ step: "working" });
    const r = await applyCard({ change: card.change, ids: card.items.map((i) => i.id) }).catch(() => ({ ok: false as const, error: OFFLINE }));
    set(r.ok ? { step: "done", message: r.message, trashId: r.trashId } : { step: "failed", message: r.error });
    if (r.ok) router.refresh();
  }
  async function undo() {
    const { trashId, message } = state;
    if (!trashId) return;
    set({ step: "working" });
    const r = await undoDelete(trashId).catch(() => ({ ok: false as const, error: OFFLINE }));
    set(r.ok ? { step: "undone", message: `Put back ${r.restored} ${r.restored === 1 ? "client" : "clients"}.` } : { step: "done", message: `${message ?? ""} ${r.error}`.trim() });
    if (r.ok) router.refresh();
  }

  const open = state.step === "ready" || state.step === "working" || state.step === "failed";
  return (
    <section aria-label={card.title} className={cn("rounded-2xl border bg-white/[0.04] p-4", open ? (card.danger ? "border-bad/40" : "border-brand/40") : "border-line")}>
      <h3 className="text-sm font-semibold">{card.title}</h3>
      {heard && open && (
        <p className="mt-1 flex items-start gap-1.5 text-[12px] text-fg-muted">
          <Mic className="mt-0.5 size-3 shrink-0" />
          <span className="min-w-0 break-words">I heard: “{heard}”</span>
        </p>
      )}
      {card.lines.map((l, i) => (
        <p key={i} className="mt-1.5 whitespace-pre-wrap break-words text-[13px] text-fg-muted">
          {l}
        </p>
      ))}
      {card.items.length > 0 && (
        <ul tabIndex={card.items.length > 6 ? 0 : undefined} aria-label={`What this touches (${card.items.length})`} className="mt-3 max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-black/10">
          {card.items.map((i) => (
            <li key={i.id} className="px-3 py-2">
              <p className="break-words text-[13px] font-medium">{i.label}</p>
              {i.detail && <p className="break-words text-[12px] text-fg-muted">{i.detail}</p>}
            </li>
          ))}
        </ul>
      )}
      {card.warning && open && (
        <p className={cn("mt-3 flex items-start gap-1.5 text-[12px]", card.danger ? "text-bad" : "text-fg-muted")}>
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {card.warning}
        </p>
      )}
      <div role="status">
        {state.step === "failed" && <p className="mt-3 text-[13px] text-bad">{state.message}</p>}
        {(state.step === "done" || state.step === "undone") && (
          <p className="mt-3 flex items-start gap-1.5 text-[13px] text-good">
            <Check className="mt-0.5 size-3.5 shrink-0" /> {state.message}
          </p>
        )}
        {state.step === "dismissed" && <p className="mt-3 text-[13px] text-fg-muted">Not done. Nothing changed.</p>}
      </div>
      {open && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant={card.danger ? "danger" : "primary"} className={card.danger ? "border border-bad/40 bg-bad/15 hover:bg-bad/25" : undefined} disabled={state.step === "working"} onClick={go}>
            {state.step === "working" && <Loader2 className="animate-spin" />}
            {state.step === "failed" ? "Try again" : card.button}
          </Button>
          <Button variant="ghost" disabled={state.step === "working"} onClick={() => set({ step: "dismissed" })}>
            Don&apos;t do it
          </Button>
        </div>
      )}
      {state.step === "done" && state.trashId && (
        <Button size="sm" className="mt-3" onClick={undo}>
          <Undo2 /> Undo
        </Button>
      )}
    </section>
  );
}
