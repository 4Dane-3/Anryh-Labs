import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCrm, need } from "@/lib/crm/agency";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { clientLabel, type ClientRef } from "@/lib/crm/types";
import { usesRoom } from "@/lib/room/core";
import { roomReady } from "@/lib/room/server";
import { HostRoom } from "@/components/room/HostRoom";
import { Dialogs } from "@/components/crm/Dialogs";
import { RoomNotice } from "@/components/room/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Video room", robots: { index: false, follow: false } };

// Our side of a meeting's video room. Its own page, never shared with the guest's (/meet/<token>/room), so what
// only we should see isn't even in the code their browser loads.
export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCrm();
  if (!ctx) redirect("/login?next=/crm");
  if (need(ctx, "calendar", "clients")) redirect("/crm");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: m } = await supabaseAdmin.from("crm_meetings").select("id, title, status, token, meeting_url, client_id, client:crm_clients(id, name, company, email)").eq("agency_id", ctx.agency.id).eq("id", id).maybeSingle();
  if (!m || !usesRoom(m)) notFound();
  if (m.status === "cancelled") return <RoomNotice title="This meeting was cancelled." body="Set a new time from the calendar to use the room." />;
  if (!ctx.agency.is_home || !roomReady()) return <RoomNotice title="The video room isn't connected." body="Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET in Vercel, then redeploy." />;
  return (
    <>
      <HostRoom meetingId={m.id} title={m.title} client={clientLabel(m.client as unknown as ClientRef)} clientId={m.client_id} guestLink={m.meeting_url!} />
      <Dialogs />
    </>
  );
}
