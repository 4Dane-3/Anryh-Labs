"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getBusy, getClientByToken, getInfoEmailSettings, getSettings, isHomeAgency } from "@/lib/crm/data";
import { isOpenSlot } from "@/lib/crm/booking";
import { sendMeetingEmail } from "@/lib/crm/email";
import { upsertZoomMeeting, zoomReady } from "@/lib/crm/zoom";
import { bookedText, tellStaff } from "@/lib/crm/slack";
import type { CrmMeeting } from "@/lib/crm/types";

// A prospect books a call from the info email's link. Public: the unguessable token in the link is the
// only key. The time must still be open (same check as the page); the call goes on the admin calendar as
// confirmed, they get the calendar invite by email, and staff get a Slack ping.

export async function bookCall(token: string, startIso: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = await getClientByToken(token);
  if (!client) return { ok: false, error: "This booking link isn't valid anymore." };
  const ag = client.agency_id;
  const [settings, info, home] = await Promise.all([getSettings(ag), getInfoEmailSettings(ag), isHomeAgency(ag)]);
  if (!info.ready) return { ok: false, error: "Booking isn't open yet. Please try again later." };
  const cfg = info.booking;
  const now = Date.now();

  // One booked call at a time: someone with a call ahead sees it instead of booking a second
  const { data: ahead } = await supabaseAdmin.from("crm_meetings").select("id").eq("client_id", client.id).neq("status", "cancelled").gt("starts_at", new Date(now).toISOString()).limit(1);
  if (ahead?.length) return { ok: false, error: "You already have a call booked. See it below." };

  const busy = await getBusy(ag, new Date(now).toISOString(), new Date(now + (cfg.daysAhead + 1) * 86_400_000).toISOString());
  if (!isOpenSlot(cfg, busy, now, startIso)) return { ok: false, error: "That time was just taken. Please pick another." };

  const startsAt = new Date(startIso).toISOString();
  const endsAt = new Date(Date.parse(startIso) + cfg.minutes * 60_000).toISOString();
  const title = `${cfg.minutes}-minute call with ${settings.from_name}`;
  let meetingUrl = settings.meeting_url;
  let meetingDetails = settings.meeting_details;
  let zoomId: string | null = null;
  // Zoom and Slack are Anryh Labs' own; other agencies use their meeting link
  if (home && zoomReady()) {
    try {
      const z = await upsertZoomMeeting({ id: null, topic: `${title}: ${client.company ?? client.name ?? "call"}`, startsAt, minutes: cfg.minutes, timezone: cfg.timezone });
      zoomId = z.id;
      meetingUrl = z.joinUrl;
      meetingDetails = z.details;
    } catch (e) {
      console.error("booking: zoom failed, using the default meeting link", e);
    }
  }

  const stamp = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("crm_meetings")
    .insert({
      agency_id: ag,
      client_id: client.id,
      title,
      starts_at: startsAt,
      ends_at: endsAt,
      timezone: cfg.timezone,
      meeting_url: meetingUrl,
      meeting_details: meetingDetails,
      description: home ? "We'll look at your numbers together and whether Meta ads would grow your revenue." : `A quick call with ${settings.from_name} to see whether we can help.`,
      zoom_meeting_id: zoomId,
      status: "confirmed",
      confirmed_at: stamp,
      invited_at: stamp,
      booked_online_at: stamp,
    })
    .select("*")
    .single();
  if (error || !data) {
    console.error("booking insert failed", error);
    return { ok: false, error: "Couldn't book that time. Please try again." };
  }
  const meeting = data as CrmMeeting;

  if (client.status !== "client") await supabaseAdmin.from("crm_clients").update({ status: "meeting", callback_at: null, callback_reminded_at: null, updated_at: stamp }).eq("agency_id", ag).eq("id", client.id);
  await supabaseAdmin.from("crm_followups").update({ status: "stopped", stop_reason: "They booked a call", next_send_at: null, updated_at: stamp }).eq("agency_id", ag).eq("client_id", client.id).in("status", ["active", "paused"]);
  await supabaseAdmin.from("crm_notes").insert({ agency_id: ag, client_id: client.id, body: `Booked a ${cfg.minutes}-minute call online for ${new Date(startsAt).toLocaleString("en-US", { timeZone: cfg.timezone, dateStyle: "medium", timeStyle: "short" })}.`, author: "client" });

  if (client.email) {
    await sendMeetingEmail({ kind: "invite", meeting, client: { name: client.name, email: client.email }, settings }).catch((e) => console.error("booking: invite email failed", e));
  }
  if (home) await tellStaff(bookedText(client, startsAt, cfg.timezone, cfg.minutes)).catch((e) => console.error("booking slack failed", e));

  revalidatePath(`/book/${token}`);
  revalidatePath("/crm/calendar");
  revalidatePath("/crm/clients");
  revalidatePath(`/crm/clients/${client.id}`);
  return { ok: true };
}
