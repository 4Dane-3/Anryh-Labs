import { NextResponse } from "next/server";
import { getCrm, need } from "@/lib/crm/agency";
import { RECORDINGS_BUCKET } from "@/lib/room/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

// Watching, downloading and deleting saved recordings, from the Meeting Room tab.

const no = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const ctx = await getCrm().catch(() => null);
  if (!ctx) return no("Sign in to the CRM again.", 401);
  const denied = need(ctx, "calendar", "clients");
  if (denied) return no(denied, 403);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) return no("That recording is gone.", 404);
  const { data: rec } = await supabaseAdmin.from("crm_room_recordings").select("id, path").eq("agency_id", ctx.agency.id).eq("id", body.id).maybeSingle();

  if (body.op === "delete") {
    if (!rec) return NextResponse.json({ ok: true });
    // The file first: a row with no file can be deleted again, a file with no row can't be found
    if (rec.path) {
      const { error } = await supabaseAdmin.storage.from(RECORDINGS_BUCKET).remove([rec.path]);
      if (error) return no("Couldn't delete that recording. Try again.", 502);
    }
    const { error } = await supabaseAdmin.from("crm_room_recordings").delete().eq("id", rec.id);
    return error ? no("Couldn't delete that recording. Try again.", 500) : NextResponse.json({ ok: true });
  }
  if (body.op === "open") {
    if (!rec?.path) return no("That recording is gone.", 404);
    const name = `${String(body.name ?? "recording").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 100) || "recording"}.${rec.path.split(".").pop()}`;
    const files = supabaseAdmin.storage.from(RECORDINGS_BUCKET);
    const [watch, save] = await Promise.all([files.createSignedUrl(rec.path, 6 * 3600), files.createSignedUrl(rec.path, 6 * 3600, { download: name })]);
    if (!watch.data || !save.data) return no("That recording is gone.", 404);
    return NextResponse.json({ ok: true, watch: watch.data.signedUrl, download: save.data.signedUrl }, { headers: { "Cache-Control": "no-store" } });
  }
  return no("Unknown request.");
}
