"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getCrm, need, type CrmContext } from "@/lib/crm/agency";
import { checkAnthropic, checkElevenLabs } from "@/lib/crm/calling";
import { sealSecret } from "@/lib/crm/secrets";
import { allowWithin } from "@/lib/rate-limit";
import { editWorkerReady } from "@/lib/edit/dispatch";
import { BUCKET, CLIPS_MIGRATION, clipsMissing, CONTENT_MIGRATION, contentFolder, contentKeys, contentMissing, signOne, soundRows } from "@/lib/content/data";
import { runContentEdit } from "@/lib/content/edit";
import { learnStyle } from "@/lib/content/learn";
import { ffmpegPath, probe } from "@/lib/migz/narration";
import { builtInStyle, MAX_CLIPS, MAX_CUTAWAYS, MAX_SOUND_SECONDS, MAX_SOUNDS, SOUND_TYPES, soundProblem, SOUNDS_MIGRATION, styleLink, videoProblem } from "@/lib/content/types";

// The Content tab's buttons. Every read and write is scoped to the signed-in person's agency.

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const SIGNED_OUT = "Sign in to the CRM again.";
const DAY = 86_400;
const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const note = (s: unknown, max = 2000) => (typeof s === "string" ? s.trim().slice(0, max) : "") || null;
const failed = (e: { code?: string } | null, message: string) => ({ ok: false as const, error: contentMissing(e) ? `Run migration ${CONTENT_MIGRATION} first.` : clipsMissing(e) ? `Run migration ${CLIPS_MIGRATION} first.` : message });
const refresh = () => revalidatePath("/crm/content");

const crm = () => getCrm().catch(() => null);
/** Only files this agency uploaded here. */
const ownFile = (ctx: CrmContext, path: unknown): path is string => typeof path === "string" && new RegExp(`^${contentFolder(ctx.agency.id)}/uploads/[0-9a-f-]{36}\\.(mp4|mov|webm)$`).test(path);

const ownSound = (ctx: CrmContext, path: unknown): path is string => typeof path === "string" && new RegExp(`^${contentFolder(ctx.agency.id)}/sounds/[0-9a-f-]{36}\\.(mp3|wav|m4a)$`).test(path);

async function notReady(ctx: CrmContext): Promise<string | null> {
  if (!(await contentKeys(ctx.agency.id, ctx.agency.is_home))) return "Connect your AI keys first.";
  return null;
}
const noRenderer = () => (editWorkerReady() ? null : "The video renderer isn't connected yet, so nothing can be made.");

/** A one-time link so a video goes straight from the browser to storage. */
export async function startUpload(file: { type: string; size: number }): Promise<Result<{ path: string; signedUrl: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  const problem = videoProblem(file);
  if (problem) return { ok: false, error: problem };
  if (!(await allowWithin(`content-upload:${ctx.agency.id}`, DAY, 300))) return { ok: false, error: "That's a lot of uploads for one day. Try again tomorrow." };
  const ext = { "video/quicktime": "mov", "video/webm": "webm" }[file.type] ?? "mp4";
  const path = `${contentFolder(ctx.agency.id)}/uploads/${crypto.randomUUID()}.${ext}`;
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Couldn't start the upload." };
  return { ok: true, path, signedUrl: data.signedUrl };
}

/** A one-time link for a sound effect. */
export async function startSoundUpload(file: { type: string; size: number }): Promise<Result<{ path: string; signedUrl: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  const problem = soundProblem(file);
  if (problem) return { ok: false, error: problem };
  if (!(await allowWithin(`content-upload:${ctx.agency.id}`, DAY, 300))) return { ok: false, error: "That's a lot of uploads for one day. Try again tomorrow." };
  const path = `${contentFolder(ctx.agency.id)}/sounds/${crypto.randomUUID()}.${SOUND_TYPES[file.type]}`;
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Couldn't start the upload." };
  return { ok: true, path, signedUrl: data.signedUrl };
}

const soundText = (input: { name: string; useWhen: string }) => {
  const name = note(input.name, 60);
  const use_when = note(input.useWhen, 300);
  return !name ? "Give the sound a name." : !use_when ? "Say when it should play." : { name, use_when };
};

