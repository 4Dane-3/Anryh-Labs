"use client";

import { useEffect, useRef, useState } from "react";
import { EyeOff, Loader2, ArrowRight, MessageSquareText, ScrollText, X } from "lucide-react";
import { STAGES, type Stage, type TipKind } from "@/lib/room/core";
import type { useCoach } from "@/components/room/coach";
import { cn } from "@/lib/utils";

// What the coach suggests. Only in our page: the client's page never loads this file.

type Coach = ReturnType<typeof useCoach>;
const KIND: Record<TipKind, { label: string; tone: string }> = {
  script: { label: "Script", tone: "bg-violet-300 text-neutral-900" },
  ask: { label: "Ask", tone: "bg-white text-neutral-900" },
  objection: { label: "Objection", tone: "bg-amber-300 text-neutral-900" },
  question: { label: "Answer", tone: "bg-sky-300 text-neutral-900" },
  signal: { label: "Buying signal", tone: "bg-emerald-300 text-neutral-900" },
  tip: { label: "Tip", tone: "bg-neutral-200 text-neutral-900" },
};
const small = "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-white/85 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white [&_svg]:size-3.5";

/** The line to say, see-through at the top middle of the screen, so reading it looks like looking at the camera. */
export function CoachBar({ coach, client, on, setOn, log, setLog, onClose, covered, onReveal }: {
  coach: Coach;
  client: string;
  on: boolean;
  setOn: (on: boolean) => void;
  log: boolean;
  setLog: (open: boolean) => void;
  onClose: () => void;
  /** Our screen is being shared, so anything here could be seen */
  covered: boolean;
  onReveal: () => void;
}) {
  const { tips, thinking, trouble, help, next, picked, pick, tell } = coach;
  const [typing, setTyping] = useState(false);
  const [note, setNote] = useState("");
  const tip = tips[0];
  if (covered) {
    return (
      <button type="button" onClick={onReveal} className="pointer-events-auto mx-auto flex items-center gap-2 rounded-full bg-neutral-950/60 px-4 py-2 text-[13px] text-white/85 hover:bg-neutral-950/80">
        <EyeOff className="size-3.5" /> Hidden while you share your screen. Show anyway
      </button>
    );
  }
  return (
    <section aria-label="Coach, only you see this" className="pointer-events-auto mx-auto w-full max-w-2xl rounded-2xl bg-neutral-950/45 px-5 pb-2 pt-3 text-center text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.9)]">
      <div aria-live="polite">
        <p className={cn("text-balance font-semibold leading-snug", tip && tip.say.length > 170 ? "text-[17px]" : "text-[21px]")}>{tip ? tip.say : on ? (thinking ? "One moment…" : `Listening. What to say to ${client} shows up here.`) : "The coach isn't listening."}</p>
        {tip?.why && <p className="mt-1 text-[13px] text-white/80">{tip.why}</p>}
        {trouble && <p role="status" className="mt-1 text-[13px] font-medium text-amber-300">{trouble}</p>}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-1">
        {tip && <span className={cn("mr-1 rounded-full px-2 py-0.5 text-[11px] font-semibold [text-shadow:none]", KIND[tip.kind].tone)}>{KIND[tip.kind].label}</span>}
        <select
          aria-label="Where the call is"
          value={picked ?? ""}
          onChange={(e) => pick((e.target.value || null) as Stage | null)}
          className="rounded-full bg-transparent px-2 py-1 text-[12px] font-medium text-white/85 hover:bg-white/15 [&_option]:bg-neutral-900"
        >
          <option value="">{tip?.stage ? `${STAGES[tip.stage]} (auto)` : "Auto"}</option>
          {(Object.keys(STAGES) as Stage[]).map((s) => <option key={s} value={s}>Stay in: {STAGES[s]}</option>)}
        </select>
        {next && <button type="button" onClick={next} className={small}><ArrowRight /> Next line</button>}
        <button type="button" onClick={help} className={small}>{thinking && <Loader2 aria-label="Thinking" className="animate-spin" />} Help me now</button>
        <button type="button" aria-expanded={typing} onClick={() => setTyping(!typing)} className={small}><MessageSquareText /> Tell the coach</button>
        <button type="button" aria-expanded={log} onClick={() => setLog(!log)} className={small}><ScrollText /> Transcript</button>
        <button type="button" onClick={() => setOn(!on)} className={small}>{on ? "Stop listening" : "Listen"}</button>
        <button type="button" aria-label="Hide the coach" title="Hide the coach" onClick={onClose} className={small}><X /></button>
      </div>
      {typing && (
        <form
          className="mt-1.5 flex gap-2 pb-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!note.trim()) return;
            tell(note);
            setNote("");
            setTyping(false);
          }}
        >
          <input autoFocus aria-label="Tell the coach" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Like: stay on their no-show problem, don't pitch yet" className="min-w-0 flex-1 rounded-full bg-neutral-950/70 px-4 py-2 text-[14px] text-white placeholder:text-white/60 focus-visible:outline-2 focus-visible:outline-white" />
          <button type="submit" className="rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-neutral-900 hover:bg-neutral-200">Send</button>
        </form>
      )}
    </section>
  );
}

/** Everything that's been said and suggested, at the side for when you want to look back. */
export function CoachLog({ coach, onClose }: { coach: Coach; onClose: () => void }) {
  const { talk, tips, notes } = coach;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [talk]);
  return (
    <aside aria-label="Transcript" className="flex max-h-[45dvh] shrink-0 flex-col gap-3 overflow-hidden border-white/10 bg-neutral-900 p-4 text-[13px] max-md:border-t md:max-h-none md:w-80 md:rounded-l-xl md:border">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold">Transcript</h2>
        <span className="text-[12px] text-neutral-400">Only you see this</span>
        <button type="button" aria-label="Close the transcript" onClick={onClose} className="ml-auto rounded-full p-1 hover:bg-white/10"><X className="size-4" /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto leading-relaxed">
        {talk.slice(-100).map((l) => (
          <p key={`${l.at}-${l.who}`} className="text-neutral-200"><span className={l.who === "us" ? "text-neutral-400" : "text-emerald-300"}>{l.who === "us" ? "You" : "Them"}:</span> {l.text}</p>
        ))}
        {!talk.length && <p className="text-neutral-400">Nothing yet.</p>}
        <div ref={end} />
      </div>
      {(tips.length > 1 || notes.length > 0) && (
        <details className="max-h-40 shrink-0 overflow-y-auto border-t border-white/10 pt-3">
          <summary className="cursor-pointer text-neutral-400">Earlier suggestions</summary>
          <div className="mt-2 space-y-2 leading-snug text-neutral-300">
            {notes.map((n, i) => <p key={`n${i}`}><span className="text-neutral-400">You told the coach:</span> {n}</p>)}
            {tips.slice(1).map((t) => <p key={t.id}>{t.say}</p>)}
          </div>
        </details>
      )}
    </aside>
  );
}
