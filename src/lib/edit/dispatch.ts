import "server-only";
import { spellLikeScript } from "@/lib/edit/words";
import { createHmac, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { callModel, defaultCreateMessage, jsonOf } from "@/lib/migz/router";
import { composeMusic, ffmpegPath, probe } from "@/lib/migz/narration";
import { transcribe } from "@/lib/migz/presenter-edit";
import type { PresenterPlan } from "@/lib/migz/presenter-plan";
import { getPresenter, onCameraLine } from "@/lib/migz/presenter";
import { brandForEdit, googleFontFiles } from "@/lib/edit/brand-scan";
import { buildPlan, H, W, type Box, type EditPlan, type SfxKind } from "@/lib/edit/plan";
import { fixPlan, type Check } from "@/lib/edit/qc";
import { SFX_EXTENSIONS, SFX_STAND_INS } from "@/lib/edit/sfx-library";
import { buildComposition } from "@/lib/edit/composition";
import { MUSIC_LIBRARY, MUSIC_MOODS, musicMood, type MusicMood } from "@/lib/edit/music";
import { parseProof } from "@/lib/landing/proof";

// Hands an edit to the render worker: the talking video transcribed, the face found, the plan built and checked,
// the HyperFrames page written, and the media signed for the worker to download. The worker uploads the finished
// file and calls back (src/app/api/webhooks/render).

const run = promisify(execFile);
export const EDIT_TIMEOUT_MS = 45 * 60_000; // after this, the simple edit takes over

export type EditState = { status: "rendering" | "done" | "failed"; started_at: string; plan_checks?: Check[]; render_checks?: Check[]; stats?: unknown; error?: string; seconds?: number };

/** Saves a file for the edit, failing loudly (a refused upload would otherwise surface as a worker download error). */
async function store(path: string, body: Buffer, contentType: string) {
  const { error } = await supabaseAdmin.storage.from("creatives").upload(path, body, { contentType, upsert: true });
  if (error) throw new Error(`Couldn't store ${path.split("/").pop()}: ${error.message}`);
}

export const editWorkerReady = () => !!process.env.RENDER_WORKER_URL?.trim() && !!process.env.RENDER_WORKER_SECRET?.trim();

export const signRender = (body: string) => createHmac("sha256", process.env.RENDER_WORKER_SECRET ?? "").update(body).digest("hex");
export function validRenderSignature(body: string, signature: string) {
  const a = Buffer.from(signRender(body));
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const editPath = (jobId: string, file: string) => `edits/${jobId}/${file}`;

async function sign(path: string) {
  const { data } = await supabaseAdmin.storage.from("creatives").createSignedUrl(path, 6 * 3600);
  if (!data) throw new Error(`Couldn't sign ${path}`);
  return data.signedUrl;
}

/** Where the face is in the 9:16 frame, from one frame of the talking video (a small vision call). */
export async function findFace(frame: Buffer, agentId: string | null, createMessage = defaultCreateMessage): Promise<Box | null> {
  const res = await callModel({
    task: "creative_traits",
    tier: "haiku",
    agentId,
    runId: null,
    createMessage,
    params: {
      max_tokens: 2000,
      output_config: {
        effort: "low",
        format: {
          type: "json_schema",
          schema: { type: "object", additionalProperties: false, required: ["found", "left", "top", "right", "bottom"], properties: { found: { type: "boolean" }, left: { type: "number" }, top: { type: "number" }, right: { type: "number" }, bottom: { type: "number" } } },
        },
      },
      system: "You locate the speaker's face in a vertical video frame. Give the box from the top of the hair to the chin and ear to ear, as fractions of the image width (left, right) and height (top, bottom), 0 to 1.",
      messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: frame.toString("base64") } }, { type: "text", text: "Where is the face?" }] }],
    },
  });
  const r = jsonOf<{ found: boolean; left: number; top: number; right: number; bottom: number }>(res.message);
  if (!r?.found || r.right <= r.left || r.bottom <= r.top) return null;
  // A little padding: the checks keep text off this box, shadows included
  const pad = 0.03;
  const x = Math.max(0, r.left - pad) * W;
  const y = Math.max(0, r.top - pad) * H;
  return { x, y, w: Math.min(1, r.right + pad) * W - x, h: Math.min(1, r.bottom + pad) * H - y };
}

