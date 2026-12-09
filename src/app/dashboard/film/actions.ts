"use server";

import { revalidatePath } from "next/cache";
import { requireAgent } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { alertAdmin } from "@/lib/migz/slack";
import { clipProblem } from "@/lib/founder/shots-core";
import { FOUNDER_MIGRATION, isMissingTable, refreshShotStatus } from "@/lib/founder/shots";

// "Film for us": the client uploads a take for a shot straight to Storage (a signed upload URL, like every other
// upload), then we record it as a clip for staff to review.

type Result = { ok: true } | { ok: false; error: string };

const safeName = (name: string) => name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/-+/g, "-").slice(-60);

async function ownShot(agentId: string, shotId: string) {
  const { data, error } = await supabaseAdmin.from("founder_shots").select("id, title, position").eq("id", shotId).eq("agent_id", agentId).maybeSingle();
  if (error) return { error: isMissingTable(error) ? FOUNDER_MIGRATION : "Couldn't find that shot." };
  if (!data) return { error: "Couldn't find that shot." };
  return { shot: data as { id: string; title: string; position: number } };
}

/** A one-time signed URL for a take; the video goes straight from their phone to Storage. */
export async function startClipUpload(shotId: string, file: { name: string; type: string; size: number }): Promise<{ ok: true; path: string; signedUrl: string } | { ok: false; error: string }> {
  const agent = await requireAgent();
  const problem = clipProblem(file);
  if (problem) return { ok: false, error: problem };
  const found = await ownShot(agent.id, shotId);
  if (!found.shot) return { ok: false, error: found.error! };
  const path = `${agent.id}/founder-${shotId.slice(0, 8)}-${crypto.randomUUID()}-${safeName(file.name) || "clip.mp4"}`;
  const { data, error } = await supabaseAdmin.storage.from("creatives").createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Couldn't start the upload." };
  return { ok: true, path, signedUrl: data.signedUrl };
}

/** Records a take the browser just uploaded. */
export async function confirmClipUpload(shotId: string, file: { path: string; type: string; size: number }): Promise<Result> {
  const agent = await requireAgent();
  if (!file.path.startsWith(`${agent.id}/founder-`) || clipProblem(file)) return { ok: false, error: "Invalid upload." };
  const found = await ownShot(agent.id, shotId);
  if (!found.shot) return { ok: false, error: found.error! };
  const { error } = await supabaseAdmin.from("founder_clips").insert({ shot_id: shotId, agent_id: agent.id, storage_path: file.path, mime: file.type, size: Math.max(0, Math.floor(file.size)) });
  if (error) return { ok: false, error: "Uploaded, but couldn't save it. Try again." };
  await refreshShotStatus(shotId);
  await alertAdmin(`*New founder footage* from ${agent.full_name}: shot ${found.shot.position}, "${found.shot.title}". Review it in their account.`).catch(() => {});
  revalidatePath("/dashboard/film");
  return { ok: true };
}

/** Takes back a take staff haven't reviewed yet (the file is deleted too). */
export async function removeClip(clipId: string): Promise<Result> {
  const agent = await requireAgent();
  const { data } = await supabaseAdmin.from("founder_clips").delete().eq("id", clipId).eq("agent_id", agent.id).eq("status", "received").select("shot_id, storage_path").maybeSingle();
  if (!data) return { ok: false, error: "Couldn't remove that take." };
  await supabaseAdmin.storage.from("creatives").remove([data.storage_path]);
  await refreshShotStatus(data.shot_id);
  revalidatePath("/dashboard/film");
  return { ok: true };
}
