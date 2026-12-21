"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { coachCall } from "@/app/crm/clients/review-actions";
import { clock, type CallReview } from "@/lib/crm/calls-core";

const heading = "font-mono text-[10px] uppercase tracking-wider text-fg-faint";

/** The coach's look back at a call: how it went, and what could have been done. Open on the newest call. */
export function CallReviewCard({ review, open, caller, client }: { review: CallReview; open: boolean; caller: string; client: string }) {
  if (!review.talked) return null; // voicemail and the like: nothing to coach
  return (
    <details open={open} className="group mt-2.5 rounded-lg border border-line bg-white/[0.02] px-3 py-2">
      <summary className="cursor-pointer list-none">
        <span className="flex items-center justify-between gap-2">
          <span className={heading}>Coach</span>
          <span className="text-[12px] text-fg-muted group-open:hidden">Show coaching</span>
          <span className="hidden text-[12px] text-fg-muted group-open:inline">Hide</span>
        </span>
        <span className="mt-1 block text-[13px] leading-relaxed text-fg">{review.summary}</span>
      </summary>
      {review.better.length > 0 && (
        <div className="mt-3">
          <p className={heading}>What could have been done</p>
          <ol className="mt-1.5 space-y-3">
            {review.better.map((b, i) => (
              <li key={i} className="border-l-2 border-brand/60 pl-3 text-[13px] leading-relaxed">
                <p className="text-fg-muted">
                  <span className="font-mono text-[11px] text-fg-faint">{clock(b.at)}</span> {b.who === 1 ? client : caller}: “{b.quote}”
                </p>
                <p className="mt-1 text-fg-muted">{b.did}</p>
                <p className="mt-1 font-medium text-fg">Try: “{b.say}”</p>
                {b.why && <p className="mt-0.5 text-[12px] text-fg-muted">{b.why}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {review.well.length > 0 && (
        <div className="mt-3">
          <p className={heading}>What went well</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-fg">
            {review.well.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {review.practice && (
        <div className="mt-3">
          <p className={heading}>On your next call</p>
          <p className="mt-1 text-[13px] font-medium leading-relaxed text-fg">{review.practice}</p>
        </div>
      )}
    </details>
  );
}

/** For a call with a transcript and no review yet. */
export function CoachThisCall({ callId }: { callId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ask = () =>
    start(async () => {
      setError(null);
      const r = await coachCall(callId).catch(() => ({ ok: false as const, error: "Couldn't reach the coach. Try again." }));
      if (!r.ok) setError(r.error);
    });
  return (
    <div className="mt-2">
      <button type="button" disabled={pending} onClick={ask} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[12px] text-fg-muted hover:bg-white/[0.06] hover:text-fg disabled:opacity-70">
        {pending && <Loader2 className="size-3 animate-spin" />} {pending ? "Looking back at the call…" : "Coach me on this call"}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-[12px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
