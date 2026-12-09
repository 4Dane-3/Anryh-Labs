"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, RotateCcw, Upload } from "lucide-react";
import { confirmClipUpload, removeClip, startClipUpload } from "@/app/dashboard/film/actions";
import { Badge, Button, Panel } from "@/components/dashboard/ui";
import { uploadToSignedUrl } from "@/lib/dashboard/upload";
import { clipProblem, SHOT_STATUS_LABEL, type ClipStatus, type ShotStatus } from "@/lib/founder/shots-core";
import { cn } from "@/lib/utils";

export type StudioClip = { id: string; status: ClipStatus; staffNote: string | null; createdAt: string; url: string | null };
export type StudioShot = {
  id: string;
  position: number;
  title: string;
  look: string;
  framing: string;
  vibe: string;
  setting: string;
  line: string;
  tips: string[];
  status: ShotStatus;
  staffNote: string | null;
  clips: StudioClip[];
};

const STATUS_TONE: Record<ShotStatus, "neutral" | "accent" | "good" | "bad"> = { todo: "neutral", received: "accent", approved: "good", retake: "bad" };
const CLIP_LABEL: Record<ClipStatus, string> = { received: "Waiting for review", usable: "Approved", retake: "Needs a retake" };
const CLIP_TONE: Record<ClipStatus, "accent" | "good" | "bad"> = { received: "accent", usable: "good", retake: "bad" };

/** A phone or tablet, where `capture` opens the camera. */
const COARSE = "(pointer: coarse)";
function useTouch() {
  return useSyncExternalStore(
    (onChange) => {
      const q = window.matchMedia(COARSE);
      q.addEventListener("change", onChange);
      return () => q.removeEventListener("change", onChange);
    },
    () => window.matchMedia(COARSE).matches,
    () => false,
  );
}

export function FilmStudio({ shots }: { shots: StudioShot[] }) {
  const done = shots.filter((s) => s.status === "approved").length;
  const sent = shots.filter((s) => s.status !== "todo").length;
  return (
    <div className="max-w-3xl space-y-5">
      <Panel className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-fg">
              {done} of {shots.length} approved
            </p>
            <p className="mt-0.5 text-[13px] text-fg-muted">
              {sent} sent so far. Film them in any order, a few at a time is fine.
            </p>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.08] sm:w-48">
            <div className="h-full rounded-full bg-good transition-[width]" style={{ width: `${shots.length ? (done / shots.length) * 100 : 0}%` }} />
          </div>
        </div>
        <ul className="mt-4 grid gap-1.5 text-[13px] text-fg-muted sm:grid-cols-2">
          <li>📱 Hold your phone vertical (9:16)</li>
          <li>🪟 Face a window so the light is on you</li>
          <li>👁️ Phone at eye level, an arm&apos;s length away</li>
          <li>🎬 Do 3 takes, upload the best one (or all three)</li>
        </ul>
      </Panel>
      {shots.map((s) => (
        <ShotCard key={s.id} shot={s} />
      ))}
    </div>
  );
}

