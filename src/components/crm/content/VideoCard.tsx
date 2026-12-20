"use client";

import { useState, useTransition } from "react";
import { Download, Loader2, PencilLine, RotateCcw, Trash2 } from "lucide-react";
import { addRule, changeVideo, removeVideo, retryVideo } from "@/app/crm/content/actions";
import { SoundPicker } from "@/components/crm/content/SoundPicker";
import { Badge, Button, inputClass, Panel } from "@/components/dashboard/ui";
import type { ContentRule, ContentSound, ContentVideo } from "@/lib/content/types";
import { cn } from "@/lib/utils";

const STATUS = { planning: "Planning the edit", rendering: "Making the video", done: "Ready", failed: "Didn't work" } as const;

/** One version of a video: watch it, download it, or say what to change. */
export function VideoCard({ video: v, style, rules, sounds }: { video: ContentVideo; style: string; rules: ContentRule[]; sounds: ContentSound[] | null }) {
  const [changing, setChanging] = useState(false);
  const [change, setChange] = useState("");
  const has = (sounds ?? []).filter((s) => v.sounds.includes(s.id)).map((s) => s.id); // the sounds it may use now
  const [picked, setPicked] = useState(has);
  const [addingSound, setAddingSound] = useState(false);
  const soundsChanged = picked.length !== has.length || picked.some((id) => !has.includes(id));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const working = v.status === "planning" || v.status === "rendering";
  const saved = !!v.change && rules.some((r) => r.rule === v.change);

  const run = (f: () => Promise<{ ok: true } | { ok: false; error: string }>, then?: () => void) =>
    start(async () => {
      const r = await f().catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      setError(r.ok ? null : r.error);
      if (r.ok) then?.();
    });

  async function download() {
    if (!v.url) return;
    setError(null);
    try {
      const res = await fetch(v.url);
      if (!res.ok) throw new Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await res.blob());
      link.download = `${v.title.replace(/[^\w -]+/g, "").trim() || "video"}.mp4`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    } catch {
      setError("Couldn't download it. Reload the page and try again.");
    }
  }

  return (
    <Panel className="flex flex-col overflow-hidden">
      <div className="relative aspect-[9/16] max-h-[420px] w-full bg-black/50">
        {v.url ? (
          <video src={`${v.url}#t=0.1`} crossOrigin="anonymous" controls playsInline preload="metadata" className="size-full object-contain" />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-3 px-6 text-center text-[13px] text-fg-muted" role={working ? "status" : undefined}>
            {working && <Loader2 className="size-6 animate-spin text-brand" />}
            <span className={cn("font-medium", v.status === "failed" ? "text-bad" : "text-fg")}>{STATUS[v.status]}</span>
            <span>{v.status === "planning" ? "Listening to what's said and picking the cuts." : v.status === "rendering" ? "Usually a few minutes. Longer videos take longer." : v.error}</span>
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className="line-clamp-2 text-sm font-semibold">{v.title}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={v.status === "done" ? "good" : v.status === "failed" ? "bad" : "accent"}>{STATUS[v.status]}</Badge>
            <Badge>{style}</Badge>
            {v.clips > 1 && <Badge>{v.clips} clips</Badge>}
          </div>
        </div>
        {v.change && (
          <div className="text-[13px] text-fg-muted">
            <span className="text-fg-faint">Changed:</span> {v.change}{" "}
            {saved ? (
              <span className="text-[12px] text-good">Always done now</span>
            ) : (
              <button disabled={pending} onClick={() => run(() => addRule(v.change!.slice(0, 500)))} className="text-[12px] font-medium text-brand hover:underline">
                Always do this
              </button>
            )}
          </div>
        )}
        {v.summary && v.status === "done" && <p className="text-[13px] text-fg-muted">{v.summary}</p>}
        {v.couldnt.length > 0 && v.status === "done" && (
          <div className="rounded-lg bg-white/[0.05] px-3 py-2 text-[12px] text-fg-muted">
            <p className="font-medium text-fg">Couldn&apos;t do</p>
            <ul className="mt-0.5 list-disc pl-4">
              {v.couldnt.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        {changing && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => changeVideo(v.id, change, { sounds: picked }), () => (setChanging(false), setChange("")));
            }}
            className="space-y-2"
          >
            <textarea autoFocus aria-label="What to change" value={change} onChange={(e) => setChange(e.target.value)} rows={3} maxLength={2000} placeholder="Make the captions smaller and cut the last sentence." className={inputClass} />
            {sounds && <SoundPicker sounds={sounds} value={picked} onChange={setPicked} onOpen={setAddingSound} />}
            <div className="flex gap-2">
              <Button type="submit" size="sm" variant="primary" disabled={pending || addingSound || (!change.trim() && !soundsChanged)}>
                {pending && <Loader2 className="animate-spin" />} Make a new version
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setChanging(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
        {error && (
          <p role="alert" className="text-[13px] text-bad">
            {error}
          </p>
        )}
        {!changing && !working && (
          <div className="mt-auto flex items-center gap-2">
            {v.status === "done" ? (
              <>
                <Button size="sm" variant="primary" onClick={download}>
                  <Download /> Download
                </Button>
                <Button size="sm" onClick={() => (setPicked(has), setChanging(true))}>
                  <PencilLine /> Change it
                </Button>
              </>
            ) : (
              <Button size="sm" disabled={pending} onClick={() => run(() => retryVideo(v.id))}>
                <RotateCcw /> Try again
              </Button>
            )}
            <Button size="sm" variant="danger" className="ml-auto px-2" aria-label="Delete this video" disabled={pending} onClick={() => window.confirm("Delete this video? This can't be undone.") && run(() => removeVideo(v.id))}>
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
