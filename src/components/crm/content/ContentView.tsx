"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Panel } from "@/components/dashboard/ui";
import { Composer } from "@/components/crm/content/Composer";
import { KeysForm } from "@/components/crm/content/KeysForm";
import { Rules } from "@/components/crm/content/Rules";
import { VideoCard } from "@/components/crm/content/VideoCard";
import { BUILT_IN_STYLES, SOUNDS_MIGRATION, type ContentRule, type ContentSound, type ContentStatus, type ContentStyle, type ContentVideo } from "@/lib/content/types";

/** The Content tab: make a video at the top, everything you've made under it. */
export function ContentView({ status, styles, videos, rules, sounds, staff, canManage }: { status: ContentStatus; styles: ContentStyle[]; videos: ContentVideo[]; rules: ContentRule[]; sounds: ContentSound[] | null; staff: boolean; canManage: boolean }) {
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  // While Claude is learning or a video is being made, look again every few seconds
  const working = styles.some((s) => s.status === "learning") || videos.some((v) => v.status === "planning" || v.status === "rendering");
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), 5000);
    return () => clearInterval(t);
  }, [working, router]);

  const shown = showAll ? videos : videos.slice(0, 9);
  return (
    <div className="space-y-6">
      {!status.keys && <KeysForm staff={staff} canManage={canManage} />}
      {!status.renderer && (
        <Panel className="px-5 py-4 text-[13px] text-fg-muted">
          <strong className="font-medium text-fg">Videos can&apos;t be made yet.</strong>{" "}
          {staff ? (
            <>
              The renderer isn&apos;t connected. Host <code className="font-mono text-[12px]">render-worker/</code>, then set <code className="font-mono text-[12px]">RENDER_WORKER_URL</code> and <code className="font-mono text-[12px]">RENDER_WORKER_SECRET</code>. Styles can still be learned.
            </>
          ) : (
            "We're still setting up the video renderer. You can save styles in the meantime."
          )}
        </Panel>
      )}
      {staff && !sounds && (
        <Panel className="px-5 py-4 text-[13px] text-fg-muted">
          To add your own sound effects, run <code className="font-mono text-[12px]">{SOUNDS_MIGRATION}</code> in Supabase.
        </Panel>
      )}
      <Composer styles={styles} sounds={sounds} canMake={status.keys && status.renderer} canLearn={status.keys} />
      {videos.length > 0 && (
        <section aria-label="Your videos" className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Your videos</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((v) => (
              <VideoCard key={v.id} video={v} style={v.styleId ? (styles.find((s) => s.id === v.styleId)?.name ?? "Deleted style") : BUILT_IN_STYLES.find((s) => s.id === v.builtIn)!.name} rules={rules} sounds={sounds} />
            ))}
          </div>
          {videos.length > shown.length && (
            <button onClick={() => setShowAll(true)} className="text-[13px] text-fg-muted hover:text-fg">
              Show all {videos.length}
            </button>
          )}
        </section>
      )}
      <Rules rules={rules} />
    </div>
  );
}
