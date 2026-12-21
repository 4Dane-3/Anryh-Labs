import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { clientLabel, type ClientRef } from "@/lib/crm/types";
import { roomName, type Recording, type RoomFile } from "@/lib/room/core";

// The video room's LiveKit side: who may join, and as what. Needs LIVEKIT_URL (wss://…), LIVEKIT_API_KEY and
// LIVEKIT_API_SECRET. Calls run on Anryh Labs' LiveKit account, so for now only Anryh Labs' own meetings use it.

export const ROOM_BUCKET = "room-files";
export const RECORDINGS_BUCKET = "room-recordings";

const env = () => ({ url: process.env.LIVEKIT_URL?.trim(), key: process.env.LIVEKIT_API_KEY?.trim(), secret: process.env.LIVEKIT_API_SECRET?.trim() });

export const roomReady = () => {
  const e = env();
  return !!(e.url && e.key && e.secret);
};

function livekit() {
  const e = env();
  if (!e.url || !e.key || !e.secret) throw new Error("LiveKit isn't connected");
  return { url: e.url, key: e.key, secret: e.secret, rooms: new RoomServiceClient(e.url.replace(/^ws/, "http"), e.key, e.secret, { requestTimeout: 10 }) };
}

/** Opens the room (or finds it open). It closes itself 10 minutes after the last person leaves. */
export async function openRoom(meetingId: string) {
  await livekit().rooms.createRoom({ name: roomName(meetingId), emptyTimeout: 600, departureTimeout: 600, maxParticipants: 12 });
}

/** What a browser needs to connect. The token only has to last until it does: LiveKit renews it during the call. */
export async function joinPass(meetingId: string, who: { identity: string; name: string; host: boolean }) {
  const lk = livekit();
  const token = new AccessToken(lk.key, lk.secret, { identity: who.identity, name: who.name, ttl: "10m" });
  token.addGrant({
    room: roomName(meetingId),
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishSources: who.host ? [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : [TrackSource.CAMERA, TrackSource.MICROPHONE],
    // Only a host can put a document up (participant attributes) or move the pointer (data messages)
    canPublishData: who.host,
    canUpdateOwnMetadata: who.host,
  });
  return { url: lk.url, token: await token.toJwt() };
}

export async function kick(meetingId: string, identity: string) {
  await livekit().rooms.removeParticipant(roomName(meetingId), identity).catch(ignoreGone);
}

export async function closeRoom(meetingId: string) {
  await livekit().rooms.deleteRoom(roomName(meetingId)).catch(ignoreGone);
}

const ignoreGone = (e: unknown) => {
  if ((e as { code?: string }).code !== "not_found") throw e;
};

/** The room's tables aren't there yet. */
export const roomMissing = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205");

export async function clientFiles(agencyId: string, clientId: string): Promise<RoomFile[]> {
  const { data } = await supabaseAdmin.from("crm_room_files").select("id, name, mime, size_bytes, created_at").eq("agency_id", agencyId).eq("client_id", clientId).order("created_at", { ascending: false }).limit(100);
  return (data ?? []) as RoomFile[];
}

// The coach answers in the middle of a sentence, so it can't wait on the database to check who's asking. Joining
// the call gives our side a signed pass for that meeting, and the coach only checks the signature.
const COACH_HOURS = 6;
const coachSign = (text: string) => createHmac("sha256", livekit().secret).update(`room-coach:${text}`).digest("hex");
export function coachPass(meetingId: string): string {
  const until = Date.now() + COACH_HOURS * 3600_000;
  return `${until}.${coachSign(`${meetingId}:${until}`)}`;
}
export function coachPassOk(meetingId: string, pass: unknown): boolean {
  const [until, sig] = typeof pass === "string" ? pass.split(".") : [];
  if (!sig || !(Number(until) > Date.now())) return false;
  const want = Buffer.from(coachSign(`${meetingId}:${until}`));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
/** The coach needs ears (ElevenLabs live transcription) and a brain (Claude). */
export const coachReady = () => !!process.env.ELEVENLABS_API_KEY?.trim() && !!process.env.ANTHROPIC_API_KEY?.trim();

/** A one-use key for the browser to stream one side of the call to ElevenLabs. The real key never leaves the server. */
export async function listenToken(key = process.env.ELEVENLABS_API_KEY!.trim()): Promise<string | null> {
  const res = await fetch("https://api.elevenlabs.io/v1/single-use-token/realtime_scribe", { method: "POST", headers: { "xi-api-key": key }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    console.error("coach: no transcription token", res.status, (await res.text()).slice(0, 200));
    return null;
  }
  return ((await res.json()) as { token?: string }).token ?? null;
}

/** A link to a document that stops working after 10 minutes; browsers download it once and keep their copy. */
export async function signFile(path: string): Promise<string | null> {
  const { data } = await supabaseAdmin.storage.from(ROOM_BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}

/** The agency's saved recordings, newest first; null before the migration. */
export async function getRecordings(agencyId: string): Promise<Recording[] | null> {
  const { data, error } = await supabaseAdmin
    .from("crm_room_recordings")
    .select("id, meeting_id, path, seconds, size_bytes, created_at, meeting:crm_meetings(title), client:crm_clients(name, company, email)")
    .eq("agency_id", agencyId)
    .eq("status", "ready")
    .order("created_at", { ascending: false })
    .limit(200);
  if (roomMissing(error)) return null;
  if (error) throw new Error(error.message);
  const ids = [...new Set((data ?? []).map((r) => r.meeting_id as string))];
  // Everyone who was let in has to have said yes before a recording counts as OK to share
  const { data: guests } = ids.length ? await supabaseAdmin.from("crm_room_guests").select("meeting_id, share_ok").in("meeting_id", ids).not("admitted_at", "is", null).limit(5000) : { data: [] };
  return (data ?? []).map((r) => {
    const there = (guests ?? []).filter((g) => g.meeting_id === r.meeting_id);
    return {
      id: r.id,
      title: (r.meeting as unknown as { title: string } | null)?.title ?? "Call",
      client: clientLabel(r.client as unknown as ClientRef),
      seconds: r.seconds,
      size_bytes: r.size_bytes,
      created_at: r.created_at,
      local: !r.path,
      share: there.length > 0 && there.every((g) => g.share_ok) ? "yes" : "no",
    };
  });
}
