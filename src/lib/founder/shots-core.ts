import { clinicCopyProblem } from "@/lib/verticals";

// The founder footage studio's shot list, the pure parts: the default list for clinics, the schema the model
// answers in, and the checks every shot passes before it's saved. Client-safe (no server imports), unit-tested in
// scripts/founder/shots.test.mts. The model call and the database live in shots.ts.

export const MIN_SHOTS = 6;
export const MAX_SHOTS = 8;
export const MAX_TIPS = 5;

export type ShotStatus = "todo" | "received" | "approved" | "retake";
export type ClipStatus = "received" | "usable" | "retake";

/** One shot to film, before it's saved. */
export type ShotDraft = {
  title: string;
  look: string; // what to wear
  framing: string; // seated at desk, standing in consult room, walking hallway, close-up to camera…
  vibe: string;
  setting: string;
  line: string; // what to say on camera
  tips: string[];
};

/** Who's filming, for the lines. All optional: the defaults read fine without them. */
export type ShotContext = { clinic?: string | null; name?: string | null; role?: string | null; area?: string | null };

/** Said on every shot: what makes phone footage usable in an ad. */
export const BASE_TIPS = ["Hold the phone vertical (9:16).", "Face a window so the light is on you.", "Phone at eye level, about an arm's length away.", "Do 3 takes."];

export const FRAMINGS = ["Seated at desk", "Standing in consult room", "Walking the hallway", "Close-up to camera", "Standing at reception", "Seated, side angle"];

/** The fixed list, used when the model call fails. Lines name the clinic and doctor when we know them. */
export function defaultShots(ctx: ShotContext = {}): ShotDraft[] {
  const clinic = ctx.clinic?.trim() || "our clinic";
  const who = ctx.name?.trim() ? `I'm ${ctx.name.trim()}${ctx.role?.trim() ? `, ${ctx.role.trim()}` : ""}` : "I'm the surgeon here";
  const area = ctx.area?.trim();
  return [
    {
      title: "The welcome",
      look: "Your white coat or scrubs, name badge on.",
      framing: "Close-up to camera",
      vibe: "Warm and welcoming, a small smile.",
      setting: "Your consult room, a plain wall or diplomas behind you.",
      line: `Hi, ${who} at ${clinic}. Let me show you what a consultation here is really like.`,
      tips: ["Look into the lens, not at the screen."],
    },
    {
      title: "Why I do this",
      look: "Smart casual: a plain shirt or knit, no logos.",
      framing: "Seated at desk",
      vibe: "Honest and personal, unhurried.",
      setting: "Your office desk, tidy, a plant or books in the background.",
      line: "I got into hair restoration because I've seen how much it means to people to feel like themselves again.",
      tips: ["Lean in slightly, like you're talking to one person."],
    },
    {
      title: "The consult room",
      look: "White coat or scrubs.",
      framing: "Standing in consult room",
      vibe: "Calm and confident.",
      setting: "The room where you see patients, the chair in view.",
      line: "Every plan starts right here: we look at your goals together, and I tell you honestly what's possible.",
      tips: ["Stand side-on to the window, then turn to camera."],
    },
    {
      title: "Walk and talk",
      look: "Scrubs or white coat.",
      framing: "Walking the hallway",
      vibe: "Energetic, on the move.",
      setting: "The clinic hallway, from reception toward the procedure room.",
      line: `This is ${clinic}. From your first visit to your last check-up, you see the same team.`,
      tips: ["Someone else holds the phone and walks backward in front of you.", "Walk slowly."],
    },
    {
      title: "How it works",
      look: "Scrubs.",
      framing: "Seated, side angle",
      vibe: "Clear and reassuring, like explaining to a friend.",
      setting: "Beside the procedure chair (no patient in shot).",
      line: "The procedure is done under local anesthetic. Most people are surprised how comfortable the day is.",
      tips: ["Keep every patient and their records out of shot."],
    },
    {
      title: "The team",
      look: "Whatever the team wears day to day.",
      framing: "Standing at reception",
      vibe: "Friendly and relaxed.",
      setting: "Reception, with one or two team members beside you.",
      line: "You'll meet the whole team on day one. We're here for every question, on the day and in the months that follow.",
      tips: ["Ask everyone in shot before you film."],
    },
    {
      title: "The invitation",
      look: "Your white coat, same as the welcome.",
      framing: "Close-up to camera",
      vibe: "Confident and inviting.",
      setting: "Your consult room.",
      line: `If you've been thinking about it, book a free consultation${area ? ` in ${area}` : ""}. Tap Learn More.`,
      tips: ["Pause a beat after the last word."],
    },
  ];
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Base tips first, then the shot's own, without repeats. */
export function mergeTips(own: unknown): string[] {
  const extra = Array.isArray(own) ? own.map((t) => text(t, 140)).filter(Boolean) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of [...BASE_TIPS, ...extra]) {
    const key = t.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.slice(0, BASE_TIPS.length + MAX_TIPS);
}

/** Why a single shot can't be used, or null. */
export function shotProblem(s: ShotDraft): string | null {
  for (const k of ["title", "look", "framing", "vibe", "setting", "line"] as const) if (!s[k]) return `missing ${k}`;
  if (s.line.split(/\s+/).length > 45) return "line too long to say in one take";
  return clinicCopyProblem([s.title, s.line, s.setting, s.vibe].join(" "));
}

/**
 * The model's answer as a list to save, or null when it can't be used (too few shots, a missing field, a line that
 * breaks the clinic ad rules). Extra shots past the max are dropped; base tips are added to every shot.
 */
export function validateShots(raw: unknown): ShotDraft[] | null {
  const list = (raw as { shots?: unknown } | null)?.shots ?? raw;
  if (!Array.isArray(list)) return null;
  const shots: ShotDraft[] = list.slice(0, MAX_SHOTS).map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return {
      title: text(o.title, 60),
      look: text(o.look, 160),
      framing: text(o.framing, 80),
      vibe: text(o.vibe, 120),
      setting: text(o.setting, 160),
      line: text(o.line, 400),
      tips: mergeTips(o.tips),
    };
  });
  if (shots.length < MIN_SHOTS) return null;
  if (shots.some((s) => shotProblem(s))) return null;
  return shots;
}

