"use client";

import { useState, useTransition } from "react";
import { saveObjectionPlaybook } from "@/app/crm/settings/actions";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { builtInPlaybook, MAX_PLAYBOOK, PLAYBOOK_MIGRATION } from "@/lib/crm/call-coach-core";

export type PlaybookView = { text: string; ready: boolean; /** Both keys are there, so it runs on calls */ keys: boolean };

/** CRM Settings: how the coach answers objections on calls. Owners change it; everyone can read it. */
export function ObjectionPlaybook({ saved, home, canManage }: { saved: PlaybookView; home: boolean; canManage: boolean }) {
  const builtIn = builtInPlaybook(home);
  const [text, setText] = useState(saved.text);
  const [kept, setKept] = useState(saved.text);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const write = (t: string) => {
    setText(t);
    setNote(null);
  };
  const save = () =>
    start(async () => {
      const r = await saveObjectionPlaybook(text);
      if (!r.ok) return setNote({ ok: false, text: r.error });
      const now = text.trim() || builtIn;
      setText(now);
      setKept(now);
      setNote({ ok: true, text: "Saved. The coach uses it from the next call." });
    });
  return (
    <div className="space-y-3">
      {!saved.keys && <p className="text-[13px] text-fg-muted">{home ? "The coach needs ELEVENLABS_API_KEY and ANTHROPIC_API_KEY on the server." : "To turn the coach on, add your ElevenLabs and Anthropic keys under Calling."}</p>}
      {!saved.ready && canManage && <p className="text-[13px] text-bad">{home ? `Run migration ${PLAYBOOK_MIGRATION} to save changes.` : "Changes can't be saved yet. Ask Anryh Labs to finish the update."} Until then the coach uses the answers below.</p>}
      <Label htmlFor="objection-answers">Your answers</Label>
      <textarea id="objection-answers" rows={16} maxLength={MAX_PLAYBOOK} readOnly={!canManage} value={text} onChange={(e) => write(e.target.value)} className={`${inputClass} h-auto py-3 leading-relaxed`} />
      {canManage && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={pending || !saved.ready || text.trim() === kept.trim()} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </Button>
          {text.trim() !== builtIn && (
            <Button variant="ghost" disabled={pending} onClick={() => write(builtIn)}>
              Go back to the built-in answers
            </Button>
          )}
          {note && (
            <p role={note.ok ? "status" : "alert"} className={`text-[13px] ${note.ok ? "text-good" : "text-bad"}`}>
              {note.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
