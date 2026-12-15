// What the Content tab shows. Shared by the server reads and the page.
export type ContentStatus = { /** the agency's AI keys are there */ keys: boolean; /** the video renderer is connected */ renderer: boolean };
export type ContentStyle = { id: string; name: string; sourceUrl: string | null; status: "learning" | "ready" | "failed"; summary: string | null; tags: string[]; notCopied: string[]; thumb: string | null; error: string | null };
export type ContentVideo = {
  id: string;
  styleId: string | null;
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

export const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
export const MAX_CLIPS = 6;

/** Why a file can't be used, or null. */
export function videoProblem(file: { type: string; size: number }): string | null {
  if (!VIDEO_TYPES.includes(file.type)) return "Use an MP4, MOV or WebM video.";
  if (!(file.size > 0)) return "That file is empty.";
  if (file.size > MAX_VIDEO_BYTES) return "Videos must be under 500 MB.";
  return null;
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
