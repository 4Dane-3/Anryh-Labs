"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { addRule, removeRule } from "@/app/crm/content/actions";
import { Button, inputClass, Panel } from "@/components/dashboard/ui";
import type { ContentRule } from "@/lib/content/types";

/** Things that should be true of every video. Nothing lands here unless someone adds it. */
export function Rules({ rules }: { rules: ContentRule[] }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<{ ok: true } | { ok: false; error: string }>, then?: () => void) =>
    start(async () => {
      const r = await f().catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      setError(r.ok ? null : r.error);
      if (r.ok) then?.();
    });
  return (
    <Panel className="px-5 py-4">
      <h2 className="text-sm font-semibold">Always do this</h2>
      <p className="mt-0.5 text-[13px] text-fg-muted">Rules for every video you make here.</p>
      {rules.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {rules.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 rounded-lg bg-white/[0.05] px-3 py-2 text-[13px]">
              <span>{r.rule}</span>
              <button disabled={pending} onClick={() => run(() => removeRule(r.id))} aria-label={`Remove the rule: ${r.rule}`} className="rounded p-0.5 text-fg-faint hover:text-bad">
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => addRule(text), () => setText(""));
        }}
        className="mt-3 flex gap-2"
      >
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label="New rule" placeholder="Never use emojis in captions" className={inputClass} />
        <Button type="submit" disabled={pending || !text.trim()}>
          Add
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
    </Panel>
  );
}
