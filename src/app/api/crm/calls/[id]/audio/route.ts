import { NextResponse } from "next/server";
import { getCrm } from "@/lib/crm/agency";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { callingForAgency } from "@/lib/crm/calling";

// Plays a CRM call's recording to a member of the same agency. Twilio's recording URL needs our credentials,
// so the audio comes through here (Range requests pass through, so the player can seek).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const ctx = await getCrm();
  if (!ctx) return new NextResponse("Sign in again", { status: 401 });
  const cfg = await callingForAgency(ctx.agency.id);
  if (!cfg) return new NextResponse("Calling isn't set up", { status: 503 });
  const { data: call } = await supabaseAdmin.from("crm_calls").select("recording_url").eq("id", id).eq("agency_id", ctx.agency.id).maybeSingle();
  const url = call?.recording_url as string | null | undefined;
  if (!url || !/^https:\/\/api\.twilio\.com\//.test(url)) return new NextResponse("No recording", { status: 404 });

  const headers: Record<string, string> = { Authorization: `Basic ${Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64")}` };
  const range = req.headers.get("range");
  if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range;
  const upstream = await fetch(`${url}.mp3`, { headers, cache: "no-store" });
  if (!upstream.ok || !upstream.body) return new NextResponse("Recording unavailable", { status: 502 });

  const out = new Headers({ "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600", "Accept-Ranges": "bytes" });
  for (const h of ["content-length", "content-range"]) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
