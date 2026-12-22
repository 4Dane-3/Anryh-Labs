// The video room's shared rules. Pure: used by the server, the host's page, the guest's page and the tests.

export const ROOM_MIGRATION = "20270114000000_crm_room.sql";

/** What a guest agrees to when they press Join. Stored word for word with their name. */
export const CONSENT_TEXT = "This call may be recorded, and may be transcribed and analyzed by AI tools, including outside providers, to assist our team.";
/** Their own choice, off unless they tick it. Without it a recording is for us only. */
export const shareText = (from: string) => `${from} may share this recording, or clips of it, with their community. (Optional)`;
/** People who joined before the notice mentioned recording haven't agreed to it. */
export const agreedToRecording = (consentText: string) => /\brecorded\b/.test(consentText);

/** The guest's link for a meeting's room. */
export const roomUrl = (appUrl: string, token: string) => `${appUrl.replace(/\/$/, "")}/meet/${token}/room`;

/** The meeting happens in our room (its link is its own room link), not on Zoom or Meet. */
export function usesRoom(m: { meeting_url: string | null; token: string }) {
  return !!m.meeting_url && m.meeting_url.endsWith(`/meet/${m.token}/room`);
}

export const roomName = (meetingId: string) => `meeting-${meetingId}`;

// Identities are signed into each person's LiveKit token by our server, so the prefix can be trusted.
// A guest's carries only the start of their id: the whole id is their key, and everyone in the call sees identities.
export const hostIdentity = (memberId: string) => `host:${memberId}`;
export const guestIdentity = (guestId: string) => `guest:${guestId.replace(/-/g, "").slice(0, 12)}`;
export const isHostIdentity = (identity: string) => identity.startsWith("host:");

export type RoomFile = { id: string; name: string; mime: string; size_bytes: number; created_at: string };
export type Recording = { id: string; title: string; client: string; seconds: number; size_bytes: number; created_at: string; share: "yes" | "no"; local: boolean /* the video is on the computer that recorded it */ };
export type WaitingGuest = { id: string; name: string };

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const FILE_ACCEPT = Object.keys(FILE_TYPES).join(",");
export const fileExt = (mime: string): string | null => (Object.hasOwn(FILE_TYPES, mime) ? FILE_TYPES[mime] : null);

/** Why this file can't be shown, or null when it can. */
export function fileProblem(f: { type: string; size: number }): string | null {
  if (!fileExt(f.type)) return "Use a PDF, JPG, PNG or WebP. Export PowerPoint, Keynote or Google Slides to PDF first.";
  if (!(f.size > 0)) return "That file is empty.";
  if (f.size > MAX_FILE_BYTES) return "That file is over 40 MB.";
  return null;
}

/**
 * The document on screen. The host who's presenting keeps it in their LiveKit participant attributes, so someone
 * who joins or reconnects late gets it too. `file` is null once it's closed. The newest `at` wins.
 */
export type DocState = {
  at: number;
  file: { id: string; name: string; mime: string } | null;
  page: number; // from 1
  zoom: number; // 1 = the whole page fits
  x: number; // the point of the page in the middle of the screen, 0 to 1
  y: number;
  free: boolean; // guests may turn pages themselves
};
export const DOC_ATTRIBUTE = "doc";
/** Set to "1" on the host whose browser is recording, so everyone sees that the call is recorded. */
export const REC_ATTRIBUTE = "rec";
export const isRecording = (people: { identity: string; attributes: Readonly<Record<string, string>> }[]) => people.some((p) => isHostIdentity(p.identity) && p.attributes[REC_ATTRIBUTE] === "1");
export const MAX_ZOOM = 4;

const between = (v: unknown, min: number, max: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);

export function parseDoc(raw: string | undefined): DocState | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<DocState>;
    const f = d.file;
    return {
      at: between(d.at, 0, Number.MAX_SAFE_INTEGER, 0),
      file: f && typeof f.id === "string" && typeof f.name === "string" && typeof f.mime === "string" ? { id: f.id, name: f.name, mime: f.mime } : null,
      page: Math.round(between(d.page, 1, 10_000, 1)),
      zoom: between(d.zoom, 1, MAX_ZOOM, 1),
      x: between(d.x, 0, 1, 0.5),
      y: between(d.y, 0, 1, 0.5),
      free: d.free === true,
    };
  } catch {
    return null;
  }
}

