import { requireAgent } from "@/lib/auth";
import { isClinic } from "@/lib/verticals";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { EmptyState, PageHeader, Panel } from "@/components/dashboard/ui";
import { FilmStudio, type StudioShot } from "@/components/dashboard/FilmStudio";
import { ensureShots, listClips, type FounderClip } from "@/lib/founder/shots";

export const dynamic = "force-dynamic";
// The first visit writes their shot list (one Sonnet call)
export const maxDuration = 120;

export default async function FilmPage() {
  const agent = await requireAgent();
  const header = <PageHeader title="Film for us" description="A short list of shots to film on your phone. Each one shows what to wear, where to stand and what to say. Upload a take and we'll tell you if it's good to go." />;
  if (!isClinic(agent)) {
    return (
      <>
        {header}
        <Panel>
          <EmptyState title="Nothing to film yet">The founder footage studio is for clinics for now.</EmptyState>
        </Panel>
      </>
    );
  }

  let shots: Awaited<ReturnType<typeof ensureShots>>;
  let clips: FounderClip[];
  try {
    [shots, clips] = await Promise.all([ensureShots(agent), listClips(agent.id)]);
  } catch (e) {
    console.error("film page failed", e);
    return (
      <>
        {header}
        <Panel>
          <EmptyState title="Your shot list isn't ready">Something went wrong loading it. Refresh in a minute, or message us if it keeps happening.</EmptyState>
        </Panel>
      </>
    );
  }

  // Private bucket: short-lived signed URLs to play back their own takes
  const { data: signed } = clips.length ? await supabaseAdmin.storage.from("creatives").createSignedUrls(clips.map((c) => c.storage_path), 3600) : { data: [] };
  const urlByPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  const studio: StudioShot[] = shots.map((s) => ({
    id: s.id,
    position: s.position,
    title: s.title,
    look: s.look,
    framing: s.framing,
    vibe: s.vibe,
    setting: s.setting,
    line: s.line,
    tips: s.tips,
    status: s.status,
    staffNote: s.staff_note,
    clips: clips
      .filter((c) => c.shot_id === s.id)
      .map((c) => ({ id: c.id, status: c.status, staffNote: c.staff_note, createdAt: c.created_at, url: urlByPath.get(c.storage_path) ?? null })),
  }));

  return (
    <>
      {header}
      <FilmStudio shots={studio} />
    </>
  );
}
