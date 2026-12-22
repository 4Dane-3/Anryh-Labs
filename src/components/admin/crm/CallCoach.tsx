"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Loader2, ShieldQuestion, X } from "lucide-react";
import type { Call } from "@twilio/voice-sdk";
import { useCoach, type Brief } from "@/components/room/coach";
import type { Ears } from "@/components/room/mix";
import { roomApi } from "@/components/room/ui";
import type { TipKind } from "@/lib/room/core";
import { cn } from "@/lib/utils";

// The objection coach, above the call bar while a call is on. It listens to both sides, stays out of the way until they
// push back, then shows what to say and how to handle it. With a call script it also feeds its
// lines from the start, and when we've spoken before it opens by picking up from there.

const API = "/api/crm/call/coach";
const KIND: Record<TipKind, { label: string; tone: string }> = {
  script: { label: "Script", tone: "bg-violet-300 text-neutral-900" },
  objection: { label: "Objection", tone: "bg-amber-300 text-neutral-900" },
  question: { label: "They asked", tone: "bg-sky-300 text-neutral-900" },
  signal: { label: "Book it now", tone: "bg-emerald-300 text-neutral-900" },
  ask: { label: "Ask", tone: "bg-neutral-200 text-neutral-900" },
  tip: { label: "Tip", tone: "bg-neutral-200 text-neutral-900" },
};
const small = "inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-fg-muted hover:bg-white/[0.08] hover:text-fg [&_svg]:size-3.5";

const KEY = "crm-call-coach";
/** On unless you turned it off (remembered in this browser). */
const coachSaved = () => localStorage.getItem(KEY) !== "off";

/** What the coach hears on a phone call: your mic as the call gets it (so nothing while you're muted), and their line. */
const callEars = (call: () => Call | null, pass: string): Ears => ({
  follow(side, set) {
    // Twilio doesn't say when a call's sound arrives or changes, so look twice a second
    const sync = () => {
      const stream = side === "us" ? call()?.getLocalStream() : call()?.getRemoteStream();
      set(stream?.getAudioTracks().filter((t) => t.readyState === "live") ?? []);
    };
    sync();
    const timer = setInterval(sync, 500);
    return () => clearInterval(timer);
  },
  token: () => roomApi<{ token: string }>(API, { op: "listen", pass }),
});
const NO_EARS: Ears = { follow: () => () => {}, token: async () => ({ ok: false, error: "" }) };

/** One per call: give it a new key for each. call must stay the same function for the whole call. */
export function CallCoach({ clientId, live, call }: { clientId: string; live: boolean; call: () => Call | null }) {
  const [id] = useState(() => crypto.randomUUID());
  const [on, setOn] = useState(coachSaved);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // While it's still ringing, so it's ready when they pick up
  useEffect(() => {
    if (!on || brief) return;
    let gone = false;
    void roomApi<{ brief: Brief }>(API, { op: "open", clientId }).then((r) => {
      if (gone) return;
      if (r.ok) setBrief(r.brief);
      setProblem(r.ok ? null : r.error);
    });
    return () => {
      gone = true;
    };
  }, [on, brief, clientId]);

  const ears = useMemo(() => (brief ? callEars(call, brief.pass) : NO_EARS), [brief, call]);
  const coach = useCoach({ id, url: API, ears, brief, on: live && on, opens: !!brief?.script || !!brief?.spoken });
  const { tips, cleared, clear, thinking, help, next } = coach;
  const trouble = problem ?? coach.trouble;
  const tip = cleared ? undefined : tips[0];
  const earlier = (cleared ? tips : tips.slice(1)).filter((t) => t.kind === "objection").slice(0, 5);

  const turn = (next: boolean) => {
    localStorage.setItem(KEY, next ? "on" : "off");
    setProblem(null);
    setOn(next);
  };
  if (!on) {
    return (
      <button type="button" onClick={() => turn(true)} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-ink px-4 text-[13px] text-fg-muted shadow-xl hover:text-fg">
        <ShieldQuestion className="size-4" /> Turn on the objection coach
      </button>
    );
  }
  return (
    <section aria-label="Objection coach, only you see this" className={cn("flex max-h-[60dvh] w-full max-w-xl flex-col overflow-y-auto rounded-2xl border bg-ink p-4 shadow-2xl", tip ? "border-brand/50" : "border-line")}>
      <div aria-live="polite">
        {tip ? (
          <>
            <p className="flex flex-wrap items-center gap-2 text-[12px]">
              <span className={cn("rounded-full px-2 py-0.5 font-semibold", KIND[tip.kind].tone)}>{KIND[tip.kind].label}</span>
              {tip.name && <span className="font-medium text-fg-muted">{tip.name}</span>}
            </p>
            <p className={cn("mt-2 text-balance font-semibold leading-snug text-fg", tip.say.length > 170 ? "text-[16px]" : "text-[19px]")}>{tip.say}</p>
            {tip.why && <p className="mt-1.5 text-[13px] text-fg-muted">{tip.why}</p>}
          </>
        ) : (
          <p className="flex items-center gap-2 text-[13px] text-fg-muted">
            <span className={cn("size-2 shrink-0 rounded-full", live && brief ? "animate-pulse bg-good motion-reduce:animate-none" : "bg-white/25")} />
            {live && brief ? (next ? "Following your script" : "Listening for objections") : trouble ? "The coach isn't listening" : "The coach starts when they pick up"}
          </p>
        )}
        {trouble && <p className="mt-1.5 text-[12px] font-medium text-bad">{trouble}</p>}
      </div>
      <div className="-mx-2 mt-2 flex flex-wrap items-center">
        {live && brief && (
          <button type="button" onClick={help} className={small}>
            {thinking && <Loader2 aria-label="Thinking" className="animate-spin" />} {tip ? "Another way to say it" : "Help me now"}
          </button>
        )}
        {live && next && (
          <button type="button" onClick={next} className={small}>
            <ArrowRight /> Next line
          </button>
        )}
        {tip && !next && (
          <button type="button" onClick={clear} className={small}>
            Done with this
          </button>
        )}
        <button type="button" onClick={() => turn(false)} className={cn(small, "ml-auto")}>
          <X /> Turn off
        </button>
      </div>
      {earlier.length > 0 && (
        <details className="mt-1 border-t border-line pt-2 text-[12px] text-fg-muted">
          <summary className="cursor-pointer">Earlier objections ({earlier.length})</summary>
          <ul className="mt-2 space-y-2">
            {earlier.map((t) => (
              <li key={t.id}>
                {t.name && <span className="font-medium text-fg">{t.name}: </span>}
                {t.say}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
