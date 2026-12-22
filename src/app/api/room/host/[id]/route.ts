import { after, NextResponse } from "next/server";
import { getCrm, need } from "@/lib/crm/agency";
import { allowWithin, tooManyRequests } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { agreedToRecording, fileExt, fileProblem, guestIdentity, hostIdentity, MAX_FILE_BYTES, RECORDINGS_MIGRATION, recType, ROOM_MIGRATION, usesRoom } from "@/lib/room/core";
import { coachContext, getCoachPlan } from "@/lib/room/coach";
import { getScript } from "@/lib/room/script-data";
import { clientFiles, closeRoom, coachPass, coachReady, joinPass, kick, listenToken, openRoom, RECORDINGS_BUCKET, ROOM_BUCKET, roomMissing, roomReady, signFile } from "@/lib/room/server";

// Everything our side does in a meeting's video room. One route rather than server actions, so a call that's
// running when we deploy keeps working. Only members of the meeting's agency get past the first lines.

const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const no = (error: string, status = 400) => NextResponse.json({ error }, { status });
const yes = (body: object = {}) => NextResponse.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });
/** A guest whose browser stopped checking in has closed the page. */
const WAITING_MS = 20_000;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCrm().catch(() => null);
  if (!ctx) return no("Sign in to the CRM again.", 401);
  const denied = need(ctx, "calendar", "clients");
  if (denied) return no(denied, 403);
  if (!ctx.agency.is_home || !roomReady()) return no("The video room isn't connected.", 503);
  if (!isUuid(id)) return no("That meeting is gone.", 404);
  const { data: m } = await supabaseAdmin.from("crm_meetings").select("id, client_id, status, meeting_url, token").eq("agency_id", ctx.agency.id).eq("id", id).maybeSingle();
  if (!m || !usesRoom(m)) return no("That meeting is gone.", 404);
  if (m.status === "cancelled") return no("This meeting was cancelled.", 409);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const guests = () => supabaseAdmin.from("crm_room_guests");
  const ownFile = async () => {
    if (!isUuid(body.file)) return null;
    const { data } = await supabaseAdmin.from("crm_room_files").select("id, name, mime, path").eq("agency_id", ctx.agency.id).eq("client_id", m.client_id).eq("id", body.file).maybeSingle();
    return data;
  };

  switch (body.op) {
    case "join": {
      if (!(await allowWithin(`room-host:${ctx.member.id}`, 60, 20))) return tooManyRequests();
      // Guests can't be let in without the table, so say so before the call rather than during it
      const { error } = await guests().select("id").eq("meeting_id", m.id).limit(1);
      if (roomMissing(error)) return no(`Run migration ${ROOM_MIGRATION} first.`, 503);
      try {
        await openRoom(m.id);
        const name = ctx.member.name?.trim() || ctx.agency.name;
        return yes({ ...(await joinPass(m.id, { identity: hostIdentity(ctx.member.id), name, host: true })), files: await clientFiles(ctx.agency.id, m.client_id), coach: coachReady() ? { pass: coachPass(m.id), about: await coachContext(ctx.agency.id, m.id, m.client_id, name), plan: (await getCoachPlan(ctx.agency.id)).plan, script: (await getScript(ctx.agency.id, "video")).script?.text } : null });
      } catch (e) {
        console.error("room: couldn't open", e);
        return no("Couldn't open the room. Check the LiveKit keys, then try again.", 502);
      }
    }
    case "waiting": {
      const { data } = await guests().select("id, name").eq("meeting_id", m.id).eq("status", "waiting").gt("seen_at", new Date(Date.now() - WAITING_MS).toISOString()).order("consented_at").limit(20);
      return yes({ waiting: data ?? [] });
    }
    case "admit":
    case "deny": {
      if (!isUuid(body.guest)) return no("That person left.", 404);
      const row = body.op === "admit" ? { status: "admitted", admitted_at: new Date().toISOString(), admitted_by: ctx.member.email } : { status: "denied" };
      const { data } = await guests().update(row).eq("meeting_id", m.id).eq("id", body.guest).eq("status", "waiting").select("id").maybeSingle();
      return data ? yes() : no("That person left.", 404);
    }
    case "remove": {
      // The browser knows them by their LiveKit identity, which holds the start of their id
      const { data } = await guests().select("id").eq("meeting_id", m.id).eq("status", "admitted");
      const gone = (data ?? []).find((g) => guestIdentity(g.id) === body.identity);
      if (!gone) return no("They already left.", 404);
      await guests().update({ status: "removed" }).eq("id", gone.id);
      await kick(m.id, guestIdentity(gone.id));
      return yes();
    }
    case "upload": {
      const file = { type: String(body.type ?? ""), size: Number(body.size) };
      const problem = fileProblem(file);
      if (problem) return no(problem);
      if (!(await allowWithin(`room-upload:${ctx.agency.id}`, 86_400, 200))) return no("That's a lot of uploads for one day. Try again tomorrow.", 429);
      const path = `${ctx.agency.id}/${m.client_id}/${crypto.randomUUID()}.${fileExt(file.type)}`;
      const { data, error } = await supabaseAdmin.storage.from(ROOM_BUCKET).createSignedUploadUrl(path);
      if (error || !data) return no("Couldn't start the upload.", 502);
      return yes({ path, signedUrl: data.signedUrl });
    }
    case "uploaded": {
      const path = String(body.path ?? "");
      if (!new RegExp(`^${ctx.agency.id}/${m.client_id}/[0-9a-f-]{36}\\.(pdf|jpg|png|webp)$`).test(path)) return no("Upload that file again.");
      const { data: info } = await supabaseAdmin.storage.from(ROOM_BUCKET).info(path);
      const mime = info?.contentType ?? "";
      if (!info || !fileExt(mime) || (info.size ?? 0) > MAX_FILE_BYTES) return no("That upload didn't finish. Try again.");
      const name = String(body.name ?? "").trim().slice(0, 160) || "Document";
      const { data, error } = await supabaseAdmin.from("crm_room_files").insert({ agency_id: ctx.agency.id, client_id: m.client_id, name, path, mime, size_bytes: info.size ?? 0, created_by: ctx.member.email }).select("id, name, mime, size_bytes, created_at").single();
      if (error) return no("Couldn't save that file.", 500);
      return yes({ file: data });
    }
    case "show": {
      const f = await ownFile();
      if (!f) return no("That file is gone.", 404);
      const [url, { error }] = await Promise.all([signFile(f.path), supabaseAdmin.from("crm_room_files").update({ shown_at: new Date().toISOString() }).eq("id", f.id)]);
      if (!url) return no("That file is gone.", 404);
      if (error) return no("Couldn't show that file.", 500);
      return yes({ url });
    }
    case "open": {
      // Our own copy: a colleague is showing it, or the page was refreshed
      const f = await ownFile();
      const url = f && (await signFile(f.path));
      return url ? yes({ url }) : no("That file is gone.", 404);
    }
    case "delete": {
      const f = await ownFile();
      if (!f) return yes();
      await supabaseAdmin.from("crm_room_files").delete().eq("id", f.id);
      after(() => supabaseAdmin.storage.from(ROOM_BUCKET).remove([f.path]));
      return yes();
    }
    case "listen": {
      // One for each side of the call, and again after a dropped connection
      if (!coachReady()) return no("The coach isn't connected.", 503);
      if (!(await allowWithin(`room-listen:${ctx.member.id}`, 3600, 120))) return tooManyRequests();
      const token = await listenToken().catch(() => null);
      return token ? yes({ token }) : no("Couldn't start listening. Check the ElevenLabs key.", 502);
    }
    case "record": {
      const { data: here, error: guestError } = await guests().select("name, consent_text").eq("meeting_id", m.id).eq("status", "admitted");
      if (guestError) return no("Couldn't check who agreed to be recorded. Try again.", 500);
      const unasked = (here ?? []).find((g) => !agreedToRecording(g.consent_text));
      if (unasked) return no(`${unasked.name} joined before the notice said calls are recorded. End the call and have them join again to record.`, 409);
      const { data, error } = await supabaseAdmin.from("crm_room_recordings").insert({ agency_id: ctx.agency.id, client_id: m.client_id, meeting_id: m.id, created_by: ctx.member.email }).select("id").single();
      if (roomMissing(error)) return no(`Run migration ${RECORDINGS_MIGRATION} to record calls.`, 503);
      return error ? no("Couldn't start the recording.", 500) : yes({ id: data.id });
    }
    case "record-upload": {
      const type = recType(String(body.mime ?? ""));
      if (!type || !isUuid(body.recording)) return no("That recording can't be saved.");
      const { data: rec, error: recError } = await supabaseAdmin.from("crm_room_recordings").select("id, status").eq("agency_id", ctx.agency.id).eq("meeting_id", m.id).eq("id", body.recording).maybeSingle();
      if (recError) return no("Couldn't reach the recordings. Try again.", 502);
      if (!rec) return no("That recording was deleted from the CRM. You can still download it here.", 404);
      if (rec.status === "ready") return yes({ saved: true });
      const path = `${ctx.agency.id}/${m.client_id}/${rec.id}.${type.ext}`;
      const { data, error } = await supabaseAdmin.storage.from(RECORDINGS_BUCKET).createSignedUploadUrl(path, { upsert: true });
      if (error || !data) return no("Couldn't start saving the recording.", 502);
      return yes({ path, token: data.token, mime: type.mime, bucket: RECORDINGS_BUCKET, endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable/sign` });
    }
    case "record-saved": {
      const path = String(body.path ?? "");
      const id = isUuid(body.recording) ? body.recording : "";
      if (body.local === true) {
        // The video stays on their computer; we only list it. No path is what marks it as theirs.
        const type = recType(String(body.mime ?? ""));
        const size = Math.round(Number(body.size));
        if (!id || !type || !(size > 0 && size < 1e12)) return no("That recording can't be listed.");
        const length = Math.min(86_400, Math.max(0, Math.round(Number(body.seconds) || 0)));
        const { error } = await supabaseAdmin.from("crm_room_recordings").update({ status: "ready", mime: type.mime, size_bytes: size, seconds: length }).eq("agency_id", ctx.agency.id).eq("meeting_id", m.id).eq("id", id).is("path", null);
        return error ? no("Couldn't list the recording. Try again.", 500) : yes();
      }
      if (!id || !new RegExp(`^${ctx.agency.id}/${m.client_id}/${id}\\.(mp4|webm)$`).test(path)) return no("That recording can't be saved.");
      const { data: info } = await supabaseAdmin.storage.from(RECORDINGS_BUCKET).info(path);
      if (!info?.size) return no("The recording didn't finish saving. Try again.", 409);
      const seconds = Math.min(86_400, Math.max(0, Math.round(Number(body.seconds) || 0)));
      const { error } = await supabaseAdmin.from("crm_room_recordings").update({ status: "ready", path, mime: info.contentType, size_bytes: info.size, seconds }).eq("agency_id", ctx.agency.id).eq("meeting_id", m.id).eq("id", id);
      return error ? no("Couldn't save the recording.", 500) : yes();
    }
    case "end": {
      await guests().update({ status: "left" }).eq("meeting_id", m.id).in("status", ["waiting", "admitted"]);
      try {
        await closeRoom(m.id);
      } catch (e) {
        console.error("room: couldn't close", e);
        return no("Couldn't end the call for everyone. Try again.", 502);
      }
      return yes();
    }
  }
  return no("Unknown request.");
}
