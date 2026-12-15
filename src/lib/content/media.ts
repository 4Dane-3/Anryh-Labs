import "server-only";
import { execFile } from "node:child_process";
import { lookup } from "node:dns/promises";
import { createWriteStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { apifyReady, datasetItems, finished, getRun, startRun } from "@/lib/apify";
import { publicSiteUrl } from "@/lib/edit/brand-scan";
import type { Word } from "@/lib/edit/words";

// Getting video in: example links, frames for Claude to look at, and the transcript.

const run = promisify(execFile);
const MAX_EXAMPLE_BYTES = 200 * 1024 * 1024;

function privateAddress(ip: string) {
  const v4 = ip.replace(/^::ffff:/i, "");
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19));
  }
  return !/^[23]/.test(ip); // IPv6: only global unicast
}

/**
 * Downloads a video to a file. For a link someone pasted, every redirect is checked so it can't reach a private
 * address; `ours` is a signed link to our own storage.
 */
export async function downloadVideo(link: string, file: string, ours = false) {
  let next = link;
  for (let hop = 0; hop < 5; hop++) {
    const u = ours ? new URL(next) : publicSiteUrl(next);
    if (!u) throw new Error("That link can't be opened.");
    if (!ours) {
      const addresses = await lookup(u.hostname, { all: true }).catch(() => []);
      if (!addresses.length || addresses.some((a) => privateAddress(a.address))) throw new Error("That link can't be opened.");
    }
    const res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(90_000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      next = new URL(res.headers.get("location")!, u).toString();
      continue;
    }
    if (!res.ok || !res.body) throw new Error("That link didn't give us a video.");
    let bytes = 0;
    const cap = new Transform({
      transform(chunk, _e, done) {
        bytes += chunk.length;
        done(bytes > MAX_EXAMPLE_BYTES ? new Error("That example is too big. Use one under 200 MB.") : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), cap, createWriteStream(file));
    return;
  }
  throw new Error("That link redirects too many times.");
}

/** The video file behind a public Instagram post. Meta pages only ever go through Apify (see lib/apify.ts). */
export async function instagramVideoUrl(post: string): Promise<string> {
  if (!apifyReady()) throw new Error("Instagram links aren't connected yet. Save the video and drop the file instead.");
  let r = await startRun("apify/instagram-scraper", { directUrls: [post], resultsType: "posts", resultsLimit: 1, addParentData: false }, { maxUsd: 0.1, maxItems: 1, timeoutSecs: 120 });
  const until = Date.now() + 130_000;
  while (!finished(r.status) && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 3000));
    r = await getRun(r.id);
  }
  const [item] = await datasetItems<{ videoUrl?: string }>(r.defaultDatasetId, 1);
  if (!item?.videoUrl) throw new Error("Couldn't get that reel. It may be private. Save the video and drop the file instead.");
  return item.videoUrl;
}

/** One frame as a JPEG, or null past the end. `input` is a file or a signed URL (ffmpeg only fetches what it needs). */
export async function frameAt(bin: string, input: string, t: number, out: string, vf = "scale=480:-2"): Promise<Buffer | null> {
  await run(bin, ["-loglevel", "error", "-y", "-ss", t.toFixed(2), "-i", input, "-frames:v", "1", "-vf", vf, "-q:v", "4", out], { timeout: 45_000 }).catch(() => null);
  return readFile(out).catch(() => null);
}

/** A strip of frames in reading order, `fps` apart, for seeing how something moves. */
export async function strip(bin: string, input: string, from: number, fps: number, cols: number, rows: number, out: string): Promise<Buffer | null> {
  await run(bin, ["-loglevel", "error", "-y", "-ss", from.toFixed(2), "-t", ((cols * rows) / fps).toFixed(2), "-i", input, "-frames:v", "1", "-vf", `fps=${fps},scale=300:-2,tile=${cols}x${rows}`, "-q:v", "4", out], { timeout: 60_000 }).catch(() => null);
  return readFile(out).catch(() => null);
}

/** When the picture changes to a different shot, in seconds. */
export async function shotChanges(bin: string, file: string): Promise<number[]> {
  const r = await run(bin, ["-hide_banner", "-nostats", "-i", file, "-an", "-vf", "scale=240:-2,select='gt(scene,0.22)',metadata=print:key=lavfi.scene_score:file=-", "-f", "null", "-"], { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }).catch(() => null);
  return [...(r?.stdout ?? "").matchAll(/pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
}

/** What's said in a stored video, with word times. ElevenLabs reads it from the link, so a big file never passes through us. */
export async function transcribeLink(url: string, key: string): Promise<Word[]> {
  const form = new FormData();
  form.set("model_id", process.env.CRM_TRANSCRIBE_MODEL?.trim() || "scribe_v2");
  form.set("cloud_storage_url", url);
  form.set("timestamps_granularity", "word");
  form.set("tag_audio_events", "false");
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(200_000) });
  if (!res.ok) {
    console.error("content transcript", res.status, (await res.text()).slice(0, 300));
    throw new Error(res.status === 401 ? "ElevenLabs didn't accept the key. Check it, then try again." : "Couldn't get the transcript. Try again in a minute.");
  }
  const j = (await res.json()) as { words?: { text: string; start: number; end: number; type: string }[] };
  return (j.words ?? []).filter((w) => w.type === "word" && w.text.trim()).map((w) => ({ word: w.text.trim(), start: w.start, end: w.end }));
}

export const tmpFile = (dir: string, name: string) => join(dir, name);
export const image = (data: Buffer) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: data.toString("base64") } });
