"use client";

import { useRef, useState, useTransition } from "react";
import { FileText, Upload } from "lucide-react";
import { saveCoachScript } from "@/app/crm/meeting-room/actions";
import { readScript, SCRIPT_FILES } from "@/components/crm/read-script";
import { ask } from "@/components/crm/Dialogs";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { MAX_SCRIPT, SCRIPT_MIGRATION, type Script, type ScriptFor } from "@/lib/room/script";

export type ScriptView = { script: Script | null; ready: boolean };

/** Upload or paste the script the coach feeds you on calls, check how it reads, and change or remove it. */
export function ScriptUpload({ use, saved, home, canEdit }: { use: ScriptFor; saved: ScriptView; home: boolean; canEdit: boolean }) {
  const [kept, setKept] = useState(saved.script);
  const [draft, setDraft] = useState(saved.script);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const calls = use === "phone" ? "phone" : "video";

  const save = async (next: Script | null, done: string) => {
    const r = await saveCoachScript(use, next);
    if (!r.ok) return setNote({ ok: false, text: r.error });
    setKept(next);
    setDraft(next);
    setNote({ ok: true, text: done });
  };
  const upload = (f: File) =>
    start(async () => {
      setNote(null);
      const r = await readScript(f);
      if (!r.ok) return setNote({ ok: false, text: r.error });
      const next = { name: f.name, text: r.text };
      setDraft(next);
      await save(next, "Saved. Check that it reads right below. The coach follows it from your next call.");
    });
  const remove = async () => {
    if (!(await ask({ title: "Remove this script?", body: "The coach goes back to working without one. Your original file isn't touched.", confirm: "Remove" }))) return;
    start(() => save(null, "Removed."));
  };
  const off = pending || !saved.ready;

  return (
    <div className="space-y-3">
      {!saved.ready && canEdit && <p className="text-[13px] text-bad">{home ? `Run migration ${SCRIPT_MIGRATION} to add a script.` : "Scripts can't be saved yet. Ask Anryh Labs to finish the update."}</p>}
      {!draft && !canEdit && <p className="text-[13px] text-fg-muted">No script yet. The agency&apos;s owners can add one.</p>}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={file}
            type="file"
            accept={SCRIPT_FILES}
            className="sr-only"
            tabIndex={-1}
            aria-label={`Script file for ${calls} calls`}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ""; // so the same file can be picked again
              if (f) upload(f);
            }}
          />
          <Button variant={draft ? "secondary" : "primary"} disabled={off} onClick={() => file.current?.click()}>
            <Upload className="size-4" /> {pending ? "One moment…" : draft ? "Upload a different script" : "Upload your script"}
          </Button>
          {!draft && <Button variant="ghost" disabled={off} onClick={() => setDraft({ name: "Pasted script", text: "" })}>Paste it instead</Button>}
          {!draft && <span className="text-[13px] text-fg-muted">PDF, Word or text</span>}
          {kept && <Button variant="ghost" disabled={off} onClick={() => void remove()}>Remove</Button>}
        </div>
      )}
      {draft && (
        <>
          <Label htmlFor={`script-${use}`} className="flex items-center gap-1.5">
            <FileText className="size-3.5" /> {draft.name}
          </Label>
          <textarea
            id={`script-${use}`}
            rows={14}
            maxLength={MAX_SCRIPT}
            readOnly={!canEdit}
            value={draft.text}
            onChange={(e) => {
              setDraft({ ...draft, text: e.target.value });
              setNote(null);
            }}
            placeholder={"X: what you say\nO: what they might say"}
            className={`${inputClass} h-auto py-3 leading-relaxed`}
          />
          {canEdit && (draft.text !== kept?.text || !kept) && (
            <Button variant="primary" disabled={off || !draft.text.trim()} onClick={() => start(() => save({ ...draft, text: draft.text.trim() }, "Saved. The coach follows it from your next call."))}>
              {pending ? "Saving…" : "Save script"}
            </Button>
          )}
        </>
      )}
      {note && <p role={note.ok ? "status" : "alert"} className={`text-[13px] ${note.ok ? "text-good" : "text-bad"}`}>{note.text}</p>}
    </div>
  );
}
