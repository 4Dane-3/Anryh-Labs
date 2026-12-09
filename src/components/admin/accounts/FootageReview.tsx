"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Check, Film, RotateCcw } from "lucide-react";
import { getFootage, makeFounderVideo, reviewClip, type Footage, type ReviewClip } from "@/app/admin/accounts/footage-actions";
import { Badge, Button, inputClass, Panel, PanelHeader } from "@/components/dashboard/ui";
import { SHOT_STATUS_LABEL, type ClipStatus, type ShotStatus } from "@/lib/founder/shots-core";
import { cn } from "@/lib/utils";

// Staff review of a client's founder footage, self-contained: mount it anywhere with the client's agent id.
// Loads through footage-actions.ts (staff only).

const SHOT_TONE: Record<ShotStatus, "neutral" | "accent" | "good" | "bad"> = { todo: "neutral", received: "accent", approved: "good", retake: "bad" };
const CLIP_TONE: Record<ClipStatus, "accent" | "good" | "bad"> = { received: "accent", usable: "good", retake: "bad" };
const CLIP_LABEL: Record<ClipStatus, string> = { received: "New", usable: "Usable", retake: "Retake" };
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;

export function FootageReview({ agentId }: { agentId: string }) {
  const [footage, setFootage] = useState<Footage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [pick, setPick] = useState<string>("");
  const [busy, start] = useTransition();

  const apply = useCallback((r: Awaited<ReturnType<typeof getFootage>>) => {
    if (r.ok) {
      setFootage(r.footage);
      setError(null);
    } else setError(r.error);
  }, []);
  const load = useCallback(() => getFootage(agentId).then(apply), [agentId, apply]);
  useEffect(() => {
    let live = true;
    getFootage(agentId).then((r) => live && apply(r));
    return () => {
      live = false;
    };
  }, [agentId, apply]);

  const usable = (footage?.shots ?? []).flatMap((s) => s.clips.filter((c) => c.status === "usable").map((c) => ({ ...c, shot: `${s.position}. ${s.title}` })));
  const chosen = usable.find((c) => c.id === pick) ?? usable.find((c) => c.path === footage?.filmPath) ?? usable[0];

  const make = () => {
    if (!chosen) return;
    if (!window.confirm(`Make a founder video from "${chosen.shot}"? This starts a real video generation for this client.`)) return;
    start(async () => {
      const r = await makeFounderVideo(agentId, chosen.id);
      setNotice(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });
  };

  const newCount = (footage?.shots ?? []).reduce((n, s) => n + s.clips.filter((c) => c.status === "received").length, 0);

  return (
    <Panel>
      <PanelHeader
        title="Founder footage"
        description={footage ? `${footage.shots.filter((s) => s.status === "approved").length} of ${footage.shots.length} shots approved${newCount ? ` · ${newCount} new to review` : ""}` : "Clips the client filmed for their shot list."}
        action={
          usable.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {usable.length > 1 && (
                <select aria-label="Clip for the video" className={cn(inputClass, "h-8 w-auto py-0 text-[13px]")} value={chosen?.id ?? ""} onChange={(e) => setPick(e.target.value)}>
                  {usable.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.shot}
                    </option>
                  ))}
                </select>
              )}
              <Button variant="primary" size="sm" disabled={busy} onClick={make}>
                <Film />
                Make founder video
              </Button>
            </div>
          ) : undefined
        }
      />
      <div className="space-y-5 p-5">
        {error && <p className="text-[13px] text-bad">{error}</p>}
        {notice && <p className={cn("text-[13px]", notice.ok ? "text-good" : "text-bad")}>{notice.text}</p>}
        {!footage && !error && <p className="text-[13px] text-fg-muted">Loading…</p>}
        {footage && !footage.shots.length && <p className="text-[13px] text-fg-muted">{footage.clinic ? "No shot list yet." : "The founder footage studio is for clinics."}</p>}
        {footage?.shots.map((s) => (
          <div key={s.id} className="space-y-3 border-b border-line pb-5 last:border-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-fg">
                  {s.position}. {s.title} <span className="font-normal text-fg-muted">· {s.framing}</span>
                </p>
                <p className="mt-0.5 text-[12px] text-fg-muted">
                  {s.look} · {s.setting}
                </p>
                <p className="mt-1 text-[13px] italic text-fg-muted">&ldquo;{s.line}&rdquo;</p>
              </div>
              <Badge tone={SHOT_TONE[s.status]}>{SHOT_STATUS_LABEL[s.status]}</Badge>
            </div>
            {s.clips.length === 0 ? (
              <p className="text-[12px] text-fg-faint">Nothing uploaded yet.</p>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {s.clips.map((c) => (
                  <ClipCard key={c.id} clip={c} inUse={c.path === footage.filmPath} onSaved={load} />
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function ClipCard({ clip, inUse, onSaved }: { clip: ReviewClip; inUse: boolean; onSaved: () => Promise<void> }) {
  const [note, setNote] = useState(clip.staffNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = (status: "usable" | "retake") =>
    start(async () => {
      const r = await reviewClip(clip.id, status, note);
      if (!r.ok) return setError(r.error);
      setError(null);
      await onSaved();
    });
  return (
    <li className="space-y-2">
      {clip.url ? <video src={clip.url} crossOrigin="anonymous" controls playsInline preload="metadata" className="aspect-[9/16] max-h-80 w-full rounded-lg bg-black object-contain" /> : <div className="aspect-[9/16] max-h-80 w-full rounded-lg bg-white/[0.04]" />}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-fg-faint">
        <Badge tone={CLIP_TONE[clip.status]}>{CLIP_LABEL[clip.status]}</Badge>
        {inUse && <Badge tone="good">Presenter recording</Badge>}
        <span>
          {new Date(clip.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {mb(clip.size)}
        </span>
      </div>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Note for the client (needed for a retake)" className={cn(inputClass, "resize-none text-[13px]")} />
      <div className="flex gap-2">
        <Button size="sm" variant={clip.status === "usable" ? "primary" : "secondary"} disabled={busy} onClick={() => save("usable")}>
          <Check />
          Usable
        </Button>
        <Button size="sm" variant={clip.status === "retake" ? "danger" : "secondary"} disabled={busy} onClick={() => save("retake")}>
          <RotateCcw />
          Retake
        </Button>
      </div>
      {error && <p className="text-[12px] text-bad">{error}</p>}
    </li>
  );
}