/** Saves an uploaded sound effect with the note that says when to play it. */
export async function addSound(input: { path: string; name: string; useWhen: string }): Promise<Result<{ id: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!ownSound(ctx, input.path)) return { ok: false, error: "Upload that sound again." };
  const text = soundText(input);
  const refuse = async (error: string) => {
    await supabaseAdmin.storage.from(BUCKET).remove([input.path]);
    return { ok: false as const, error };
  };
  if (typeof text === "string") return refuse(text);
  const have = await soundRows(ctx.agency.id).catch(() => []);
  if (!have) return refuse(`Run migration ${SOUNDS_MIGRATION} first.`);
  if (have.length >= MAX_SOUNDS) return refuse(`You have ${MAX_SOUNDS} sounds. Delete one first.`);
  const bin = await ffmpegPath();
  const url = await signOne(input.path, 300).catch(() => null);
  if (!bin || !url) return refuse("Couldn't read that sound. Upload it again.");
  const { seconds, hasAudio } = await probe(bin, url);
  if (!seconds || !hasAudio) return refuse("That file isn't a sound we can read.");
  if (seconds > MAX_SOUND_SECONDS) return refuse(`That sound is ${Math.round(seconds)} seconds long. Use one under ${MAX_SOUND_SECONDS} seconds.`);
  const { data, error } = await supabaseAdmin.from("crm_content_sounds").insert({ agency_id: ctx.agency.id, ...text, path: input.path, seconds, created_by: ctx.member.email }).select("id").single();
  if (error || !data) return refuse("Couldn't save the sound.");
  refresh();
  return { ok: true, id: data.id };
}

export async function updateSound(id: string, input: { name: string; useWhen: string }): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that sound." };
  const text = soundText(input);
  if (typeof text === "string") return { ok: false, error: text };
  const { data, error } = await supabaseAdmin.from("crm_content_sounds").update(text).eq("id", id).eq("agency_id", ctx.agency.id).select("id").maybeSingle();
  if (error || !data) return { ok: false, error: "Couldn't save that." };
  refresh();
  return { ok: true };
}

/** Deletes a sound. Finished videos keep it; new versions of them won't have it. */
export async function removeSound(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that sound." };
  const { data } = await supabaseAdmin.from("crm_content_sounds").delete().eq("id", id).eq("agency_id", ctx.agency.id).select("path").maybeSingle();
  if (!data) return { ok: false, error: "Couldn't find that sound." };
  await supabaseAdmin.storage.from(BUCKET).remove([data.path]);
  refresh();
  return { ok: true };
}

/** The picked sounds that are still in this agency's library. */
const pickedSounds = async (ctx: CrmContext, ids: unknown) => (await soundRows(ctx.agency.id, Array.isArray(ids) ? ids.filter(isUuid).slice(0, MAX_SOUNDS) : [])) ?? [];

/** Learns a style from a link or an uploaded example. */
export async function addStyle(input: { url?: string; path?: string }): Promise<Result<{ id: string }>> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  const link = input.path ? null : styleLink(input.url ?? "");
  if (link && !link.ok) return link;
  if (input.path && !ownFile(ctx, input.path)) return { ok: false, error: "Upload that example again." };
  const problem = await notReady(ctx);
  if (problem) return { ok: false, error: problem };
  if (!(await allowWithin(`content-style:${ctx.agency.id}`, DAY, 30))) return { ok: false, error: "That's 30 styles today. Try again tomorrow." };
  const { data, error } = await supabaseAdmin
    .from("crm_content_styles")
    .insert({ agency_id: ctx.agency.id, source_url: link?.ok ? link.url : null, source_path: input.path ?? null, created_by: ctx.member.email })
    .select("id")
    .single();
  if (error || !data) return failed(error, "Couldn't save that style.");
  after(() => learnStyle(data.id, ctx.agency.is_home));
  refresh();
  return { ok: true, id: data.id };
}

export async function retryStyle(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that style." };
  const problem = await notReady(ctx);
  if (problem) return { ok: false, error: problem };
  if (!(await allowWithin(`content-style:${ctx.agency.id}`, DAY, 30))) return { ok: false, error: "That's 30 styles today. Try again tomorrow." };
  const { data } = await supabaseAdmin.from("crm_content_styles").update({ status: "learning", error: null, updated_at: new Date().toISOString() }).eq("id", id).eq("agency_id", ctx.agency.id).eq("status", "failed").select("id").maybeSingle();
  if (!data) return { ok: false, error: "Couldn't find that style." };
  after(() => learnStyle(id, ctx.agency.is_home));
  refresh();
  return { ok: true };
}

export async function renameStyle(id: string, name: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  const clean = note(name, 80);
  if (!clean || !isUuid(id)) return { ok: false, error: "Give the style a name." };
  const { error } = await supabaseAdmin.from("crm_content_styles").update({ name: clean }).eq("id", id).eq("agency_id", ctx.agency.id);
  if (error) return { ok: false, error: "Couldn't rename it." };
  refresh();
  return { ok: true };
}

export async function removeStyle(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that style." };
  const { data } = await supabaseAdmin.from("crm_content_styles").delete().eq("id", id).eq("agency_id", ctx.agency.id).select("thumb_path, source_path").maybeSingle();
  if (!data) return { ok: false, error: "Couldn't find that style." };
  const files = [data.thumb_path, data.source_path].filter((p): p is string => !!p);
  if (files.length) await supabaseAdmin.storage.from(BUCKET).remove(files);
  refresh();
  return { ok: true };
}

