import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { callingForAgency, type CallingConfig } from "@/lib/crm/calling";
import { createMessageFor } from "@/lib/crm/call-notes";
import { openSecret } from "@/lib/crm/secrets";
import { editWorkerReady } from "@/lib/edit/dispatch";
import type { CreateMessage } from "@/lib/migz/router";
import { recipeTags, type Recipe } from "@/lib/content/recipe";
import { builtInStyle, MAX_SOUNDS, type ContentStatus, type ContentStyle, type ContentSound, type ContentVideo, type ContentRule } from "@/lib/content/types";

// Reads for the Content tab, always for one agency, and whose keys its work runs on.

export const BUCKET = "creatives";
export const CONTENT_MIGRATION = "20270108000000_crm_content.sql";
export const CLIPS_MIGRATION = "20270117000000_crm_content_clips.sql";
export const contentFolder = (agencyId: string) => `crm-content/${agencyId}`;
export const contentMissing = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205");
/** The clip order and built-in style columns aren't there yet. One-clip Natural videos work without them. */
export const clipsMissing = (e: { code?: string } | null) => !!e && (e.code === "42703" || e.code === "PGRST204");

/** Work that never came back (a function that was cut off, a renderer that restarted) is marked failed on the next look. */
const STUCK_MS = { learning: 10 * 60_000, planning: 10 * 60_000, rendering: 90 * 60_000 } as const;

export type ContentKeys = { eleven: string; createMessage: CreateMessage };

/**
 * Whose ElevenLabs (speech to text) and Anthropic keys an agency's work runs on: Anryh Labs' own for Anryh Labs, else
 * the agency's, from its Calling settings or the Content tab. Each is null while it's missing.
 */
export async function aiKeys(agencyId: string, isHome: boolean): Promise<{ eleven: string | null; createMessage: CreateMessage | null; /** Claude's key itself, "env" for ours */ claude: "env" | { apiKey: string } | null }> {
  if (isHome) return { eleven: process.env.ELEVENLABS_API_KEY?.trim() || null, createMessage: process.env.ANTHROPIC_API_KEY ? createMessageFor({ writeUp: "env" } as CallingConfig) : null, claude: process.env.ANTHROPIC_API_KEY ? "env" : null };
  const [calling, { data }] = await Promise.all([callingForAgency(agencyId).catch(() => null), supabaseAdmin.from("crm_agency_content").select("elevenlabs_key_enc, anthropic_key_enc").eq("agency_id", agencyId).maybeSingle()]);
  const own = openSecret(data?.anthropic_key_enc);
  const writeUp = own ? { apiKey: own } : (calling?.writeUp ?? null);
  // Never fall through to our key for another agency
  const claude = writeUp === "env" ? null : writeUp;
  return { eleven: openSecret(data?.elevenlabs_key_enc) ?? calling?.eleven ?? null, createMessage: claude && createMessageFor({ writeUp: claude } as CallingConfig), claude };
}

/** Both keys, which a video needs (transcript and decisions). Null while one is missing. */
export async function contentKeys(agencyId: string, isHome: boolean): Promise<ContentKeys | null> {
  const { eleven, createMessage } = await aiKeys(agencyId, isHome);
  return eleven && createMessage ? { eleven, createMessage } : null;
}

async function signed(paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(paths, 12 * 3600);
  return new Map((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path!, d.signedUrl!]));
}

export async function signOne(path: string, seconds = 6 * 3600) {
  const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(path, seconds);
  if (!data) throw new Error("Couldn't open that file.");
  return data.signedUrl;
}

const VIDEO_COLUMNS = "id, style_id, parent_id, title, how, outcome, change, status, summary, couldnt, output_path, error, created_by, created_at, updated_at";
type VideoRow = { id: string; style_id: string | null; parent_id: string | null; title: string; how: string | null; outcome: string | null; change: string | null; status: ContentVideo["status"]; summary: string | null; couldnt: string[] | null; output_path: string | null; error: string | null; created_by: string | null; created_at: string; updated_at: string; source_paths?: string[]; built_in?: string | null; sound_ids?: string[] };

export type ContentPageData = { ready: boolean; status: ContentStatus; styles: ContentStyle[]; videos: ContentVideo[]; rules: ContentRule[]; /** null until their migration is run */ sounds: ContentSound[] | null };

