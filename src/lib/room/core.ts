// The video room's shared rules. Pure: used by the server, the host's page, the guest's page and the tests.

export const ROOM_MIGRATION = "20270114000000_crm_room.sql";

/** What a guest agrees to when they press Join. Stored word for word with their name. */
export const CONSENT_TEXT = "This call may be transcribed and analyzed by AI tools, including outside providers, to assist our team.";

/** The guest's link for a meeting's room. */
export const roomUrl = (appUrl: string, token: string) => `${appUrl.replace(/\/$/, "")}/meet/${token}/room`;

/** The meeting happens in our room (its link is its own room link), not on Zoom or Meet. */
export function usesRoom(m: { meeting_url: string | null; token: string }) {
  return !!m.meeting_url && m.meeting_url.endsWith(`/meet/${m.token}/room`);
}

export const roomName = (meetingId: string) => `meeting-${meetingId}`;

// Identities are signed into each person's LiveKit token by our server, so the prefix can be trusted.
// A guest's carries only the start of their id: the whole id is their key, and everyone in the call sees identities.
export const hostIdentity = (memberId: string) => `host:${memberId}`;
export const guestIdentity = (guestId: string) => `guest:${guestId.replace(/-/g, "").slice(0, 12)}`;
export const isHostIdentity = (identity: string) => identity.startsWith("host:");

export type RoomFile = { id: string; name: string; mime: string; size_bytes: number; created_at: string };
export type WaitingGuest = { id: string; name: string };

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const FILE_ACCEPT = Object.keys(FILE_TYPES).join(",");
export const fileExt = (mime: string): string | null => (Object.hasOwn(FILE_TYPES, mime) ? FILE_TYPES[mime] : null);

/** Why this file can't be shown, or null when it can. */
export function fileProblem(f: { type: string; size: number }): string | null {
  if (!fileExt(f.type)) return "Use a PDF, JPG, PNG or WebP. Export PowerPoint, Keynote or Google Slides to PDF first.";
  if (!(f.size > 0)) return "That file is empty.";
  if (f.size > MAX_FILE_BYTES) return "That file is over 40 MB.";
  return null;
}

/**
 * The document on screen. The host who's presenting keeps it in their LiveKit participant attributes, so someone
 * who joins or reconnects late gets it too. `file` is null once it's closed. The newest `at` wins.
 */
export type DocState = {
  at: number;
  file: { id: string; name: string; mime: string } | null;
  page: number; // from 1
  zoom: number; // 1 = the whole page fits
  x: number; // the point of the page in the middle of the screen, 0 to 1
  y: number;
  free: boolean; // guests may turn pages themselves
};
export const DOC_ATTRIBUTE = "doc";
export const MAX_ZOOM = 4;

const between = (v: unknown, min: number, max: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);

export function parseDoc(raw: string | undefined): DocState | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<DocState>;
    const f = d.file;
    return {
      at: between(d.at, 0, Number.MAX_SAFE_INTEGER, 0),
      file: f && typeof f.id === "string" && typeof f.name === "string" && typeof f.mime === "string" ? { id: f.id, name: f.name, mime: f.mime } : null,
      page: Math.round(between(d.page, 1, 10_000, 1)),
      zoom: between(d.zoom, 1, MAX_ZOOM, 1),
      x: between(d.x, 0, 1, 0.5),
      y: between(d.y, 0, 1, 0.5),
      free: d.free === true,
    };
  } catch {
    return null;
  }
}

/** The document everyone should see: the newest one any host set. Guests' attributes are never read. */
export function currentDoc(people: { identity: string; attributes: Readonly<Record<string, string>> }[]): DocState | null {
  let best: DocState | null = null;
  for (const p of people) {
    if (!isHostIdentity(p.identity)) continue;
    const d = parseDoc(p.attributes[DOC_ATTRIBUTE]);
    if (d && (!best || d.at > best.at)) best = d;
  }
  return best?.file ? best : null;
}

/** Where the page sits: its top-left corner and size in a box, for a zoom and a centre point, without gaps at the edges. */
export function placePage(box: { w: number; h: number }, page: { w: number; h: number }, zoom: number, x: number, y: number) {
  const scale = Math.min(box.w / page.w, box.h / page.h) * zoom;
  const w = page.w * scale;
  const h = page.h * scale;
  const axis = (b: number, size: number, c: number) => (size <= b ? (b - size) / 2 : Math.min(0, Math.max(b - size, b / 2 - c * size)));
  return { scale, w, h, left: axis(box.w, w, x), top: axis(box.h, h, y) };
}
