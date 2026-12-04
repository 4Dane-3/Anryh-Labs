import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getBusy, getClientByToken, getInfoEmailSettings, getSettings, isHomeAgency } from "@/lib/crm/data";
import { openSlots } from "@/lib/crm/booking";
import { clientFirstName } from "@/lib/crm/types";
import { BookingPicker } from "./BookingPicker";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Book a call", robots: { index: false, follow: false } };

// Where the info email's "Book a 15-minute call" button lands: open times (shown in the visitor's own
// timezone), and once booked, the call's time. White and slate, like the other pages prospects see.
/** The client, settings, their next call (if booked) and the open times. Outside the component: it reads the clock. */
async function load(token: string) {
  const client = await getClientByToken(token);
  if (!client) return null;
  const [settings, info, home] = await Promise.all([getSettings(client.agency_id), getInfoEmailSettings(client.agency_id), isHomeAgency(client.agency_id)]);
  const cfg = info.booking;
  const now = Date.now();
  const { data: ahead } = await supabaseAdmin
    .from("crm_meetings")
    .select("starts_at, ends_at, meeting_url, title")
    .eq("client_id", client.id)
    .neq("status", "cancelled")
    .gt("starts_at", new Date(now).toISOString())
    .order("starts_at")
    .limit(1);
  const booked = ahead?.[0] ?? null;
  const slots = booked || !info.ready ? [] : openSlots(cfg, await getBusy(client.agency_id, new Date(now).toISOString(), new Date(now + (cfg.daysAhead + 1) * 86_400_000).toISOString()), now);
  return { client, settings, info, cfg, booked, slots, home };
}

export default async function BookPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await load(token);
  if (!data) notFound();
  const { client, settings, info, cfg, booked, slots, home } = data;
  // Anryh Labs' own pitch; other agencies get a neutral line under their name
  const about = home ? "whether Meta ads would grow your revenue" : `whether ${settings.from_name} can help`;
  const first = clientFirstName(client);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900 [color-scheme:light] sm:py-20">
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <p className="text-sm font-medium text-slate-500">{settings.from_name}</p>
        <h1 className="mt-3 text-2xl font-bold tracking-tight">{booked ? `You're booked${first ? `, ${first}` : ""}.` : `Book a ${cfg.minutes}-minute call`}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-slate-600">
          {booked
            ? `The calendar invite is in your email. We'll look at your numbers together and ${about}.`
            : `We'll look at ${client.company ? `${client.company}'s` : "your"} numbers together and ${about}. Pick a time that works.`}
        </p>
        <BookingPicker token={token} slots={slots} minutes={cfg.minutes} booked={booked} ready={info.ready} />
      </div>
    </main>
  );
}
