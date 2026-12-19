import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getMeetingByToken, getSettings } from "@/lib/crm/data";
import { whenText } from "@/lib/crm/invite-email";
import { usesRoom } from "@/lib/room/core";
import { GuestRoom } from "@/components/room/GuestRoom";
import { RoomNotice } from "@/components/room/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your video call", robots: { index: false, follow: false }, referrer: "no-referrer" };

// Where the client's invite link lands: their name, the AI notice, then a wait until we let them in. No account.
export default async function GuestRoomPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const m = await getMeetingByToken(token);
  if (!m?.agency_id || !usesRoom(m)) notFound();
  const settings = await getSettings(m.agency_id);
  if (m.status === "cancelled") return <RoomNotice light title="This meeting is cancelled." body="Reply to your invite email to find another time." />;
  return <GuestRoom token={token} title={m.title} when={whenText(m).short} from={settings.from_name} name={m.client.name ?? ""} />;
}
