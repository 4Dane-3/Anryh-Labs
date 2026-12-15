"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Film, Loader2, Plus, Sparkles, Upload, X } from "lucide-react";
import { makeVideo } from "@/app/crm/content/actions";
import { StylePicker } from "@/components/crm/content/StylePicker";
import { uploadVideo } from "@/components/crm/content/upload";
import { Button, inputClass, Label, Panel } from "@/components/dashboard/ui";
import { MAX_CLIPS, type ContentStyle } from "@/lib/content/types";
import { cn } from "@/lib/utils";

type Up = { id: string; name: string; preview: string; progress: number; path: string | null; error: string | null };

/** Make a video: drop it in, pick a style, say what you want, go. */
export function Composer({ styles, canMake, canLearn }: { styles: ContentStyle[]; canMake: boolean; canLearn: boolean }) {
  const [video, setVideo] = useState<Up | null>(null);
  const [clips, setClips] = useState<Up[]>([]);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [how, setHow] = useState("");
  const [outcome, setOutcome] = useState("");
  const [over, setOver] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const pick = useRef<HTMLInputElement>(null);
  const pickClips = useRef<HTMLInputElement>(null);

  // Previews are local links to the files; let them go when the page closes
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const all = previews.current;
    return () => all.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  function begin(file: File): Up {
    const preview = URL.createObjectURL(file);
    previews.current.add(preview);
    return { id: crypto.randomUUID(), name: file.name, preview, progress: 0, path: null, error: null };
  }

  function addVideo(file: File | undefined) {
    if (!file) return;
    setSaid(null);
    const up = begin(file);
    setVideo(up);
    const patch = (p: Partial<Up>) => setVideo((v) => (v?.id === up.id ? { ...v, ...p } : v));
    uploadVideo(file, (progress) => patch({ progress })).then((r) => patch(r.ok ? { path: r.path, progress: 1 } : { error: r.error }));
  }

  function addClips(files: File[]) {
    for (const file of files.slice(0, MAX_CLIPS - clips.length)) {
      const up = begin(file);
      setClips((c) => [...c, up]);
      const patch = (p: Partial<Up>) => setClips((c) => c.map((x) => (x.id === up.id ? { ...x, ...p } : x)));
      uploadVideo(file, (progress) => patch({ progress })).then((r) => patch(r.ok ? { path: r.path, progress: 1 } : { error: r.error }));
    }
  }

  const goodClips = clips.filter((c) => !c.error);
  const uploading = (!!video && !video.path && !video.error) || goodClips.some((c) => !c.path);
  const ready = !!video?.path && !uploading && canMake;

  function go() {
    if (!video?.path) return;
    const path = video.path;
    start(async () => {
      const r = await makeVideo({ path, clips: goodClips.map((c) => c.path!), styleId, how, outcome, name: video.name.replace(/\.[^.]+$/, "") }).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      if (!r.ok) return setSaid({ ok: false, text: r.error });
      setVideo(null);
      setClips([]);
      setHow("");
      setOutcome("");
      setSaid({ ok: true, text: "On it. Your video shows up below when it's ready. You can close this page." });
    });
  }

  return (
    <Panel className="grid gap-6 p-5 md:grid-cols-[220px_1fr]">
      <div>
        <input ref={pick} type="file" accept="video/mp4,video/quicktime,video/webm" className="sr-only" tabIndex={-1} aria-label="Choose your video" onChange={(e) => (addVideo(e.target.files?.[0]), (e.target.value = ""))} />
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => (e.preventDefault(), setOver(false), addVideo(e.dataTransfer.files[0]))}
          className={cn("relative mx-auto aspect-[9/16] w-full max-w-[220px] overflow-hidden rounded-2xl border transition-colors", over ? "border-brand bg-brand/10" : "border-dashed border-white/25 bg-white/[0.04]", video && "border-solid")}
        >
          {video ? (
            <>
              <video src={video.preview} muted playsInline controls preload="metadata" className="size-full bg-black object-contain" />
              <button onClick={() => setVideo(null)} aria-label="Remove this video" className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80">
                <X className="size-4" />
              </button>
              {!video.path && (
                <div className="absolute inset-x-2 bottom-2 rounded-lg bg-black/75 px-3 py-2 text-[12px] text-white" role="status">
                  {video.error ?? `Uploading ${Math.round(video.progress * 100)}%`}
                  {!video.error && (
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/20">
                      <div className="h-full bg-brand transition-[width]" style={{ width: `${video.progress * 100}%` }} />
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <button onClick={() => pick.current?.click()} className="flex size-full flex-col items-center justify-center gap-3 px-4 text-center hover:bg-white/[0.04]">
              <span className="grid size-12 place-items-center rounded-2xl bg-brand text-brand-fg">
                <Upload className="size-5" />
              </span>
              <span className="text-sm font-medium">Drop your video here</span>
              <span className="text-[12px] text-fg-muted">or click to choose. MP4, MOV or WebM, up to 500 MB.</span>
            </button>
          )}
        </div>
      </div>

      <div className="min-w-0 space-y-5">
        <StylePicker styles={styles} value={styleId} onChange={setStyleId} canLearn={canLearn} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="content-how">How should it be edited?</Label>
            <textarea id="content-how" value={how} onChange={(e) => setHow(e.target.value)} maxLength={2000} rows={4} placeholder="Cut the part about parking. Bigger captions. Use the second take of the intro." className={cn(inputClass, "resize-y")} />
          </div>
          <div>
            <Label htmlFor="content-outcome">How should it turn out?</Label>
            <textarea id="content-outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={2000} rows={4} placeholder="A calm 30 second reel for patients who are nervous, ending on the free consult." className={cn(inputClass, "resize-y")} />
          </div>
        </div>

        <div>
          <input ref={pickClips} type="file" multiple accept="video/mp4,video/quicktime,video/webm" className="sr-only" tabIndex={-1} aria-label="Choose extra clips" onChange={(e) => (addClips([...(e.target.files ?? [])]), (e.target.value = ""))} />
          <div className="flex flex-wrap items-center gap-2">
            {clips.map((c) => (
              <span key={c.id} className={cn("inline-flex max-w-[220px] items-center gap-2 rounded-lg border border-line bg-white/[0.04] py-1 pl-2.5 pr-1 text-[12px]", c.error && "border-bad/40 text-bad")} title={c.error ?? c.name}>
                <Film className="size-3.5 shrink-0" />
                <span className="truncate">{c.error ?? c.name}</span>
                {!c.path && !c.error && <span className="text-fg-faint">{Math.round(c.progress * 100)}%</span>}
                <button onClick={() => setClips((x) => x.filter((y) => y.id !== c.id))} aria-label={`Remove ${c.name}`} className="rounded p-1 hover:bg-white/10">
                  <X className="size-3" />
                </button>
              </span>
            ))}
            {clips.length < MAX_CLIPS && (
              <Button size="sm" variant="ghost" onClick={() => pickClips.current?.click()}>
                <Plus /> Add clips to cut to <span className="text-fg-faint">(optional)</span>
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <Button variant="primary" onClick={go} disabled={!ready || pending} className="h-11 px-6">
            {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {uploading ? "Uploading…" : "Edit my video"}
          </Button>
          {said && (
            <p role="status" className={cn("text-[13px]", said.ok ? "text-good" : "text-bad")}>
              {said.text}
            </p>
          )}
        </div>
      </div>
    </Panel>
  );
}
