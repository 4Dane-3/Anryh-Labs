import { PageHead } from "@/components/admin/AdminShell";
import { DateTime } from "luxon";
import { getCallbacksBetween, getClientOptions, getMeetingsBetween, getSettings } from "@/lib/crm/data";
import { appUrl } from "@/lib/crm/email";
import { zoomReady } from "@/lib/crm/zoom";
import { roomReady } from "@/lib/room/server";
import { CalendarView } from "@/components/admin/crm/CalendarView";
import { NeedsMigration } from "@/components/admin/crm/NeedsMigration";
import { requireTab } from "@/lib/crm/agency";
import { CRM_PAGE } from "@/lib/crm/page-frame";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar · CRM" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; d?: string }> }) {
  const sp = await searchParams;
  const { agency } = await requireTab("calendar");
  const ag = agency.id;
  const settings = await getSettings(ag);
  const tz = settings.timezone;
  const view = sp.view === "week" ? "week" : "month";
  const parsed = sp.d ? DateTime.fromISO(sp.d, { zone: tz }) : null;
  const anchor = parsed?.isValid ? parsed.startOf("day") : DateTime.now().setZone(tz).startOf("day");
  // A little either side, so the month grid's leading and trailing days show their meetings too
  const from = view === "month" ? anchor.startOf("month").minus({ days: 7 }) : anchor.minus({ days: 7 });
  const to = view === "month" ? anchor.endOf("month").plus({ days: 14 }) : anchor.plus({ days: 8 });
  const [{ ready, meetings }, clients, callbacks] = await Promise.all([getMeetingsBetween(ag, from.toUTC().toISO()!, to.toUTC().toISO()!), getClientOptions(ag), getCallbacksBetween(ag, from.toUTC().toISO()!, to.toUTC().toISO()!)]);
  return (
    <div className={`${CRM_PAGE} space-y-6`}>
      <PageHead eyebrow="Sales" title="Calendar" description={<>Meetings with your clients, and the people to call back. Each invite has a Confirm button; you&apos;ll see here who confirmed.</>} />
      {ready ? <CalendarView view={view} anchor={anchor.toISODate()!} meetings={meetings} callbacks={callbacks} clients={clients} settings={settings} zoom={zoomReady() && agency.is_home} room={roomReady() && agency.is_home} appUrl={appUrl()} /> : <NeedsMigration />}
    </div>
  );
}
