"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Link2, Loader2, RotateCcw, Trash2, Upload, Wand2 } from "lucide-react";
import { addStyle, removeStyle, retryStyle } from "@/app/crm/content/actions";
import { uploadVideo } from "@/components/crm/content/upload";
import { Button, inputClass } from "@/components/dashboard/ui";
import { styleLink, type ContentStyle } from "@/lib/content/types";
import { cn } from "@/lib/utils";

/** Pick a style, or paste a link to a video whose editing you like. */
export function StylePicker({ styles, value, onChange, canLearn }: { styles: ContentStyle[]; value: string | null; onChange: (id: string | null) => void; canLearn: boolean }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const busy = pending || progress !== null;
  const chosen = styles.find((s) => s.id === value);

  const learn = (input: { url?: string; path?: string }) =>
    start(async () => {
      const r = await addStyle(input).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      if (!r.ok) return setError(r.error);
      setUrl("");
      onChange(r.id);
    });

  function fromLink() {
    setError(null);
    const link = styleLink(url);
    if (!link.ok) return setError(link.error);
    learn({ url });
  }

  async function fromFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    setProgress(0);
    const r = await uploadVideo(f, setProgress);
    setProgress(null);
    if (!r.ok) return setError(r.error);
    learn({ path: r.path });
  }

  const run = (f: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await f().catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      setError(r.ok ? null : r.error);
    });

  return (
    <div>
      <p id="content-style" className="mb-1.5 text-[13px] font-medium text-fg-muted">
        Editing style
      </p>
      <div role="radiogroup" aria-labelledby="content-style" className="flex gap-2 overflow-x-auto pb-2">
        <Tile name="Clean" on={value === null} onPick={() => onChange(null)} />
        {styles.map((s) => (
          <Tile key={s.id} name={s.status === "learning" ? "Learning…" : s.status === "failed" ? "Didn't work" : s.name} thumb={s.thumb} status={s.status} on={value === s.id} onPick={() => onChange(s.id)} />
        ))}
      </div>

      <div className="mt-1 text-[13px] text-fg-muted">
        {!chosen && <p>Tight cuts, clear captions, nothing flashy.</p>}
        {chosen?.status === "learning" && <p role="status">Watching the video and writing down how it&apos;s edited. This takes a minute or two.</p>}
        {chosen?.status === "failed" && (
          <p className="text-bad">
            {chosen.error}{" "}
            <button disabled={busy} onClick={() => run(() => retryStyle(chosen.id))} className="ml-1 inline-flex items-center gap-1 font-medium text-fg hover:underline">
              <RotateCcw className="size-3" /> Try again
            </button>
          </p>
        )}
        {chosen?.status === "ready" && (
          <>
            <p>{chosen.summary}</p>
            <p className="mt-1 text-[12px] text-fg-faint">{chosen.tags.join(" · ")}</p>
            {chosen.notCopied.length > 0 && <p className="mt-1 text-[12px] text-fg-faint">Can&apos;t copy: {chosen.notCopied.join("; ")}</p>}
          </>
        )}
        {chosen && chosen.status !== "learning" && (
          <button
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Delete the style "${chosen.name}"? Videos you made with it stay.`)) return;
              run(async () => {
                const r = await removeStyle(chosen.id);
                if (r.ok) onChange(null);
                return r;
              });
            }}
            className="mt-1 inline-flex items-center gap-1 text-[12px] text-fg-faint hover:text-bad"
          >
            <Trash2 className="size-3" /> Delete style
          </button>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          fromLink();
        }}
        className="mt-3 flex flex-wrap items-center gap-2"
      >
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Link to a video whose style you like</span>
          <Link2 className="pointer-events-none absolute left-3 top-2.5 size-4 text-fg-faint" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} disabled={!canLearn || busy} placeholder="Paste a reel link to copy its style" className={cn(inputClass, "pl-9")} inputMode="url" autoComplete="off" />
        </label>
        <Button type="submit" disabled={!canLearn || busy || !url.trim()}>
          {pending ? <Loader2 className="animate-spin" /> : <Wand2 />} Learn it
        </Button>
        <input ref={file} type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" tabIndex={-1} aria-label="Choose an example video" onChange={(e) => (fromFile(e.target.files?.[0]), (e.target.value = ""))} />
        <Button type="button" variant="ghost" disabled={!canLearn || busy} onClick={() => file.current?.click()}>
          <Upload /> {progress !== null ? `${Math.round(progress * 100)}%` : "Upload example"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

function Tile({ name, thumb, status = "ready", on, onPick }: { name: string; thumb?: string | null; status?: ContentStyle["status"]; on: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={cn("relative h-28 w-24 shrink-0 overflow-hidden rounded-xl border text-left transition-colors", on ? "border-brand ring-2 ring-brand/30" : "border-line hover:border-line-strong")}>
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb} alt="" crossOrigin="anonymous" className="absolute inset-0 size-full object-cover" />
      ) : (
        <span className="absolute inset-0 grid place-items-center bg-white/[0.05] pb-6 text-xl font-bold text-fg-muted">{status === "learning" ? <Loader2 className="size-5 animate-spin" /> : status === "failed" ? "!" : "Aa"}</span>
      )}
      <span className="absolute inset-x-0 bottom-0 line-clamp-2 bg-black/65 px-2 py-1.5 text-[11px] font-medium leading-tight text-white">{name}</span>
      {on && (
        <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-brand text-brand-fg">
          <Check className="size-3" />
        </span>
      )}
    </button>
  );
}
