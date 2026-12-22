import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { PageHead } from "@/components/admin/AdminShell";
import { NeedsMigration } from "@/components/admin/crm/NeedsMigration";
import { MeetingRoomView } from "@/components/crm/MeetingRoomView";
import { need, requireCrm } from "@/lib/crm/agency";
import { getClientOptions, getMeetingsBetween, getSettings } from "@/lib/crm/data";
import { appUrl } from "@/lib/crm/email";
import { CRM_PAGE } from "@/lib/crm/page-frame";
import { RECORDINGS_MIGRATION, usesRoom } from "@/lib/room/core";
import { getCoachPlan } from "@/lib/room/coach";
import { getScript } from "@/lib/room/script-data";
import { getRecordings, roomReady } from "@/lib/room/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meeting Room · CRM" };

// Video calls in one place: start one now, open the ones coming up, and watch the recordings.
export default async function MeetingRoomPage() {
  const ctx = await requireCrm();
  if (!ctx.agency.is_home || need(ctx, "calendar", "clients")) redirect("/crm");
  const now = DateTime.utc();
  const [{ meetings }, clients, settings, recordings, plan, script] = await Promise.all([
    getMeetingsBetween(ctx.agency.id, now.minus({ hours: 3 }).toISO(), now.plus({ days: 60 }).toISO()),
    getClientOptions(ctx.agency.id),
    getSettings(ctx.agency.id),
    getRecordings(ctx.agency.id),
    getCoachPlan(ctx.agency.id),
    getScript(ctx.agency.id, "video"),
  ]);
  return (
    <div className={`${CRM_PAGE} space-y-6`}>
      <PageHead eyebrow="Sales" title="Meeting Room" description="Video calls with your clients, right in the browser." />
      {!recordings && <NeedsMigration file={RECORDINGS_MIGRATION} />}
      <MeetingRoomView ready={roomReady()} meetings={meetings.filter((m) => usesRoom(m) && m.status !== "cancelled")} clients={clients} settings={settings} recordings={recordings ?? []} plan={plan} script={script} appUrl={appUrl()} now={now.toMillis()} />
    </div>
  );
}
