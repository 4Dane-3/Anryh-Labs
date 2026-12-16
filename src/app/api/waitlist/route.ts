import { parseWaitlist } from "@/lib/agency-waitlist";
import { CONTACT_EMAIL } from "@/lib/contact";
import { allowWithin, clientIp, tooManyRequests } from "@/lib/rate-limit";
import { sendSlackMessage } from "@/lib/slack";
import { supabaseAdmin } from "@/lib/supabase-admin";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The "for agencies" form: saves the signup and tells staff in Slack. Signing up twice is fine, and says nothing new. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // A field people can't see: only bots fill it in
  if (body?.website) return Response.json({ ok: true });
  const parsed = parseWaitlist(body);
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  if (!(await allowWithin(`agency-waitlist:${clientIp(req)}`, 3600, 5))) return tooManyRequests("too many tries from here. try again in an hour.");

  const { entry } = parsed;
  const { error } = await supabaseAdmin.from("agency_waitlist").insert(entry);
  if (error?.code === "23505") return Response.json({ ok: true }); // already on it
  if (error) {
    console.error("agency waitlist failed (run migration 20270110000000_agency_waitlist.sql?)", error.message);
    return Response.json({ error: `we couldn't save that. email ${CONTACT_EMAIL} and we'll add you.` }, { status: 500 });
  }

  const to = process.env.ANRYH_ALERT_SLACK_ID;
  if (to && process.env.SLACK_BOT_TOKEN) {
    const lines = [`*New on the agency waitlist:* ${esc(entry.name)} (${esc(entry.email)})`, entry.agency && `Agency: ${esc(entry.agency)}`, entry.wants && `Wants help with: ${esc(entry.wants)}`];
    await sendSlackMessage(to, lines.filter(Boolean).join("\n")).catch((e) => console.error("agency waitlist ping failed", e));
  }
  return Response.json({ ok: true });
}
