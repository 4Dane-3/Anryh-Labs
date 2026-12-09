"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, MessageSquareWarning } from "lucide-react";
import { approveVideosForAccount, requestVideoChangesForAccount } from "@/app/admin/accounts/actions";
import type { ReviewVideo } from "@/lib/migz/video-review";
import { Button, EmptyState, Panel, PanelHeader, inputClass } from "@/components/dashboard/ui";

function VideoCard({ agentId, v }: { agentId: string; v: ReviewVideo }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (work: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await work();
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      router.refresh();
    });
  return (
    <li className="overflow-hidden rounded-2xl border border-line bg-white/[0.03]">
      <div className="aspect-[9/16] max-h-[520px] w-full bg-black/40">
        {v.url ? <video src={v.url} crossOrigin="anonymous" controls playsInline preload="metadata" className="size-full object-contain" /> : <div className="grid size-full place-items-center text-[13px] text-fg-faint">Preview not ready</div>}
      </div>
      <div className="space-y-3 p-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wide text-fg-faint">{v.label}</p>
          <p className="mt-1 text-[14px] font-medium text-fg">{v.headline}</p>
          <p className="mt-1 text-[13px] leading-snug text-fg-muted">{v.primaryText}</p>
          {v.voiceover && <p className="mt-2 border-l-2 border-line pl-2 text-[12px] italic text-fg-muted">“{v.voiceover}”</p>}
        </div>
        {msg ? (
          <p className={msg.ok ? "text-[13px] text-good" : "text-[13px] text-bad"}>{msg.text}</p>
        ) : asking ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => requestVideoChangesForAccount(agentId, v.id, note));
            }}
          >
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What should change? e.g. open on the surgeon, cut the stock footage, slower captions" className={inputClass} autoFocus />
            <div className="flex gap-2">
              <Button size="sm" variant="primary" disabled={pending || note.trim().length < 3}>
                Send back
              </Button>
              <Button size="sm" variant="ghost" type="button" onClick={() => setAsking(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={pending} onClick={() => run(() => approveVideosForAccount(agentId, [v.id]))}>
              <Check /> Approve
            </Button>
            <Button size="sm" disabled={pending} onClick={() => setAsking(true)}>
              <MessageSquareWarning /> Ask for changes
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

/** Videos Migz finished that wait for a yes before they reach Meta. */
export function VideoQueue({ agentId, videos }: { agentId: string; videos: ReviewVideo[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Panel>
      <PanelHeader
        title="Videos waiting"
        description="Nothing goes live until it's approved. Asking for changes has Migz remake it from your note."
        action={
          videos.length > 1 ? (
            <Button size="sm" variant="primary" disabled={pending} onClick={() => start(async () => { await approveVideosForAccount(agentId, videos.map((v) => v.id)); router.refresh(); })}>
              Approve all {videos.length}
            </Button>
          ) : undefined
        }
      />
      {videos.length ? (
        <ul className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((v) => (
            <VideoCard key={v.id} agentId={agentId} v={v} />
          ))}
        </ul>
      ) : (
        <EmptyState title="No videos waiting">New videos from Migz show here for approval when video approval is on.</EmptyState>
      )}
    </Panel>
  );
}