/** The structured-output schema the model answers in. */
export const SHOTS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["shots"],
  properties: {
    shots: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "look", "framing", "vibe", "setting", "line", "tips"],
        properties: {
          title: { type: "string" },
          look: { type: "string" },
          framing: { type: "string" },
          vibe: { type: "string" },
          setting: { type: "string" },
          line: { type: "string" },
          tips: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
} as const;

/** What the client sees on a shot. */
export const SHOT_STATUS_LABEL: Record<ShotStatus, string> = { todo: "To film", received: "Received", approved: "Approved", retake: "Needs a retake" };

/** A shot's status from its clips: approved once any clip is usable, retake when the newest was sent back. */
export function shotStatusFrom(clips: { status: ClipStatus; created_at: string }[]): ShotStatus {
  if (!clips.length) return "todo";
  if (clips.some((c) => c.status === "usable")) return "approved";
  const newest = [...clips].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  return newest.status === "retake" ? "retake" : "received";
}

export const CLIP_TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/x-m4v", "video/3gpp"];
export const MAX_CLIP_BYTES = 500 * 1024 * 1024;

/** Why an upload can't be a clip, or null. */
export function clipProblem(file: { type: string; size: number }): string | null {
  if (!CLIP_TYPES.includes(file.type)) return "Use a video from your phone (MP4, MOV or WebM).";
  if (file.size <= 0) return "That file is empty.";
  if (file.size > MAX_CLIP_BYTES) return "Videos must be under 500 MB.";
  return null;
}