async function ownStyle(ctx: CrmContext, id: string | null | undefined) {
  if (!id) return true;
  if (!isUuid(id)) return false;
  const { data } = await supabaseAdmin.from("crm_content_styles").select("id").eq("id", id).eq("agency_id", ctx.agency.id).eq("status", "ready").maybeSingle();
  return !!data;
}

/** Starts editing. `clips` play in the order given; `style` is a built-in style or the id of a learned one. */
export async function makeVideo(input: { clips: string[]; cutaways: string[]; sounds: string[]; style: string; how: string; outcome: string; name: string }): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  const clips = Array.isArray(input.clips) ? input.clips : [];
  const cutaways = Array.isArray(input.cutaways) ? input.cutaways : [];
  if (clips.length > MAX_CLIPS) return { ok: false, error: `Use up to ${MAX_CLIPS} clips.` };
  if (!clips.length || cutaways.length > MAX_CUTAWAYS || ![...clips, ...cutaways].every((c) => ownFile(ctx, c))) return { ok: false, error: "Upload the clips again." };
  const builtIn = builtInStyle(input.style);
  const styleId = builtIn ? null : input.style;
  if (!builtIn && !(await ownStyle(ctx, styleId))) return { ok: false, error: "That style isn't ready. Pick another one." };
  const problem = (await notReady(ctx)) ?? noRenderer();
  if (problem) return { ok: false, error: problem };
  if (!(await allowWithin(`content-video:${ctx.agency.id}`, DAY, 40))) return { ok: false, error: "That's 40 videos today. Try again tomorrow." };
  const sounds = await pickedSounds(ctx, input.sounds);
  const { data, error } = await supabaseAdmin
    .from("crm_content_videos")
    .insert({
      agency_id: ctx.agency.id,
      style_id: styleId,
      title: note(input.name, 80) ?? "Untitled video",
      source_path: clips[0],
      clip_paths: cutaways,
      how: note(input.how),
      outcome: note(input.outcome),
      created_by: ctx.member.email,
      // Left out when they'd be the default, so a plain one-clip video never needs the newer columns
      ...(clips.length > 1 ? { source_paths: clips } : {}),
      ...(builtIn && builtIn !== "natural" ? { built_in: builtIn } : {}),
      ...(sounds.length ? { sound_ids: sounds.map((s) => s.id) } : {}),
    })
    .select("id")
    .single();
  if (error || !data) return failed(error, "Couldn't start the edit.");
  after(() => runContentEdit(data.id, ctx.agency.is_home));
  refresh();
  return { ok: true };
}

/** A new version with something changed: what they wrote, the sounds it uses, or both. The old one stays. */
export async function changeVideo(id: string, change: string, { styleId, sounds: picked }: { styleId?: string | null; sounds?: string[] } = {}): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that video." };
  const { data: v } = await supabaseAdmin.from("crm_content_videos").select("*").eq("id", id).eq("agency_id", ctx.agency.id).maybeSingle();
  if (!v) return { ok: false, error: "Couldn't find that video." };
  const [before, sounds] = await Promise.all([pickedSounds(ctx, v.sound_ids), pickedSounds(ctx, picked ?? v.sound_ids)]);
  const named = (list: typeof sounds, not: typeof sounds) => list.filter((s) => !not.some((x) => x.id === s.id)).map((s) => `“${s.name}”`).join(", ");
  const [added, dropped] = [named(sounds, before), named(before, sounds)];
  const clean = [note(change), added && `Add the sound ${added}.`, dropped && `Take out the sound ${dropped}.`].filter(Boolean).join(" ");
  if (!clean) return { ok: false, error: "Say what to change, or pick a sound." };
  const style = styleId === undefined ? v.style_id : styleId;
  if (styleId !== undefined && !(await ownStyle(ctx, styleId))) return { ok: false, error: "That style isn't ready. Pick another one." };
  const problem = (await notReady(ctx)) ?? noRenderer();
  if (problem) return { ok: false, error: problem };
  if (!(await allowWithin(`content-video:${ctx.agency.id}`, DAY, 40))) return { ok: false, error: "That's 40 videos today. Try again tomorrow." };
  const { data, error } = await supabaseAdmin
    .from("crm_content_videos")
    .insert({ agency_id: ctx.agency.id, style_id: style, parent_id: v.id, title: v.title, source_path: v.source_path, clip_paths: v.clip_paths, how: v.how, outcome: v.outcome, words: v.words, change: clean, created_by: ctx.member.email, ...(v.source_paths?.length ? { source_paths: v.source_paths } : {}), ...(v.built_in && !style ? { built_in: v.built_in } : {}), ...(sounds.length ? { sound_ids: sounds.map((s) => s.id) } : {}) })
    .select("id")
    .single();
  if (error || !data) return failed(error, "Couldn't start the edit.");
  after(() => runContentEdit(data.id, ctx.agency.is_home));
  refresh();
  return { ok: true };
}

