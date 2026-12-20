"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Film, Loader2, Plus, Sparkles, Upload, X } from "lucide-react";
import { makeVideo } from "@/app/crm/content/actions";
import { ClipList, type Up } from "@/components/crm/content/ClipList";
import { SoundPicker } from "@/components/crm/content/SoundPicker";
import { StylePicker } from "@/components/crm/content/StylePicker";
import { uploadVideo } from "@/components/crm/content/upload";
import { Button, inputClass, Label, Panel } from "@/components/dashboard/ui";
import { MAX_CLIPS, MAX_CUTAWAYS, moved, type ContentSound, type ContentStyle } from "@/lib/content/types";
import { cn } from "@/lib/utils";

/** Make a video: add the clips in order, pick a style, say what you want, pick your sounds, go. */
export function Composer({ styles, sounds, canMake, canLearn }: { styles: ContentStyle[]; sounds: ContentSound[] | null; canMake: boolean; canLearn: boolean }) {
  const [clips, setClips] = useState<Up[]>([]); // in the order they play
  const [watching, setWatching] = useState<string | null>(null);
  const [cutaways, setCutaways] = useState<Up[]>([]);
  const [picked, setPicked] = useState<string[]>([]); // their own sounds, for this video
  const [addingSound, setAddingSound] = useState(false);
  const [style, setStyle] = useState("natural");
  const [how, setHow] = useState("");
  const [outcome, setOutcome] = useState("");
  const [over, setOver] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const pick = useRef<HTMLInputElement>(null);
  const pickCutaways = useRef<HTMLInputElement>(null);

  // Previews are local links to the files; let them go when the page closes
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const all = previews.current;
    return () => all.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  function begin(file: File): Up {
    const preview = URL.createObjectURL(file);
    previews.current.add(preview);
    return { id: crypto.randomUUID(), name: file.name, preview, progress: 0, step: "uploading", path: null, error: null };
  }

  // New files go on the end, in the order they were picked
  function add(files: File[], to: typeof setClips, room: number) {
    setSaid(files.length > room ? { ok: false, text: `Only the first ${room} of those fit.` } : null);
    for (const file of files.slice(0, room)) {
      const up = begin(file);
      to((c) => [...c, up]);
      const patch = (p: Partial<Up>) => to((c) => c.map((x) => (x.id === up.id ? { ...x, ...p } : x)));
      uploadVideo(file, (progress, step) => patch({ progress, step })).then((r) => patch(r.ok ? { path: r.path, progress: 1 } : { error: r.error }));
    }
  }
  const addClips = (files: File[]) => add(files, setClips, MAX_CLIPS - clips.length);

  const shown = clips.find((c) => c.id === watching) ?? clips[0];
  const goodCutaways = cutaways.filter((c) => !c.error);
  const uploading = [...clips, ...goodCutaways].some((c) => !c.path && !c.error);
  // A clip that didn't upload has to be removed first, so the video never quietly skips one
  const ready = clips.length > 0 && clips.every((c) => c.path) && !uploading && !addingSound && canMake;

  function go() {
    if (!ready) return;
    start(async () => {
      const r = await makeVideo({ clips: clips.map((c) => c.path!), cutaways: goodCutaways.map((c) => c.path!), sounds: picked, style, how, outcome, name: clips[0].name.replace(/\.[^.]+$/, "") }).catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      if (!r.ok) return setSaid({ ok: false, text: r.error });
      setClips([]);
      setCutaways([]);
      setPicked([]);
      setHow("");
      setOutcome("");
      setSaid({ ok: true, text: "On it. Your video shows up below when it's ready. You can close this page." });
    });
  }

  return (
    <Panel className="grid gap-6 p-5 md:grid-cols-[220px_1fr]">
      <div>
        <input ref={pick} type="file" multiple accept="video/mp4,video/quicktime,video/webm" className="sr-only" tabIndex={-1} aria-label="Choose your clips" onChange={(e) => (addClips([...(e.target.files ?? [])]), (e.target.value = ""))} />
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => (e.preventDefault(), setOver(false), addClips([...e.dataTransfer.files]))}
          className={cn("relative mx-auto aspect-[9/16] w-full max-w-[220px] overflow-hidden rounded-2xl border transition-colors", over ? "border-brand bg-brand/10" : "border-dashed border-white/25 bg-white/[0.04]", shown && "border-solid")}
        >
          {shown ? (
            <>
              <video key={shown.id} src={shown.preview} muted playsInline controls preload="metadata" className="size-full bg-black object-contain" />
              {clips.length > 1 && <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-medium text-white">Clip {clips.indexOf(shown) + 1}</span>}
            </>
          ) : (
            <button onClick={() => pick.current?.click()} className="flex size-full flex-col items-center justify-center gap-3 px-4 text-center hover:bg-white/[0.04]">
              <span className="grid size-12 place-items-center rounded-2xl bg-brand text-brand-fg">
                <Upload className="size-5" />
              </span>
              <span className="text-sm font-medium">Drop your clips here</span>
              <span className="text-[12px] text-fg-muted">or click to choose one or more. MP4, MOV or WebM, up to 500 MB each. Big ones are made smaller first.</span>
            </button>
          )}
        </div>
      </div>

      <div className="min-w-0 space-y-5">
        {clips.length > 0 && (
          <div>
            <p className="text-[13px] font-medium text-fg-muted">Your clips</p>
            <p className="mb-2 text-[12px] text-fg-faint">They play in this order, from the top down.</p>
            <ClipList clips={clips} selected={clips.length > 1 ? shown.id : null} onSelect={setWatching} onMove={(i, by) => setClips((c) => moved(c, i, by))} onRemove={(id) => setClips((c) => c.filter((x) => x.id !== id))} />
            {clips.length < MAX_CLIPS && (
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => pick.current?.click()}>
                <Plus /> Add another clip
              </Button>
            )}
          </div>
        )}
        <StylePicker styles={styles} value={style} onChange={setStyle} canLearn={canLearn} />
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

        {sounds && <SoundPicker sounds={sounds} value={picked} onChange={setPicked} onOpen={setAddingSound} />}

        <div>
          <input ref={pickCutaways} type="file" multiple accept="video/mp4,video/quicktime,video/webm" className="sr-only" tabIndex={-1} aria-label="Choose footage to show while you talk" onChange={(e) => (add([...(e.target.files ?? [])], setCutaways, MAX_CUTAWAYS - cutaways.length), (e.target.value = ""))} />
          <div className="flex flex-wrap items-center gap-2">
            {cutaways.map((c) => (
              <span key={c.id} className={cn("inline-flex max-w-[220px] items-center gap-2 rounded-lg border border-line bg-white/[0.04] py-1 pl-2.5 pr-1 text-[12px]", c.error && "border-bad/40 text-bad")} title={c.error ?? c.name}>
                <Film className="size-3.5 shrink-0" />
                <span className="truncate">{c.error ?? c.name}</span>
                {!c.path && !c.error && <span className="text-fg-faint">{Math.round(c.progress * 100)}%</span>}
                <button onClick={() => setCutaways((x) => x.filter((y) => y.id !== c.id))} aria-label={`Remove ${c.name}`} className="rounded p-1 hover:bg-white/10">
                  <X className="size-3" />
                </button>
              </span>
            ))}
            {cutaways.length < MAX_CUTAWAYS && (
              <Button size="sm" variant="ghost" onClick={() => pickCutaways.current?.click()}>
                <Plus /> Show other footage while you talk <span className="text-fg-faint">(optional)</span>
              </Button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <Button variant="primary" onClick={go} disabled={!ready || pending} className="h-11 px-6">
            {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {uploading ? "Getting your clips ready…" : addingSound ? "Finish your sound first" : "Edit my video"}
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
