import "server-only";
import { AccessToken, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { roomName, type RoomFile } from "@/lib/room/core";

// The video room's LiveKit side: who may join, and as what. Needs LIVEKIT_URL (wss://…), LIVEKIT_API_KEY and
// LIVEKIT_API_SECRET. Calls run on Anryh Labs' LiveKit account, so for now only Anryh Labs' own meetings use it.

export const ROOM_BUCKET = "room-files";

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

/** A link to a document that stops working after 10 minutes; browsers download it once and keep their copy. */
export async function signFile(path: string): Promise<string | null> {
  const { data } = await supabaseAdmin.storage.from(ROOM_BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}