function ShotCard({ shot }: { shot: StudioShot }) {
  const router = useRouter();
  const touch = useTouch();
  const [progress, setProgress] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const uploading = progress !== null;

  const send = async (file: File) => {
    setNotice(null);
    const problem = clipProblem(file);
    if (problem) return setNotice({ ok: false, text: problem });
    try {
      setProgress(0);
      const started = await startClipUpload(shot.id, { name: file.name, type: file.type, size: file.size });
      if (!started.ok) throw new Error(started.error);
      await uploadToSignedUrl(started.signedUrl, file, setProgress);
      const saved = await confirmClipUpload(shot.id, { path: started.path, type: file.type, size: file.size });
      if (!saved.ok) throw new Error(saved.error);
      setNotice({ ok: true, text: "Got it. We'll review it and let you know." });
      router.refresh();
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : "Upload failed." });
    } finally {
      setProgress(null);
    }
  };
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void send(file);
  };
  const remove = (id: string) =>
    start(async () => {
      const r = await removeClip(id);
      if (!r.ok) setNotice({ ok: false, text: r.error });
      else router.refresh();
    });

  const recordLabel = shot.clips.length ? (shot.status === "retake" ? "Record a retake" : "Record another take") : "Record";
  const fileButton = "inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl font-semibold transition-[background-color,transform] active:scale-[0.98] [&_svg]:size-5";

  return (
    <Panel className={cn("overflow-hidden", shot.status === "retake" && "border-bad/40")}>
      <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[13px] font-semibold text-fg">{shot.position}</span>
          <div>
            <h2 className="text-base font-semibold text-fg">{shot.title}</h2>
            <p className="text-[13px] text-fg-muted">{shot.framing}</p>
          </div>
        </div>
        <Badge tone={STATUS_TONE[shot.status]}>
          {shot.status === "approved" && <Check className="size-3" />}
          {shot.status === "retake" && <RotateCcw className="size-3" />}
          {SHOT_STATUS_LABEL[shot.status]}
        </Badge>
      </div>

      <div className="space-y-4 px-5 py-4">
        {shot.status === "retake" && shot.staffNote && (
          <div className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px] text-fg">
            <span className="font-semibold text-bad">What to change: </span>
            {shot.staffNote}
          </div>
        )}

        <dl className="grid gap-3 text-[13px] sm:grid-cols-3">
          <div>
            <dt className="text-fg-faint">Wear</dt>
            <dd className="mt-0.5 text-fg">{shot.look}</dd>
          </div>
          <div>
            <dt className="text-fg-faint">Where</dt>
            <dd className="mt-0.5 text-fg">{shot.setting}</dd>
          </div>
          <div>
            <dt className="text-fg-faint">Vibe</dt>
            <dd className="mt-0.5 text-fg">{shot.vibe}</dd>
          </div>
        </dl>

        <div className="rounded-xl border border-line bg-ink-high px-4 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-fg-faint">Say this (in your own words is fine)</p>
          <p className="mt-1 text-[15px] leading-relaxed text-fg">&ldquo;{shot.line}&rdquo;</p>
        </div>

        {shot.tips.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-fg-muted">
            {shot.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <label className={cn(fileButton, "h-12 flex-1 bg-brand px-6 text-[15px] text-brand-fg hover:bg-brand/90 sm:flex-none", uploading && "pointer-events-none opacity-50")}>
            {touch ? <Camera /> : <Upload />}
            {touch ? recordLabel : shot.clips.length ? "Upload another take" : "Upload your take"}
            <input type="file" accept="video/*" capture={touch ? "user" : undefined} className="sr-only" disabled={uploading} onChange={pick} />
          </label>
          {touch && (
            <label className={cn(fileButton, "h-12 border border-line bg-ink-high px-4 text-sm text-fg hover:bg-white/[0.06]", uploading && "pointer-events-none opacity-50")}>
              <Upload />
              From my videos
              <input type="file" accept="video/*" className="sr-only" disabled={uploading} onChange={pick} />
            </label>
          )}
        </div>

        {uploading && (
          <div>
            <div className="h-2 overflow-hidden rounded-full bg-white/[0.08]">
              <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
            </div>
            <p className="mt-1 text-[12px] text-fg-muted">Uploading… {Math.round((progress ?? 0) * 100)}%. Keep this page open.</p>
          </div>
        )}
        {notice && <p className={cn("text-[13px]", notice.ok ? "text-good" : "text-bad")}>{notice.text}</p>}

        {shot.clips.length > 0 && (
          <div className="space-y-2 border-t border-line pt-4">
            <p className="text-[12px] font-medium text-fg-muted">Your takes</p>
            <ul className="grid gap-3 sm:grid-cols-3">
              {shot.clips.map((c) => (
                <li key={c.id} className="space-y-1.5">
                  {c.url ? <video src={c.url} crossOrigin="anonymous" controls playsInline preload="metadata" className="aspect-[9/16] w-full rounded-lg bg-black object-cover" /> : <div className="aspect-[9/16] w-full rounded-lg bg-white/[0.04]" />}
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={CLIP_TONE[c.status]}>{CLIP_LABEL[c.status]}</Badge>
                    {c.status === "received" && (
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => remove(c.id)}>
                        Remove
                      </Button>
                    )}
                  </div>
                  {c.staffNote && <p className="text-[12px] text-fg-muted">{c.staffNote}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}
