// What the Content tab shows. Shared by the server reads and the page.
export type ContentStatus = { /** the agency's AI keys are there */ keys: boolean; /** the video renderer is connected */ renderer: boolean };
export type ContentStyle = { id: string; name: string; sourceUrl: string | null; status: "learning" | "ready" | "failed"; summary: string | null; tags: string[]; notCopied: string[]; thumb: string | null; error: string | null };
export type ContentVideo = {
  id: string;
  styleId: string | null;
  builtIn: BuiltInStyle; // the style when styleId is null
  clips: number; // how many clips play in it
  sounds: string[]; // ids of their own sounds it may use
  parentId: string | null;
  title: string;
  how: string | null;
  outcome: string | null;
  change: string | null;
  status: "planning" | "rendering" | "done" | "failed";
  summary: string | null;
  couldnt: string[];
  url: string | null;
  error: string | null;
  by: string | null;
  at: string;
};
export type ContentRule = { id: string; rule: string };
/** One of their own sound effects. useWhen is what Claude goes by. */
export type ContentSound = { id: string; name: string; useWhen: string; seconds: number; url: string | null };

export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
export const STORAGE_BYTES = 50 * 1024 * 1024; // the most storage takes per file (Supabase free plan); bigger videos are shrunk in the browser first
export const MAX_CLIPS = 10; // clips that play one after the other
export const MAX_CUTAWAYS = 6; // footage shown over the talking
export const SOUNDS_MIGRATION = "20270118000000_crm_content_sounds.sql";
export const SOUND_TYPES: Record<string, string> = { "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/x-m4a": "m4a" };
export const MAX_SOUND_BYTES = 10 * 1024 * 1024;
export const MAX_SOUND_SECONDS = 15;
export const MAX_SOUNDS = 30; // in an agency's library

/** The styles everyone has, in plain words. Their settings are in recipe.ts. The first one is used unless they pick another. */
export const BUILT_IN_STYLES = [
  { id: "natural", name: "Natural", about: "Takes out ums, mistakes and long pauses. Small captions, nothing else." },
  { id: "quick", name: "Quick", about: "Shorter pauses, bigger captions and a title at the start. Good for reels." },
  { id: "trim", name: "Just trim", about: "Only takes out mistakes and long gaps. No text on the screen." },
] as const;
export type BuiltInStyle = (typeof BUILT_IN_STYLES)[number]["id"];
export const builtInStyle = (id: unknown): BuiltInStyle | null => BUILT_IN_STYLES.find((s) => s.id === id)?.id ?? null;

/** The list with one item moved up (-1) or down (1). Pure. */
export function moved<T>(items: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return items;
  const out = [...items];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

/** Why a file can't be used, or null. */
export function videoProblem(file: { type: string; size: number }): string | null {
  if (!VIDEO_TYPES.includes(file.type)) return "Use an MP4, MOV or WebM video.";
  if (!(file.size > 0)) return "That file is empty.";
  if (file.size > MAX_VIDEO_BYTES) return "Videos must be under 500 MB.";
  return null;
}

/** Why a sound file can't be used, or null. */
export function soundProblem(file: { type: string; size: number }): string | null {
  if (!Object.hasOwn(SOUND_TYPES, file.type)) return "Use an MP3, WAV or M4A sound.";
  if (!(file.size > 0)) return "That file is empty.";
  if (file.size > MAX_SOUND_BYTES) return "Sounds must be under 10 MB.";
  return null;
}

/** The size and bitrate that fit a video into storage with room to spare, never enlarging it. Null when it's too long to still look fine. Pure. */
export function shrinkTo(v: { width: number; height: number; seconds: number }): { width: number; height: number; bitrate: number } | null {
  if (!(v.seconds > 0 && v.width > 0 && v.height > 0)) return null;
  const bitrate = Math.min(8_000_000, Math.floor((STORAGE_BYTES * 0.85 * 8) / v.seconds - 192_000)); // 192k leaves room for the sound
  if (bitrate < 800_000) return null;
  const short = bitrate < 2_000_000 ? 720 : 1080;
  const by = Math.min(1, short / Math.min(v.width, v.height));
  const even = (n: number) => Math.round((n * by) / 2) * 2;
  return { width: even(v.width), height: even(v.height), bitrate };
}

/** Where a style link points, and what to tell them when we can't read it. Pure. */
export function styleLink(input: string): { ok: true; kind: "instagram" | "file"; url: string } | { ok: false; error: string } {
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return { ok: false, error: "That doesn't look like a link." };
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname.includes(".")) return { ok: false, error: "That doesn't look like a link." };
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (host === "instagram.com") {
    const m = u.pathname.match(/\/(reels?|p|tv)\/([\w-]{5,40})/);
    // Only the post itself: the share code after "?" can identify who shared it
    return m ? { ok: true, kind: "instagram", url: `https://www.instagram.com/${m[1] === "p" ? "p" : "reel"}/${m[2]}/` } : { ok: false, error: "Open the reel, tap Share, then Copy link, and paste that." };
  }
  if (/\.(mp4|mov|webm|m4v)$/i.test(u.pathname)) return { ok: true, kind: "file", url: u.toString() };
  const site = /tiktok\.com$/.test(host) ? "TikTok" : /(youtube\.com|youtu\.be)$/.test(host) ? "YouTube" : /(facebook\.com|fb\.watch)$/.test(host) ? "Facebook" : null;
  return { ok: false, error: site ? `${site} links can't be read yet. Save the video and drop the file here instead.` : "Paste an Instagram reel link, or drop the video file here instead." };
}