export async function retryVideo(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that video." };
  const problem = (await notReady(ctx)) ?? noRenderer();
  if (problem) return { ok: false, error: problem };
  if (!(await allowWithin(`content-video:${ctx.agency.id}`, DAY, 40))) return { ok: false, error: "That's 40 videos today. Try again tomorrow." };
  const { data } = await supabaseAdmin.from("crm_content_videos").update({ status: "planning", error: null, updated_at: new Date().toISOString() }).eq("id", id).eq("agency_id", ctx.agency.id).eq("status", "failed").select("id").maybeSingle();
  if (!data) return { ok: false, error: "Couldn't find that video." };
  after(() => runContentEdit(id, ctx.agency.is_home));
  refresh();
  return { ok: true };
}

/** Deletes a version and its file. The raw footage goes too once no other version uses it. */
export async function removeVideo(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that video." };
  const { data } = await supabaseAdmin.from("crm_content_videos").delete().eq("id", id).eq("agency_id", ctx.agency.id).select("*").maybeSingle();
  if (!data) return { ok: false, error: "Couldn't find that video." };
  const { data: others } = await supabaseAdmin.from("crm_content_videos").select("id").eq("agency_id", ctx.agency.id).eq("source_path", data.source_path).limit(1);
  const files = [data.output_path, ...(others?.length ? [] : [...new Set<string>([data.source_path, ...(data.source_paths ?? []), ...(data.clip_paths ?? [])])])].filter((p): p is string => !!p);
  if (files.length) await supabaseAdmin.storage.from(BUCKET).remove(files);
  refresh();
  return { ok: true };
}

/** "Always do this": the only way a note becomes a rule. */
export async function addRule(rule: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  const clean = note(rule, 500);
  if (!clean) return { ok: false, error: "Write the rule first." };
  const { count } = await supabaseAdmin.from("crm_content_rules").select("id", { count: "exact", head: true }).eq("agency_id", ctx.agency.id);
  if ((count ?? 0) >= 50) return { ok: false, error: "You have 50 rules. Remove one first." };
  const { error } = await supabaseAdmin.from("crm_content_rules").insert({ agency_id: ctx.agency.id, rule: clean, created_by: ctx.member.email });
  if (error) return failed(error, "Couldn't save the rule.");
  refresh();
  return { ok: true };
}

export async function removeRule(id: string): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (!isUuid(id)) return { ok: false, error: "Couldn't find that rule." };
  const { error } = await supabaseAdmin.from("crm_content_rules").delete().eq("id", id).eq("agency_id", ctx.agency.id);
  if (error) return { ok: false, error: "Couldn't remove the rule." };
  refresh();
  return { ok: true };
}

/** Another agency's own keys, checked and then stored encrypted. An empty one keeps what's there. */
export async function saveContentKeys(input: { elevenlabs: string; anthropic: string }): Promise<Result> {
  const ctx = await crm();
  if (!ctx) return { ok: false, error: SIGNED_OUT };
  const denied = need(ctx, "content");
  if (denied) return { ok: false, error: denied };
  if (ctx.agency.is_home) return { ok: false, error: "Anryh Labs' keys are set on the server." };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can add keys." };
  const eleven = note(input.elevenlabs, 200);
  const anthropic = note(input.anthropic, 300);
  if (!eleven && !anthropic) return { ok: false, error: "Paste a key first." };
  if (eleven && /\s/.test(eleven)) return { ok: false, error: "That doesn't look like an ElevenLabs API key." };
  if (anthropic && !/^sk-ant-[\w-]{20,}$/.test(anthropic)) return { ok: false, error: "That doesn't look like a Claude API key. It starts with sk-ant-." };
  const bad = (eleven && (await checkElevenLabs(eleven))) || (anthropic && (await checkAnthropic(anthropic)));
  if (bad) return { ok: false, error: bad };
  const { error } = await supabaseAdmin
    .from("crm_agency_content")
    .upsert({ agency_id: ctx.agency.id, ...(eleven ? { elevenlabs_key_enc: sealSecret(eleven) } : {}), ...(anthropic ? { anthropic_key_enc: sealSecret(anthropic) } : {}), updated_at: new Date().toISOString() });
  if (error) return failed(error, "Couldn't save the keys.");
  refresh();
  if (!(await contentKeys(ctx.agency.id, false))) return { ok: false, error: "Saved. Add the other key too and you're set." };
  return { ok: true };
}
