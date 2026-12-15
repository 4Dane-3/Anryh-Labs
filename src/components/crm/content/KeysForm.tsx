"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { saveContentKeys } from "@/app/crm/content/actions";
import { Button, inputClass, Label, Panel } from "@/components/dashboard/ui";

/** One-time setup for an agency: its own Claude and ElevenLabs keys. */
export function KeysForm({ staff, canManage }: { staff: boolean; canManage: boolean }) {
  const [elevenlabs, setEleven] = useState("");
  const [anthropic, setAnthropic] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!canManage) return <Panel className="px-5 py-4 text-[13px] text-fg-muted">Ask your agency&apos;s owner to connect the AI keys here. Then you can make videos.</Panel>;
  return (
    <Panel className="px-5 py-4">
      <h2 className="text-sm font-semibold">Connect your AI keys</h2>
      <p className="mt-0.5 max-w-2xl text-[13px] text-fg-muted">
        Claude plans the edits and ElevenLabs writes down what&apos;s said. You do this once, and each company bills you for what you use. Already saved under Settings, Calling? Those are used automatically.
        {staff && " (Anryh Labs' own keys come from ANTHROPIC_API_KEY and ELEVENLABS_API_KEY on the server.)"}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveContentKeys({ elevenlabs, anthropic }).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
            setError(r.ok ? null : r.error);
          });
        }}
        className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
      >
        <div>
          <Label htmlFor="key-claude">
            Claude key (
            <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="underline">
              get one
            </a>
            )
          </Label>
          <input id="key-claude" type="password" autoComplete="off" value={anthropic} onChange={(e) => setAnthropic(e.target.value)} placeholder="sk-ant-…" className={inputClass} />
        </div>
        <div>
          <Label htmlFor="key-eleven">
            ElevenLabs key (
            <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noreferrer" className="underline">
              get one
            </a>
            )
          </Label>
          <input id="key-eleven" type="password" autoComplete="off" value={elevenlabs} onChange={(e) => setEleven(e.target.value)} className={inputClass} />
        </div>
        <Button type="submit" variant="primary" disabled={pending || (!elevenlabs.trim() && !anthropic.trim())}>
          {pending && <Loader2 className="animate-spin" />} Connect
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