export type SoundRow = { id: string; name: string; use_when: string; path: string; seconds: number };
/** An agency's own sounds, oldest first; with `ids`, only those. Null when the table isn't there yet. */
export async function soundRows(agencyId: string, ids?: string[]): Promise<SoundRow[] | null> {
  if (ids && !ids.length) return [];
  const all = supabaseAdmin.from("crm_content_sounds").select("id, name, use_when, path, seconds").eq("agency_id", agencyId);
  const { data, error } = await (ids ? all.in("id", ids) : all).order("created_at").limit(MAX_SOUNDS);
  if (contentMissing(error)) return null;
  if (error) throw new Error(error.message);
  return data;
}

export async function getContentPage(agencyId: string, isHome: boolean): Promise<ContentPageData> {
  const status: ContentStatus = { keys: false, renderer: editWorkerReady() };
  const s = supabaseAdmin;
  const videoRows = (columns: string) => s.from("crm_content_videos").select(columns).eq("agency_id", agencyId).order("created_at", { ascending: false }).limit(60).overrideTypes<VideoRow[], { merge: false }>();
  const [styles, videos, rules, sounds] = await Promise.all([
    s.from("crm_content_styles").select("id, name, source_url, status, recipe, summary, not_copied, thumb_path, error, updated_at").eq("agency_id", agencyId).order("created_at", { ascending: false }).limit(60),
    videoRows(`${VIDEO_COLUMNS}, source_paths, built_in, sound_ids`)
      .then((r) => (clipsMissing(r.error) ? videoRows(`${VIDEO_COLUMNS}, source_paths, built_in`) : r))
      .then((r) => (clipsMissing(r.error) ? videoRows(VIDEO_COLUMNS) : r)),
    s.from("crm_content_rules").select("id, rule").eq("agency_id", agencyId).order("created_at").limit(50),
    soundRows(agencyId),
  ]);
  if ([styles, videos, rules].some((r) => contentMissing(r.error))) return { ready: false, status, styles: [], videos: [], rules: [], sounds: null };
  for (const r of [styles, videos, rules]) if (r.error) throw new Error(r.error.message);
  status.keys = !!(await contentKeys(agencyId, isHome));

  const stuck = (r: { status: string; updated_at: string }) => r.status in STUCK_MS && Date.now() - Date.parse(r.updated_at) > STUCK_MS[r.status as keyof typeof STUCK_MS];
  const gaveUp = "This took too long and stopped. Try again.";
  for (const [table, rows] of [["crm_content_styles", styles.data], ["crm_content_videos", videos.data]] as const) {
    for (const row of (rows ?? []) as { id: string; status: string; updated_at: string; error: string | null }[]) {
      if (!stuck(row)) continue;
      await s.from(table).update({ status: "failed", error: gaveUp, updated_at: new Date().toISOString() }).eq("id", row.id).eq("status", row.status);
      Object.assign(row, { status: "failed", error: gaveUp });
    }
  }

  const urls = await signed([...(styles.data ?? []).map((x) => x.thumb_path), ...(videos.data ?? []).filter((v) => v.status === "done").map((v) => v.output_path), ...(sounds ?? []).map((x) => x.path)].filter((p): p is string => !!p));
  return {
    ready: true,
    status,
    styles: (styles.data ?? []).map((x) => ({ id: x.id, name: x.name, sourceUrl: x.source_url, status: x.status, summary: x.summary, tags: x.recipe ? recipeTags(x.recipe as Recipe) : [], notCopied: x.not_copied ?? [], thumb: urls.get(x.thumb_path ?? "") ?? null, error: x.error })),
    videos: (videos.data ?? []).map((v) => ({ id: v.id, styleId: v.style_id, builtIn: builtInStyle(v.built_in) ?? "natural", clips: v.source_paths?.length || 1, sounds: v.sound_ids ?? [], parentId: v.parent_id, title: v.title, how: v.how, outcome: v.outcome, change: v.change, status: v.status, summary: v.summary, couldnt: v.couldnt ?? [], url: urls.get(v.output_path ?? "") ?? null, error: v.error, by: v.created_by, at: v.created_at })),
    rules: (rules.data ?? []) as ContentRule[],
    sounds: sounds?.map((x) => ({ id: x.id, name: x.name, useWhen: x.use_when, seconds: x.seconds, url: urls.get(x.path) ?? null })) ?? null,
  };
}
