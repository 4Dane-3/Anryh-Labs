"use client";

import { useEffect, useRef } from "react";
import { Ear, EarOff, EyeOff, Loader2, Sparkles, X } from "lucide-react";
import type { TipKind } from "@/lib/room/core";
import type { useCoach } from "@/components/room/coach";
import { cn } from "@/lib/utils";

// What the coach suggests, big enough to read at a glance. Only in our page: the client's page never loads this file.

const KIND: Record<TipKind, { label: string; tone: string }> = {
  objection: { label: "Objection", tone: "bg-amber-300 text-neutral-900" },
  question: { label: "Question", tone: "bg-sky-300 text-neutral-900" },
  signal: { label: "Buying signal", tone: "bg-emerald-300 text-neutral-900" },
  tip: { label: "Tip", tone: "bg-neutral-200 text-neutral-900" },
};

export function CoachPanel({ coach, client, on, setOn, onClose, covered, onReveal }: {
  coach: ReturnType<typeof useCoach>;
  client: string;
  on: boolean;
  setOn: (on: boolean) => void;
  onClose: () => void;
  /** Our screen is being shared, so anything here could be seen */
  covered: boolean;
  onReveal: () => void;
}) {
  const { lines, partial, tips, thinking, trouble, help } = coach;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [lines, partial]);
  const [now, ...before] = tips;
  return (
    <aside aria-label="Coach" className="flex max-h-[50dvh] shrink-0 flex-col gap-3 overflow-hidden border-white/10 bg-neutral-900 p-4 max-md:border-t md:max-h-none md:w-96 md:rounded-l-xl md:border">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-emerald-300" />
        <h2 className="text-sm font-semibold">Coach</h2>
        <span className="text-[12px] text-neutral-400">Only you see this</span>
        <button type="button" aria-label="Close the coach" onClick={onClose} className="ml-auto rounded-full p-1 hover:bg-white/10"><X className="size-4" /></button>
      </div>
      {covered ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-6 text-center text-sm text-neutral-300">
          <EyeOff className="size-6 text-neutral-400" />
          <p>Hidden while you share your screen, so {client} can&apos;t see it.</p>
          <button type="button" onClick={onReveal} className="rounded-full bg-neutral-700 px-4 py-2 text-[13px] font-medium hover:bg-neutral-600">Show it anyway</button>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <button type="button" onClick={help} className="flex-1 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-neutral-900 hover:bg-neutral-200">Help me now</button>
            <button type="button" aria-pressed={on} onClick={() => setOn(!on)} className="inline-flex items-center gap-1.5 rounded-full bg-neutral-700 px-4 py-2 text-[13px] font-medium hover:bg-neutral-600">
              {on ? <><EarOff className="size-3.5" /> Stop listening</> : <><Ear className="size-3.5" /> Listen</>}
            </button>
          </div>
          {trouble && <p role="status" className="rounded-lg bg-amber-950 px-3 py-2 text-[13px] text-amber-200">{trouble}</p>}
          <div aria-live="polite" className="min-h-0 shrink space-y-3 overflow-y-auto">
            {now ? (
              <div className="rounded-xl bg-neutral-800 p-4">
                <p className="flex items-center gap-2">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", KIND[now.kind].tone)}>{KIND[now.kind].label}</span>
                  {thinking && <Loader2 aria-label="Thinking" className="size-3.5 animate-spin text-neutral-400" />}
                </p>
                <p className="mt-2.5 text-[18px] font-medium leading-snug text-white">{now.say}</p>
                {now.why && <p className="mt-2 text-[13px] text-neutral-400">{now.why}</p>}
              </div>
            ) : (
              <p className="flex items-center gap-2 rounded-xl border border-dashed border-white/15 p-4 text-[13px] leading-relaxed text-neutral-400">
                {thinking && <Loader2 className="size-3.5 shrink-0 animate-spin" />}
                {on ? `When ${client} asks something or pushes back, what to say shows up here.` : "Press Listen and the coach follows the conversation."}
              </p>
            )}
            {before.slice(0, 4).map((t) => (
              <div key={t.id} className="border-l-2 border-white/10 pl-3 text-[13px] leading-snug text-neutral-400">{t.say}</div>
            ))}
          </div>
          <details open className="mt-auto flex min-h-0 flex-col border-t border-white/10 pt-3 text-[13px] [&::details-content]:min-h-0">
            <summary className="cursor-pointer text-neutral-400">What&apos;s been said</summary>
            <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto leading-relaxed">
              {lines.slice(-60).map((l) => (
                <p key={`${l.at}-${l.who}`} className="text-neutral-200"><span className={l.who === "us" ? "text-neutral-500" : "text-emerald-300"}>{l.who === "us" ? "You" : "Them"}:</span> {l.text}</p>
              ))}
              {(["them", "us"] as const).map((w) => partial[w] && <p key={w} className="text-neutral-500">{w === "us" ? "You" : "Them"}: {partial[w]}…</p>)}
              {!lines.length && !partial.us && !partial.them && <p className="text-neutral-500">Nothing yet.</p>}
              <div ref={end} />
            </div>
          </details>
        </>
      )}
    </aside>
  );
}