/** The document everyone should see: the newest one any host set. Guests' attributes are never read. */
export function currentDoc(people: { identity: string; attributes: Readonly<Record<string, string>> }[]): DocState | null {
  let best: DocState | null = null;
  for (const p of people) {
    if (!isHostIdentity(p.identity)) continue;
    const d = parseDoc(p.attributes[DOC_ATTRIBUTE]);
    if (d && (!best || d.at > best.at)) best = d;
  }
  return best?.file ? best : null;
}

/** Where the page sits: its top-left corner and size in a box, for a zoom and a centre point, without gaps at the edges. */
export function placePage(box: { w: number; h: number }, page: { w: number; h: number }, zoom: number, x: number, y: number) {
  const scale = Math.min(box.w / page.w, box.h / page.h) * zoom;
  const w = page.w * scale;
  const h = page.h * scale;
  const axis = (b: number, size: number, c: number) => (size <= b ? (b - size) / 2 : Math.min(0, Math.max(b - size, b / 2 - c * size)));
  return { scale, w, h, left: axis(box.w, w, x), top: axis(box.h, h, y) };
}

// ---------- Recording ----------

export const RECORDINGS_MIGRATION = "20270115000000_crm_room_recordings.sql";
const REC_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm" };
/** The file's plain type and ending, from a recorder's "video/mp4;codecs=…". */
export function recType(mime: string): { mime: string; ext: string } | null {
  const plain = mime.split(";")[0].trim().toLowerCase();
  return Object.hasOwn(REC_TYPES, plain) ? { mime: plain, ext: REC_TYPES[plain] } : null;
}
export const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
};

type Box = { x: number; y: number; w: number; h: number };
/** Where things go in the recorded picture: what's being shown large with faces down the side, or just faces. */
export function layoutFrame(w: number, h: number, people: number, showing: boolean): { main: Box | null; tiles: Box[] } {
  const gap = 8;
  if (showing) {
    const side = Math.round(w * 0.2);
    const tw = side - gap;
    const th = Math.min(Math.round((tw * 9) / 16), (h - gap) / Math.max(1, people) - gap);
    return { main: { x: gap, y: gap, w: w - side - gap * 2, h: h - gap * 2 }, tiles: Array.from({ length: people }, (_, i) => ({ x: w - side, y: gap + i * (th + gap), w: tw, h: th })) };
  }
  const cols = people <= 1 ? 1 : people <= 4 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(people / cols));
  const tw = (w - gap * (cols + 1)) / cols;
  const th = (h - gap * (rows + 1)) / rows;
  return {
    main: null,
    tiles: Array.from({ length: people }, (_, i) => {
      const row = Math.floor(i / cols);
      const inRow = row === rows - 1 ? people - row * cols : cols; // a short last row sits in the middle
      return { x: gap + (i % cols) * (tw + gap) + ((cols - inRow) * (tw + gap)) / 2, y: gap + row * (th + gap), w: tw, h: th };
    }),
  };
}
/** The part of a w×h picture that fills the box without stretching it. */
export function cover(w: number, h: number, box: { w: number; h: number }): Box {
  const s = Math.max(box.w / w, box.h / h);
  return { x: (w - box.w / s) / 2, y: (h - box.h / s) / 2, w: box.w / s, h: box.h / s };
}
/** Where a w×h picture sits to be seen whole inside the box. */
export function contain(w: number, h: number, box: Box): Box {
  const s = Math.min(box.w / w, box.h / h);
  return { x: box.x + (box.w - w * s) / 2, y: box.y + (box.h - h * s) / 2, w: w * s, h: h * s };
}

// ---------- The coach ----------

export type Side = "us" | "them";
export type Line = { who: Side; text: string; at: number };
/** Where the call is. The coach works it out from the conversation, unless the salesperson picks one. */
export const STAGES = { discovery: "Discovery", process: "Our process", close: "Next step" } as const;
export type Stage = keyof typeof STAGES;
export const isStage = (v: unknown): v is Stage => typeof v === "string" && Object.hasOwn(STAGES, v);
export type TipKind = "script" | "ask" | "objection" | "question" | "signal" | "tip";
export type Tip = { kind: TipKind; stage: Stage | null; say: string; why: string; /** Which objection, when the coach names it */ name?: string };
const KINDS: TipKind[] = ["script", "ask", "objection", "question", "signal", "tip"];
const isKind = (v: string): v is TipKind => (KINDS as string[]).includes(v);
/** The coach says what was on screen has been dealt with. */
export const isClear = (raw: string) => /^\W*clear\b/i.test(raw);

