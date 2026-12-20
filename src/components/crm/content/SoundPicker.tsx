"use client";

import { useEffect, useRef, useState, useTransition, type Dispatch, type SetStateAction } from "react";
import { Loader2, PencilLine, Play, Plus, Square, Trash2 } from "lucide-react";
import { addSound, removeSound, updateSound } from "@/app/crm/content/actions";
import { uploadSound } from "@/components/crm/content/upload";
import { Button, inputClass } from "@/components/dashboard/ui";
import { MAX_SOUNDS, soundProblem, type ContentSound } from "@/lib/content/types";
import { cn } from "@/lib/utils";

const iconButton = "grid size-10 shrink-0 place-items-center rounded-lg text-fg-muted hover:bg-white/10 hover:text-fg disabled:opacity-25 sm:size-8";
type Draft = { id: string | null; file: File | null; name: string; useWhen: string }; // id: changing a saved one

/** Their own sound effects, each with a note saying when it should play. Ticked ones may be used in this video. `onOpen` says when one is half added. */
export function SoundPicker({ sounds, value, onChange, onOpen }: { sounds: ContentSound[]; value: string[]; onChange: Dispatch<SetStateAction<string[]>>; onOpen: (open: boolean) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pick = useRef<HTMLInputElement>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => player.current?.pause(), []);
  const open = !!draft;
  useEffect(() => onOpen(open), [open, onOpen]);

  function play(s: ContentSound) {
    player.current?.pause();
    if (playing === s.id || !s.url) return setPlaying(null);
    const audio = new Audio();
    audio.crossOrigin = "anonymous";
    audio.src = s.url;
    const stop = () => player.current === audio && setPlaying(null);
    audio.onended = stop;
    player.current = audio;
    setPlaying(s.id);
    audio.play().catch(stop);
  }

  function choose(file: File | undefined) {
    if (!file) return;
    const problem = soundProblem(file);
    setError(problem);
    if (!problem) setDraft({ id: null, file, name: file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 60), useWhen: "" });
  }

  const run = (f: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await f().catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      setError(r.ok ? null : r.error);
    });

  const save = (d: Draft) =>
    run(async () => {
      if (d.id) {
        const r = await updateSound(d.id, d);
        if (r.ok) setDraft(null);
        return r;
      }
      const up = await uploadSound(d.file!);
      if (!up.ok) return up;
      const r = await addSound({ path: up.path, name: d.name, useWhen: d.useWhen });
      if (!r.ok) return r;
      onChange((ids) => [...ids, r.id]); // a new one is for this video
      setDraft(null);
      return r;
    });

  // Not a <form>: this sits inside the "Change it" form
  const complete = !!draft?.name.trim() && !!draft.useWhen.trim();
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (draft && complete && !pending) save(draft);
  };

  return (
    <div role="group" aria-label="Your sounds" className="@container">
      {sounds.length > 0 && (
        <>
          <p className="text-[13px] font-medium text-fg-muted">Your sounds</p>
          <p className="mb-2 text-[12px] text-fg-faint">Tick the ones to use in this video. Your note decides when each one plays.</p>
          <ul className="space-y-1.5">
            {sounds.map((s) => {
              const on = value.includes(s.id);
              return (
                <li key={s.id} className={cn("flex flex-wrap items-center justify-end gap-x-1 rounded-xl border bg-white/[0.04] py-1.5 pl-3 pr-1.5 @sm:flex-nowrap", on ? "border-brand" : "border-line")}>
                  <label className="flex min-w-0 flex-1 basis-full cursor-pointer items-center gap-3 @sm:basis-0">
                    <input type="checkbox" checked={on} onChange={() => onChange((ids) => (on ? ids.filter((x) => x !== s.id) : [...ids, s.id]))} className="size-4 shrink-0 accent-brand" />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-medium">{s.name}</span>
                      <span className="line-clamp-2 text-[12px] text-fg-muted">{s.useWhen}</span>
                    </span>
                  </label>
                  <button type="button" className={iconButton} disabled={!s.url} onClick={() => play(s)} aria-label={playing === s.id ? `Stop ${s.name}` : `Play ${s.name}`}>
                    {playing === s.id ? <Square className="size-3.5" /> : <Play className="size-4" />}
                  </button>
                  <button type="button" className={iconButton} disabled={pending} onClick={() => (setError(null), setDraft({ id: s.id, file: null, name: s.name, useWhen: s.useWhen }))} aria-label={`Change ${s.name}`}>
                    <PencilLine className="size-4" />
                  </button>
                  <button
                    type="button"
                    className={cn(iconButton, "hover:text-bad")}
                    disabled={pending}
                    onClick={() => {
                      if (!window.confirm(`Delete the sound "${s.name}"? Videos you already made keep it.`)) return;
                      run(async () => {
                        const r = await removeSound(s.id);
                        if (r.ok) onChange((ids) => ids.filter((x) => x !== s.id));
                        return r;
                      });
                    }}
                    aria-label={`Delete ${s.name}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {draft ? (
        <div className="mt-2 space-y-2 rounded-xl border border-line-strong bg-white/[0.04] p-3">
          <input autoFocus aria-label="Name of the sound" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={onEnter} maxLength={60} placeholder="Error buzzer" className={inputClass} />
          <input aria-label="When should it play?" value={draft.useWhen} onChange={(e) => setDraft({ ...draft, useWhen: e.target.value })} onKeyDown={onEnter} maxLength={300} placeholder="When should it play? Like: when I make a mistake on the call" className={inputClass} />
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="primary" disabled={pending || !complete} onClick={() => save(draft)}>
              {pending && <Loader2 className="animate-spin" />} {draft.id ? "Save" : "Add sound"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => (setDraft(null), setError(null))}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        sounds.length < MAX_SOUNDS && (
          <Button type="button" size="sm" variant="ghost" className={cn(sounds.length > 0 && "mt-2")} onClick={() => pick.current?.click()}>
            <Plus /> Add a sound effect {!sounds.length && <span className="text-fg-faint">(optional)</span>}
          </Button>
        )
      )}
      <input ref={pick} type="file" accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4" className="sr-only" tabIndex={-1} aria-label="Choose a sound effect" onChange={(e) => (choose(e.target.files?.[0]), (e.target.value = ""))} />
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