// Sound effects. Our own library comes first: files uploaded to creatives/system/sfx-library/<kind>/ (by
// scripts/migz/upload-sfx.mts), every file of a kind sent so the edit takes turns between them. A kind with no
// library files falls back to one sound made once with ElevenLabs and kept in storage.
const SFX_LIBRARY = "system/sfx-library";

async function libraryUrls(kind: SfxKind): Promise<string[]> {
  const { data } = await supabaseAdmin.storage.from("creatives").list(`${SFX_LIBRARY}/${kind}`, { limit: 50, sortBy: { column: "name", order: "asc" } });
  const files = (data ?? []).filter((f) => f.id && SFX_EXTENSIONS.test(f.name)).map((f) => `${SFX_LIBRARY}/${kind}/${f.name}`);
  if (!files.length) return [];
  const signed = await supabaseAdmin.storage.from("creatives").createSignedUrls(files, 6 * 3600);
  return (signed.data ?? []).map((s) => s.signedUrl).filter((u): u is string => !!u);
}

// Our library first, then a close kind's library files (a swoosh borrows the whooshes), then the generated sound
export async function sfxUrls(kind: SfxKind): Promise<string[] | string | null> {
  const own = await libraryUrls(kind);
  if (own.length) return own;
  const alt = SFX_STAND_INS.find(([k]) => k === kind)?.[1];
  const borrowed = alt ? await libraryUrls(alt) : [];
  return borrowed.length ? borrowed : sfxUrl(kind);
}

const SFX_PROMPTS: Record<SfxKind, { prompt: string; seconds: number }> = {
  hit: { prompt: "Deep clean cinematic impact, very short, subtle, for the first frame of a premium social video", seconds: 0.8 },
  click: { prompt: "Single sharp clean camera shutter click, very short, crisp", seconds: 0.3 },
  whoosh: { prompt: "Soft airy whoosh, short and smooth, subtle, for a camera zoom in a premium edit", seconds: 0.6 },
  pop: { prompt: "Soft subtle short pop, like a clean UI card appearing on screen", seconds: 0.4 },
  swoosh: { prompt: "Quick smooth swoosh transition, short, clean, not cartoonish", seconds: 0.6 },
  riser: { prompt: "Short tense cinematic riser building for half a second into a reveal, clean", seconds: 0.8 },
  ding: { prompt: "Single bright clean ding, like a soft notification bell, short and pleasant, not cartoonish", seconds: 0.6 },
};

async function sfxUrl(kind: SfxKind): Promise<string | null> {
  const path = `system/sfx/${kind}.mp3`;
  const have = await supabaseAdmin.storage.from("creatives").createSignedUrl(path, 6 * 3600);
  if (have.data) return have.data.signedUrl;
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  const res = await fetch("https://api.elevenlabs.io/v1/sound-generation", {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text: SFX_PROMPTS[kind].prompt, duration_seconds: SFX_PROMPTS[kind].seconds, prompt_influence: 0.6 }),
  }).catch(() => null);
  if (!res?.ok) return null;
  await store(path, Buffer.from(await res.arrayBuffer()), "audio/mpeg");
  return sign(path);
}

// The music for the client's mood: the library track (made once by scripts/migz/make-music.mts), or, for a mood
// with none yet, a new one made now and kept in the library so every later video reuses it. "none": no music.
export async function moodMusicUrl(mood: MusicMood | "none"): Promise<string | null> {
  if (mood === "none") return null;
  const dirPath = `${MUSIC_LIBRARY}/${mood}`;
  const { data } = await supabaseAdmin.storage.from("creatives").list(dirPath, { limit: 20, sortBy: { column: "name", order: "asc" } });
  const tracks = (data ?? []).filter((f) => f.id && /\.mp3$/i.test(f.name));
  if (!tracks.length) {
    const audio = await composeMusic(null, 30, MUSIC_MOODS[mood].prompt);
    await store(`${dirPath}/${mood}-1.mp3`, audio, "audio/mpeg");
    return sign(`${dirPath}/${mood}-1.mp3`);
  }
  // More than one track in a mood: take turns, so a client's videos don't all share one song
  return sign(`${dirPath}/${tracks[Math.floor(Math.random() * tracks.length)].name}`);
}

