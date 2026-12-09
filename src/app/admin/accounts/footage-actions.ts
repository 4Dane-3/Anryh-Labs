"use server";

import { revalidatePath } from "next/cache";
import { isAnryhAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Agent } from "@/lib/booking/data";
import { startPresenterVideo } from "@/lib/migz/presenter";
import { isClinic } from "@/lib/verticals";
import { ensureShots, FOUNDER_MIGRATION, isMissingTable, listClips, listShots, refreshShotStatus } from "@/lib/founder/shots";
import type { ClipStatus, ShotStatus } from "@/lib/founder/shots-core";

// Staff review of a client's founder footage (FootageReview): every clip by shot, Usable or Retake with a note,
// and a founder video from a usable clip. Usable clips feed the film-it-yourself presenter pipeline: the newest
// usable clip becomes the presenter's recording (agent_presenters.film_path).

export type ReviewClip = { id: string; status: ClipStatus; staffNote: string | null; createdAt: string; mime: string; size: number; url: string | null; path: string };
export type ReviewShot = { id: string; position: number; title: string; framing: string; look: string; setting: string; line: string; status: ShotStatus; clips: ReviewClip[] };
export type Footage = { clinic: boolean; shots: ReviewShot[]; filmPath: string | null };

type Fail = { ok: false; error: string };
const NOT_STAFF: Fail = { ok: false, error: "Staff only." };

async function agentById(agentId: string) {
  const { data } = await supabaseAdmin.from("agents").select("*").eq("id", agentId).maybeSingle();
  return (data as Agent | null) ?? null;
}

/** Shots and clips for a client, with signed URLs to play the clips. Makes the shot list if they have none yet. */
export async function getFootage(agentId: string): Promise<{ ok: true; footage: Footage } | Fail> {
  if (!(await isAnryhAdmin())) return NOT_STAFF;
  const agent = await agentById(agentId);
  if (!agent) return { ok: false, error: "No such client." };
  try {
    const [shots, clips, { data: presenter }] = await Promise.all([
      isClinic(agent) ? ensureShots(agent) : listShots(agent.id),
      listClips(agent.id),
      supabaseAdmin.from("agent_presenters").select("film_path").eq("agent_id", agent.id).maybeSingle(),
    ]);
    const { data: signed } = clips.length ? await supabaseAdmin.storage.from("creatives").createSignedUrls(clips.map((c) => c.storage_path), 3600) : { data: [] };
    const urlByPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    return {
      ok: true,
      footage: {
        clinic: isClinic(agent),
        filmPath: (presenter?.film_path as string | null | undefined) ?? null,
        shots: shots.map((s) => ({
          id: s.id,
          position: s.position,
          title: s.title,
          framing: s.framing,
          look: s.look,
          setting: s.setting,
          line: s.line,
          status: s.status,
          clips: clips
            .filter((c) => c.shot_id === s.id)
            .map((c) => ({ id: c.id, status: c.status, staffNote: c.staff_note, createdAt: c.created_at, mime: c.mime, size: c.size, path: c.storage_path, url: urlByPath.get(c.storage_path) ?? null })),
        })),
      },
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the footage." };
  }
}

/** Makes a clip the presenter's recording, so film-it-yourself videos (theirs and Migz's) use it. */
async function setAsFilm(agentId: string, path: string) {
  const now = new Date().toISOString();
  const { data: row } = await supabaseAdmin.from("agent_presenters").select("agent_id").eq("agent_id", agentId).maybeSingle();
  const { error } = row
    ? await supabaseAdmin.from("agent_presenters").update({ film_path: path, updated_at: now }).eq("agent_id", agentId)
    : await supabaseAdmin.from("agent_presenters").insert({ agent_id: agentId, mode: "film", film_path: path, updated_at: now });
  if (error) throw new Error(error.message);
}

/** Usable or Retake, with a note for the client. A usable clip becomes their presenter recording. */
export async function reviewClip(clipId: string, status: "usable" | "retake", note: string): Promise<{ ok: true } | Fail> {
  if (!(await isAnryhAdmin())) return NOT_STAFF;
  if (status !== "usable" && status !== "retake") return { ok: false, error: "Pick Usable or Retake." };
  const staffNote = note.trim().slice(0, 500) || null;
  if (status === "retake" && !staffNote) return { ok: false, error: "Say what to change, so they know what to film." };
  const { data: clip, error } = await supabaseAdmin.from("founder_clips").update({ status, staff_note: staffNote }).eq("id", clipId).select("shot_id, agent_id, storage_path").maybeSingle();
  if (error) return { ok: false, error: isMissingTable(error) ? FOUNDER_MIGRATION : "Couldn't save that." };
  if (!clip) return { ok: false, error: "That clip is gone." };
  await refreshShotStatus(clip.shot_id);
  if (status === "usable") {
    try {
      await setAsFilm(clip.agent_id, clip.storage_path);
    } catch (e) {
      return { ok: false, error: `Marked usable, but couldn't make it their recording: ${e instanceof Error ? e.message : e}` };
    }
  }
  revalidatePath("/dashboard/film");
  return { ok: true };
}

/**
 * A founder video from a usable clip, through the presenter pipeline (startPresenterVideo, what makePresenterVideo
 * runs for the client). Starts a real generation.
 */
export async function makeFounderVideo(agentId: string, clipId: string): Promise<{ ok: true; message: string } | Fail> {
  if (!(await isAnryhAdmin())) return NOT_STAFF;
  const agent = await agentById(agentId);
  if (!agent) return { ok: false, error: "No such client." };
  const { data: clip } = await supabaseAdmin.from("founder_clips").select("storage_path, status").eq("id", clipId).eq("agent_id", agentId).maybeSingle();
  if (!clip) return { ok: false, error: "Pick one of their clips." };
  if (clip.status !== "usable") return { ok: false, error: "Mark the clip usable first." };
  try {
    await setAsFilm(agentId, clip.storage_path);
    await startPresenterVideo(agent, { filmPath: clip.storage_path });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't start the video." };
  }
  revalidatePath("/dashboard/creatives");
  return { ok: true, message: "Started. The video shows up in their Creatives for approval when it's ready." };
}