/**
 * Reads the coach's answer, also while it's still arriving: the stage and kind on the first line, what to say on the
 * second, why on the third. Null until there's something to show, and when there's nothing worth saying (NONE).
 */
export function parseTip(raw: string): Tip | null {
  const [first = "", say = "", ...rest] = raw.trimStart().split("\n").map((l) => l.trim()).filter(Boolean);
  const words = first.toLowerCase().split(/[^a-z]+/);
  const kind = words.find(isKind);
  if (!kind || !say) return null;
  const name = first.match(new RegExp(`${kind}\\W*:\\W*(\\w.*)`, "i"))?.[1].replace(/[\s*.]+$/, "").slice(0, 60);
  return { kind, stage: words.find(isStage) ?? null, say: say.replace(/^["“]|["”]$/g, ""), why: rest.join(" "), ...(name ? { name } : {}) };
}

export type Live = Record<Side, { text: string; at: number } | null>;
/**
 * The conversation including what's being said right now. Transcription only calls a sentence finished when it hears
 * a pause, and with noise in the room that can take half a minute, so the coach never waits for it.
 */
export function heard(lines: Line[], live: Live): Line[] {
  const now = (["us", "them"] as const).flatMap((who) => (live[who]?.text.trim() ? [{ who, ...live[who] }] : []));
  return [...lines, ...now].sort((a, b) => a.at - b.at);
}
/** Their latest words without case or punctuation, to tell whether they've said anything new. */
export const theirWords = (talk: Line[]) => (talk.findLast((l) => l.who === "them")?.text ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Sound on its way to transcription. Keeps everything until it has come back as a finished sentence, so what's said
 * before the line is open, or while it's down, is sent once it's up instead of being lost.
 */
export class Backlog<T> {
  private kept: T[] = [];
  private sent = 0;
  constructor(private max: number) {}
  add(x: T) {
    this.kept.push(x);
    if (this.kept.length <= this.max) return;
    this.kept.shift();
    this.sent = Math.max(0, this.sent - 1);
  }
  next(n: number): T[] {
    const out = this.kept.slice(this.sent, this.sent + n);
    this.sent += out.length;
    return out;
  }
  finished() {
    this.kept.splice(0, this.sent);
    this.sent = 0;
  }
  resend() {
    this.sent = 0;
  }
}

/** How the salesperson wants the call to go. They edit it in the Meeting Room tab; this is what it starts as. */
export const DEFAULT_PLAN = `1. OPEN
Thank them, then set the agenda: "I'd love to learn about your clinic first. Then I'll show you how we work, and you tell me if it fits."

2. DISCOVERY (don't talk about us yet)
Ask one question at a time, and follow up on the answer before moving on.
- What made you take this call?
- Tell me about the clinic. Who does the consultations, and how many could you handle in a week?
- Where do your consultations come from right now? How many in a normal month?
- What's the biggest problem you're facing right now when it comes to getting a consistent flow of consultations on your calendar?
Good follow-ups:
- How long has that been going on?
- What have you tried so far, and what happened?
- When someone asks about a consultation, who calls them back, and how fast?
- What does it mean for the clinic when the calendar has gaps?
- If we spoke again in 90 days and this was fixed, what would be different?
- Besides you, who else weighs in on something like this?

3. BRIDGE
Sum up the problem in their own words and ask "Did I get that right?" When they agree, ask if you can show them how we'd fix that part.

4. OUR PROCESS
Start with the part that fixes the problem they told me about:
- Too few leads, or relying on referrals: the ads, and how Migz makes and tests them
- Leads go cold, nobody calls back, the front desk is busy: Emma's calls
- Tire-kickers or no-shows: the form's questions, the ones Emma asks, and the reminders
- Burned by an agency, or no idea what they were paying for: their own ad account and the live dashboard
- Ads that got stale: fresh ads every two weeks
After each part, ask how it compares to what they do today.

5. NEXT STEP
Ask what they think, handle what's holding them back, then agree on a date for the setup call.`;
export const MAX_PLAN = 6000;
export const COACH_PLAN_MIGRATION = "20270116000000_crm_coach_plan.sql";
