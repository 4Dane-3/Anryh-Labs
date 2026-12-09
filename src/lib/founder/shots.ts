import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Agent } from "@/lib/booking/data";
import { callModel, defaultCreateMessage, jsonOf } from "@/lib/migz/router";
import { getPresenter } from "@/lib/migz/presenter";
import { defaultShots, FRAMINGS, MAX_SHOTS, MIN_SHOTS, SHOTS_SCHEMA, shotStatusFrom, validateShots, type ClipStatus, type ShotContext, type ShotDraft, type ShotStatus } from "@/lib/founder/shots-core";

// The founder footage studio: a clinic's shot list, made once (6 to 8 shots) by Sonnet from what we know about
// them, or the fixed default list when that call fails. The clips they film for each shot, and what staff said.

export type FounderShot = ShotDraft & { id: string; agent_id: string; position: number; status: ShotStatus; staff_note: string | null; created_at: string; updated_at: string };
export type FounderClip = { id: string; shot_id: string; agent_id: string; storage_path: string; mime: string; size: number; status: ClipStatus; staff_note: string | null; created_at: string };

/** The table is missing until migration 20270101000000 runs. */
export const FOUNDER_MIGRATION = "Run migration 20270101000000_founder_shots.sql first.";
export const isMissingTable = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /founder_(shots|clips)/.test(e.message ?? ""));

const SYSTEM = `You plan a founder-led video shoot for a hair transplant clinic's Facebook and Instagram Reels ads. The surgeon or clinic owner films themselves on a phone; our editors cut the clips into ads.

Return ${MIN_SHOTS} to ${MAX_SHOTS} shots that together give the editors variety: different looks (white coat, scrubs, smart casual), framings, settings around the clinic and moods. Each shot:
- title: 2 to 4 words naming the moment ("The welcome", "Why I do this").
- look: what to wear, concretely.
- framing: one of ${FRAMINGS.map((f) => `"${f}"`).join(", ")}, or a close variation.
- vibe: the mood in a few words.
- setting: where in the clinic to film it.
- line: one or two sentences to say to camera, under 35 words, written to be SPOKEN in first person: contractions, plain words, the way a doctor talks to one person in a consult. Talk about the clinic, the team and the procedure. Use only the facts given (never invent awards, numbers, prices or years). One shot introduces them by name and role; one ends with "book a free consultation" and "Tap Learn More".
- tips: 1 or 2 practical tips specific to this shot (who should hold the phone, what to keep out of frame). General tips (vertical, window light, eye level, 3 takes) are added for you.

Health ad rules, never broken: never say or imply anything about the viewer's hair or appearance ("your thinning hair", "are you going bald"), never make them feel bad about how they look, no before-and-after, never promise or guarantee results, no financing or payments, adults only. Keep patients and their records out of every shot.`;

function contextFor(agent: Agent, p: Awaited<ReturnType<typeof getPresenter>>): ShotContext {
  return { clinic: agent.full_name, name: p?.on_camera_name ?? null, role: p?.on_camera_role ?? null, area: p?.towns?.[0] ?? agent.service_area ?? null };
}

/** Sonnet's shot list for this clinic, or the default list when the call fails or its answer can't be used. */
export async function generateShots(agent: Agent): Promise<{ shots: ShotDraft[]; source: "model" | "default" }> {
  const p = await getPresenter(agent.id).catch(() => null);
  const ctx = contextFor(agent, p);
  try {
    const { message } = await callModel({
      task: "founder_shots",
      tier: "sonnet",
      agentId: agent.id,
      runId: null,
      createMessage: defaultCreateMessage,
      params: {
        max_tokens: 6000,
        output_config: { effort: "low", format: { type: "json_schema", schema: SHOTS_SCHEMA } },
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: JSON.stringify({ clinic: ctx.clinic, on_camera: ctx.name ? `${ctx.name}${ctx.role ? `, ${ctx.role}` : ""}` : "the lead surgeon (no name given: don't make one up)", area: ctx.area }) }],
      },
    });
    const shots = validateShots(jsonOf(message));
    if (shots) return { shots, source: "model" };
    console.error("founder shots: unusable answer, using the defaults", agent.id);
  } catch (e) {
    console.error("founder shots failed, using the defaults", agent.id, e instanceof Error ? e.message : e);
  }
  return { shots: validateShots(defaultShots(ctx))!, source: "default" };
}

export async function listShots(agentId: string) {
  const { data, error } = await supabaseAdmin.from("founder_shots").select("*").eq("agent_id", agentId).order("position");
  if (error) throw Object.assign(new Error(isMissingTable(error) ? FOUNDER_MIGRATION : error.message), { code: error.code });
  return (data ?? []) as FounderShot[];
}

export async function listClips(agentId: string) {
  const { data, error } = await supabaseAdmin.from("founder_clips").select("*").eq("agent_id", agentId).order("created_at", { ascending: false });
  if (error) throw new Error(isMissingTable(error) ? FOUNDER_MIGRATION : error.message);
  return (data ?? []) as FounderClip[];
}

/** The client's shot list, made the first time it's asked for. Two requests at once never make two lists. */
export async function ensureShots(agent: Agent): Promise<FounderShot[]> {
  const have = await listShots(agent.id);
  if (have.length) return have;
  const { shots } = await generateShots(agent);
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin.from("founder_shots").upsert(
    shots.map((s, i) => ({ ...s, agent_id: agent.id, position: i + 1, status: "todo", created_at: now, updated_at: now })),
    { onConflict: "agent_id,position", ignoreDuplicates: true },
  );
  if (error) throw new Error(isMissingTable(error) ? FOUNDER_MIGRATION : error.message);
  return listShots(agent.id);
}

/** Recomputes a shot's status from its clips (after an upload or a staff review). Keeps the shot's staff note in step. */
export async function refreshShotStatus(shotId: string) {
  const { data: clips } = await supabaseAdmin.from("founder_clips").select("status, staff_note, created_at").eq("shot_id", shotId);
  const list = (clips ?? []) as { status: ClipStatus; staff_note: string | null; created_at: string }[];
  const status = shotStatusFrom(list);
  const newest = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const note = status === "retake" ? (newest?.staff_note ?? null) : status === "approved" ? (list.find((c) => c.status === "usable")?.staff_note ?? null) : null;
  await supabaseAdmin.from("founder_shots").update({ status, staff_note: note, updated_at: new Date().toISOString() }).eq("id", shotId);
  return status;
}
