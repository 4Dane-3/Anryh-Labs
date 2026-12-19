import { supabaseAdmin } from "@/lib/supabase-admin";
import { deleteZoomMeeting, zoomReady } from "@/lib/crm/zoom";

/** How long a delete can be undone. The cron purges trash older than this. */
export const UNDO_MINUTES = 10;

/** Tables that cascade from crm_clients, in the order they go back in (parents first). */
const CHILDREN = ["crm_meetings", "crm_room_guests", "crm_room_files", "crm_room_recordings", "crm_calls", "crm_tasks", "crm_notes", "crm_followups", "crm_followup_emails"] as const;
/** These have identity ids, which can't be inserted, so they come back with new ids. */
const NEW_IDS = new Set<string>(["crm_notes", "crm_followup_emails"]);

type Row = Record<string, unknown>;
type Payload = { clients: Row[] } & Partial<Record<(typeof CHILDREN)[number], Row[]>>;

const CHUNK = 200;
const chunks = <T,>(a: T[]) => Array.from({ length: Math.ceil(a.length / CHUNK) }, (_, i) => a.slice(i * CHUNK, (i + 1) * CHUNK));

/**
 * Copies the clients and their notes, meetings, calls, tasks and follow-ups into crm_trash, then
 * deletes them. Zoom meetings are left alone until the trash is purged, so an undo keeps them working.
 * Returns the trash id for undoTrash, or null if nothing was deleted.
 */
export async function trashClients(agencyId: string, ids: string[]): Promise<{ trashId: string | null; deleted: number }> {
  const payload: Payload = { clients: [] };
  for (const chunk of chunks(ids)) {
    const { data, error } = await supabaseAdmin.from("crm_clients").select("*").eq("agency_id", agencyId).in("id", chunk);
    if (error) throw error;
    payload.clients.push(...(data ?? []));
  }
  const found = payload.clients.map((c) => c.id as string);
  if (!found.length) return { trashId: null, deleted: 0 };
  for (const table of CHILDREN) {
    const rows: Row[] = [];
    for (const chunk of chunks(found)) {
      const { data, error } = await supabaseAdmin.from(table).select("*").in("client_id", chunk);
      // A table that isn't there yet (migration not applied) has nothing to keep
      if (error && error.code !== "42P01" && error.code !== "PGRST205") throw error;
      rows.push(...(data ?? []));
    }
    if (rows.length) payload[table] = rows;
  }
  const { data: trash, error } = await supabaseAdmin.from("crm_trash").insert({ agency_id: agencyId, payload, client_count: found.length }).select("id").single();
  // Before the crm_trash migration: delete anyway, just without an undo
  const noTrash = error?.code === "42P01" || error?.code === "PGRST205";
  if (!noTrash && (error || !trash)) throw error ?? new Error("Couldn't keep a copy for undo.");

  let deleted = 0;
  for (const chunk of chunks(found)) {
    const { data, error: delError } = await supabaseAdmin.from("crm_clients").delete().eq("agency_id", agencyId).in("id", chunk).select("id");
    if (delError) throw delError;
    deleted += data?.length ?? 0;
  }
  return { trashId: trash?.id ?? null, deleted };
}

/** Puts a delete back. Fails once the undo window has passed (the cron may already have purged it). */
export async function undoTrash(agencyId: string, trashId: string): Promise<{ restored: number; clientId?: string }> {
  const { data: trash } = await supabaseAdmin.from("crm_trash").select("payload, created_at").eq("agency_id", agencyId).eq("id", trashId).maybeSingle();
  if (!trash || Date.now() - Date.parse(trash.created_at) > UNDO_MINUTES * 60_000) throw new Error("It's too late to undo that delete.");
  const payload = trash.payload as Payload;
  for (const chunk of chunks(payload.clients)) {
    const { error } = await supabaseAdmin.from("crm_clients").insert(chunk.map((c) => ({ ...c, agency_id: agencyId })));
    // Re-imported or re-added since: keep the newer copy and skip the old
    if (error && error.code !== "23505") throw error;
  }
  for (const table of CHILDREN) {
    const rows = payload[table];
    if (!rows?.length) continue;
    for (const chunk of chunks(rows)) {
      const { error } = await supabaseAdmin.from(table).insert(chunk.map((r) => (NEW_IDS.has(table) ? { ...r, id: undefined } : r)));
      if (error && error.code !== "23505" && error.code !== "23503") throw error;
    }
  }
  await supabaseAdmin.from("crm_trash").delete().eq("id", trashId);
  return { restored: payload.clients.length, clientId: payload.clients.length === 1 ? (payload.clients[0].id as string) : undefined };
}

/** Cron: empties trash past the undo window, cancelling any upcoming Zoom meetings it held. */
export async function purgeTrash(): Promise<{ purged: number }> {
  const cutoff = new Date(Date.now() - UNDO_MINUTES * 60_000).toISOString();
  const { data, error } = await supabaseAdmin.from("crm_trash").select("id, payload").lt("created_at", cutoff).limit(50);
  if (error) throw error;
  const now = new Date().toISOString();
  for (const t of data ?? []) {
    if (zoomReady()) {
      for (const m of (t.payload as Payload).crm_meetings ?? []) {
        if (m.zoom_meeting_id && typeof m.starts_at === "string" && m.starts_at > now) await deleteZoomMeeting(m.zoom_meeting_id as string).catch(() => {});
      }
    }
    // Documents shown to them in the video room; kept until now so an undo still finds them
    const files = ((t.payload as Payload).crm_room_files ?? []).map((f) => f.path as string);
    for (const chunk of chunks(files)) await supabaseAdmin.storage.from("room-files").remove(chunk);
    const recordings = ((t.payload as Payload).crm_room_recordings ?? []).flatMap((r) => (r.path ? [r.path as string] : []));
    for (const chunk of chunks(recordings)) await supabaseAdmin.storage.from("room-recordings").remove(chunk);
    await supabaseAdmin.from("crm_trash").delete().eq("id", t.id);
  }
  return { purged: data?.length ?? 0 };
}