/**
 * Builds the edit for a presenter video and sends it to the worker. Returns the plan checks, or null (with why)
 * when it can't: then the caller uses the simple edit.
 */
export async function startEdit(job: { id: string; agent_id: string }, plan: PresenterPlan, media: { talkingUrl: string | null; broll: string[]; kinds?: (string | null)[] }, company: string): Promise<{ started: true; checks: Check[] } | { started: false; reason: string }> {
  const bin = await ffmpegPath();
  if (!bin) return { started: false, reason: "ffmpeg isn't available here" };
  const dir = await mkdtemp(join(tmpdir(), "edit-"));
  try {
    // The talking video, kept where the worker can read it
    let talk: Buffer;
    if (plan.mode === "film") {
      const { data, error } = await supabaseAdmin.storage.from("creatives").download(plan.film_path!);
      if (error || !data) throw new Error("Couldn't read the recording");
      talk = Buffer.from(await data.arrayBuffer());
    } else {
      if (!media.talkingUrl) throw new Error("The talking video is missing");
      const res = await fetch(media.talkingUrl);
      if (!res.ok) throw new Error("Couldn't download the talking video");
      talk = Buffer.from(await res.arrayBuffer());
    }
    const talkFile = join(dir, "talk.mp4");
    await writeFile(talkFile, talk);
    const src = await probe(bin, talkFile);
    if (!src.hasAudio || !src.seconds) throw new Error("The talking video has no sound");
    await store(editPath(job.id, "talk.mp4"), talk, "video/mp4");

    // What was said, and where the face is
    const [words, face] = await Promise.all([
      // The AI voice read our script word for word: spell what was heard the way the script spells it
      transcribe(talk).then((heard) => (plan.mode === "ai" && plan.script ? spellLikeScript(heard, plan.script) : heard)),
      (async () => {
        const f = join(dir, "face.jpg");
        await run(bin, ["-loglevel", "error", "-y", "-ss", String(Math.min(1, src.seconds! / 2)), "-i", talkFile, "-frames:v", "1", "-vf", `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},scale=540:960`, "-q:v", "4", f], { timeout: 30_000 });
        return findFace(await readFile(f), job.agent_id).catch(() => null);
      })(),
    ]);
    if (words.length < 8) return { started: false, reason: "Too little speech to edit" };

    // The brand and the facts the roofer gave
    const { brand, row } = await brandForEdit(job.agent_id);
    const presenter = await getPresenter(job.agent_id);
    const { data: owner } = await supabaseAdmin.from("agents").select("service_area").eq("id", job.agent_id).maybeSingle();
    const area = (owner?.service_area as string | null | undefined) ?? null;
    const proof = parseProof(row?.proof);
    const certifications = row?.certifications.length ? row.certifications : plan.badge ? [plan.badge] : [];
    const names = [company, ...plan.towns, ...certifications, ...(onCameraLine(presenter ?? null)?.split(",")[0] ? [onCameraLine(presenter ?? null)!.split(",")[0]] : [])];
    const built = buildPlan({
      words,
      sourceSeconds: src.seconds,
      sourceHeight: Math.min(src.width ?? 1080, src.height ?? 1920) >= 1080 ? 1080 : 720,
      face,
      broll: media.broll.length,
      brollKinds: media.kinds,
      hook: plan.callout ?? null,
      towns: plan.towns,
      deals: row?.deals.length ? row.deals : plan.offer ? [plan.offer] : [],
      offer: plan.lead_offer ?? null,
      person: presenter?.on_camera_name ? { name: presenter.on_camera_name, role: presenter.on_camera_role ?? null } : null,
      company,
      area: area ?? null,
      certifications,
      license: row?.license ?? null,
      warranties: row?.warranties ?? [],
      names,
      hasLogo: !!brand.logoUrl,
      reviews: proof.rating || proof.reviews ? { rating: proof.rating, count: proof.reviews } : null,
    });
    const { plan: edit, checks } = fixPlan(built, { face, names, sourceWords: words });
    const failed = checks.filter((c) => !c.pass);
    if (failed.length) return { started: false, reason: `Plan checks failed: ${failed.map((c) => `${c.name} (${c.detail})`).join("; ")}` };

    // Music, sound effects and fonts
    const kinds = [...new Set(edit.sfx.map((s) => s.kind))];
    const [music, sfx, heading, body] = await Promise.all([
      moodMusicUrl(musicMood(row?.music_mood)).catch(() => null),
      Promise.all(kinds.map(async (k) => [k, await sfxUrls(k).catch(() => null)] as const)),
      googleFontFiles(brand.headingFont),
      brand.bodyFont === brand.headingFont ? Promise.resolve([]) : googleFontFiles(brand.bodyFont),
    ]);
    const musicUrl = music;
    const headingFiles = heading.filter((f) => f.weight >= 700);
    const bodyFiles = (brand.bodyFont === brand.headingFont ? heading : body).filter((f) => [300, 400, 700].includes(f.weight));
    const fonts = [...headingFiles.map((f) => ({ file: `heading-${f.weight}.woff2`, url: f.url })), ...bodyFiles.map((f) => ({ file: `body-${f.weight}.woff2`, url: f.url }))];
    const html = buildComposition(edit, brand, { headingWeights: headingFiles.map((f) => f.weight), bodyWeights: bodyFiles.map((f) => f.weight), hasLogo: !!brand.logoUrl, brollCount: edit.broll.length });

    // Where the worker puts the finished file, and where it reports
    const { data: upload, error: upErr } = await supabaseAdmin.storage.from("creatives").createSignedUploadUrl(editPath(job.id, "final.mp4"), { upsert: true });
    if (upErr || !upload) throw new Error(`Couldn't make the upload link: ${upErr?.message}`);
    const base = process.env.APP_URL?.replace(/\/$/, "");
    if (!base) return { started: false, reason: "APP_URL is not set (the worker has nowhere to report)" };
    const payload = {
      jobId: job.id,
      fps: edit.fps,
      seconds: edit.seconds,
      segments: edit.segments,
      html,
      sfx: edit.sfx,
      musicEnd: edit.musicEnd,
      matte: edit.matte,
      fonts,
      media: {
        talk: await sign(editPath(job.id, "talk.mp4")),
        broll: edit.broll.map((b) => media.broll[b.clip ?? b.index] ?? media.broll[0]),
        logo: brand.logoUrl ?? null,
        music: musicUrl,
        sfx: Object.fromEntries(sfx.filter(([, u]) => u)),
      },
      upload: upload.signedUrl,
      callback: `${base}/api/webhooks/render`,
    };
    const res = await fetch(`${process.env.RENDER_WORKER_URL!.replace(/\/$/, "")}/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RENDER_WORKER_SECRET}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { started: false, reason: `The render worker refused the job (${res.status})` };
    await store(editPath(job.id, "plan.json"), Buffer.from(JSON.stringify(edit)), "application/json");
    return { started: true, checks };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The finished edit from storage, and its temporary files removed. */
export async function takeFinishedEdit(jobId: string): Promise<Buffer | null> {
  const { data } = await supabaseAdmin.storage.from("creatives").download(editPath(jobId, "final.mp4"));
  if (!data) return null;
  return Buffer.from(await data.arrayBuffer());
}

export async function cleanEdit(jobId: string) {
  const { data } = await supabaseAdmin.storage.from("creatives").list(`edits/${jobId}`);
  if (data?.length) await supabaseAdmin.storage.from("creatives").remove(data.map((f) => editPath(jobId, f.name)));
}

export type { EditPlan };
