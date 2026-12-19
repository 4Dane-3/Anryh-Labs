import { NextResponse } from "next/server";
import { getMeetingByToken } from "@/lib/crm/data";
import { allowWithin, clientIp, tooManyRequests } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { CONSENT_TEXT, guestIdentity, usesRoom } from "@/lib/room/core";
import { joinPass, roomReady, signFile } from "@/lib/room/server";

// The client's side of a meeting's video room. Public: the meeting's unguessable token gets them to the waiting
// room, and from there nothing happens until someone on our side lets them in.

const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const yes = (body: object) => NextResponse.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });
/** Being let in covers reconnecting during the call, not coming back another day. */
const ADMITTED_MS = 12 * 3600_000;

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const m = await getMeetingByToken(String(body.token ?? ""));
  if (!m?.agency_id || !usesRoom(m) || !roomReady()) return no("This link isn't working. Reply to your invite email and we'll sort it out.", 404);
  if (m.status === "cancelled") return no("This meeting was cancelled.", 409);

  if (body.op === "knock") {
    if (!(await allowWithin(`room-knock:${clientIp(req)}`, 600, 20)) || !(await allowWithin(`room-knock-meeting:${m.id}`, 600, 60))) return tooManyRequests();
    const name = String(body.name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!name) return no("Enter your name.");
    if (body.agreed !== true) return no("Please agree to the notice to join.");
    const row = { agency_id: m.agency_id, client_id: m.client_id, meeting_id: m.id, name, consent_text: CONSENT_TEXT };
    const add = (r: object) => supabaseAdmin.from("crm_room_guests").insert(r).select("id").single();
    let { data, error } = await add({ ...row, share_ok: body.share === true });
    if (error?.code === "PGRST204") ({ data, error } = await add(row)); // before the recordings migration
    if (error || !data) {
      console.error("room: knock failed", error);
      return no("Couldn't join right now. Try again in a moment.", 500);
    }
    return yes({ guest: data.id });
  }

  if (!isUuid(body.guest)) return no("Join again.", 404);
  const { data: g } = await supabaseAdmin.from("crm_room_guests").select("id, name, status, admitted_at").eq("meeting_id", m.id).eq("id", body.guest).maybeSingle();
  if (!g) return no("Join again.", 404);
  const admitted = g.status === "admitted" && Date.now() - Date.parse(g.admitted_at) < ADMITTED_MS;

  if (body.op === "status") {
    if (admitted) return yes({ status: "admitted", ...(await joinPass(m.id, { identity: guestIdentity(g.id), name: g.name, host: false })) });
    if (g.status === "waiting") await supabaseAdmin.from("crm_room_guests").update({ seen_at: new Date().toISOString() }).eq("id", g.id);
    return yes({ status: g.status === "admitted" ? "left" : g.status });
  }

  if (body.op === "file") {
    if (!admitted || !isUuid(body.file)) return no("You're not in the call.", 403);
    const { data: f } = await supabaseAdmin.from("crm_room_files").select("path").eq("client_id", m.client_id).eq("id", body.file).not("shown_at", "is", null).maybeSingle();
    const url = f && (await signFile(f.path));
    return url ? yes({ url }) : no("That file isn't being shown anymore.", 404);
  }
  return no("Unknown request.");
}
