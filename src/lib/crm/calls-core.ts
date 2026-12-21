import { DateTime } from "luxon";
import { createHmac } from "node:crypto";

// Calling from the CRM in the browser, the pure parts (tested in scripts/crm/calls.test.mts).
// The browser gets a short-lived Twilio access token, places a call through our TwiML App with the client's id,
// and /api/crm/call/twiml answers with a <Dial> to that client's number from our caller ID, recorded both sides.

export type CrmCall = {
  id: string;
  agency_id: string;
  client_id: string;
  member_id: string | null;
  caller: string | null;
  to_phone: string;
  from_phone: string | null;
  call_sid: string | null;
  status: string;
  duration_seconds: number | null;
  recording_sid: string | null;
  recording_seconds: number | null;
  started_at: string;
  ended_at: string | null;
  // Call notes (migration 20261229000000): the transcript, Claude's summary, and how far along they are
  transcript?: TranscriptLine[] | null;
  summary?: string | null;
  notes_status?: "working" | "done" | "failed" | "skipped" | null;
  notes_attempts?: number;
  /** The coach's look back at it. Missing before migration 20270120000000. */
  coaching?: CallReview | null;
};

/** One stretch of one person talking. who: 0 = the caller (our side), 1 = the client. start in seconds. */
/** bg: quiet speech in the background of that side's line (someone else in the room or car), not the person on the call */
export type TranscriptLine = { who: 0 | 1; start: number; text: string; bg?: true };

/** Twilio client identities allow letters, digits and underscores only. */
export const identityFor = (memberId: string) => `m_${memberId.replace(/-/g, "_")}`;

/** The member id back from Twilio's From ("client:m_…"), or null. */
export function memberFromIdentity(from: string | undefined | null): string | null {
  const m = from?.match(/^client:m_([0-9a-f]{8}_[0-9a-f]{4}_[0-9a-f]{4}_[0-9a-f]{4}_[0-9a-f]{12})$/i);
  return m ? m[1].replace(/_/g, "-") : null;
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

/** A Twilio Voice access token (a JWT signed with an API key secret) that can only place outgoing calls. */
export function voiceAccessToken(input: { accountSid: string; apiKey: string; apiSecret: string; appSid: string; identity: string; ttlSeconds?: number; now?: number }) {
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  const header = { typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" };
  const payload = {
    jti: `${input.apiKey}-${now}`,
    iss: input.apiKey,
    sub: input.accountSid,
    iat: now,
    nbf: now,
    exp: now + (input.ttlSeconds ?? 3600),
    grants: { identity: input.identity, voice: { outgoing: { application_sid: input.appSid }, incoming: { allow: false } } },
  };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${body}.${createHmac("sha256", input.apiSecret).update(body).digest("base64url")}`;
}

const xml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/**
 * What Twilio does with a CRM call: ring the client from our number, recording both sides from the moment they
 * answer (one channel each), and report how the call and the recording ended. answerOnBridge keeps the browser
 * hearing the real ringing, so "ringing" and "answered" mean what they say.
 */
export function dialTwiml(input: { to: string; callerId: string; base: string }) {
  const b = input.base.replace(/\/$/, "");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
    `<Dial callerId="${xml(input.callerId)}" answerOnBridge="true" timeout="30" record="record-from-answer-dual" recordingStatusCallback="${xml(`${b}/api/crm/call/recording`)}" recordingStatusCallbackEvent="completed">` +
    `<Number statusCallback="${xml(`${b}/api/crm/call/status`)}" statusCallbackEvent="completed">${xml(input.to)}</Number>` +
    `</Dial></Response>`
  );
}

/** A spoken refusal, for a call we won't place (unknown client, no number, not allowed). */
export const sayTwiml = (text: string) => `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${xml(text)}</Say><Hangup/></Response>`;

export const EMPTY_TWIML = `<?xml version="1.0" encoding="UTF-8"?><Response></Response>`;

/** Anryh Labs' greeting ("Ann-rye" so the voice says it right). */
export const VOICEMAIL_GREETING =
  "Hi, you've reached Ann-rye Labs. Sorry we missed your call. Please leave your name, your clinic, and a good time to reach you after the tone, and we'll call you back.";

/** The greeting an agency's callers hear unless they write their own: Anryh Labs' with no name. */
export function defaultGreeting(agencyName: string | null) {
  const name = agencyName?.trim().replace(/\s+/g, " ").slice(0, 80);
  return name ? `Hi, you've reached ${name}. Sorry we missed your call. Please leave your name and a good time to reach you after the tone, and we'll call you back.` : VOICEMAIL_GREETING;
}
const VOICE = "Polly.Joanna-Neural";

/**
 * A call to our CRM caller ID (someone calling back): the greeting, then up to 3 minutes of message. Pressing # or
 * 6 seconds of silence ends it. Twilio posts the recording to /voicemail/recording and goes on to /voicemail/done;
 * with nothing recorded it skips both and reads the last line.
 */
export function voicemailTwiml(base: string, greeting: string = VOICEMAIL_GREETING) {
  const b = base.replace(/\/$/, "");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><Response>` +
    `<Say voice="${VOICE}">${xml(greeting)}</Say>` +
    `<Record action="${xml(`${b}/api/crm/call/voicemail/done`)}" method="POST" maxLength="180" timeout="6" finishOnKey="#" playBeep="true" ` +
    `recordingStatusCallback="${xml(`${b}/api/crm/call/voicemail/recording`)}" recordingStatusCallbackMethod="POST" recordingStatusCallbackEvent="completed"/>` +
    `<Say voice="${VOICE}">We didn't catch a message. Goodbye.</Say><Hangup/>` +
    `</Response>`
  );
}

export const VOICEMAIL_THANKS_TWIML = `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="${VOICE}">Thanks, we got your message and we'll call you back soon. Goodbye.</Say><Hangup/></Response>`;

/** Same number either way? Both as +1XXXXXXXXXX, or the raw strings when either isn't a US number. */
export function samePhone(a: string | null | undefined, b: string | null | undefined) {
  const n = (s: string) => {
    const d = s.replace(/\D/g, "");
    const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
    return ten.length === 10 ? ten : d;
  };
  return !!a && !!b && n(a) !== "" && n(a) === n(b);
}

const ENDED: Record<string, string> = { completed: "Answered", busy: "Busy", "no-answer": "No answer", failed: "Failed", canceled: "Hung up before answer", started: "In progress" };
/** How a call row reads in the list. */
export const callStatusLabel = (status: string) => ENDED[status] ?? status;

/** 75 -> "1:15" */
export const clock = (seconds: number | null | undefined) => {
  const s = Math.max(0, Math.round(seconds ?? 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * How loud each slice of a recording is, one row per channel, each 0..1, so the player can draw where people
 * talk. Each channel is scaled to its own loudest slice (the browser side and the phone side record at very
 * different levels), and a square-root curve keeps quiet speech visible.
 */
export function waveformPeaks(channels: ArrayLike<number>[], buckets: number): number[][] {
  const n = Math.max(1, Math.floor(buckets));
  return channels.map((data) => {
    const rms: number[] = [];
    for (let b = 0; b < n; b++) {
      const start = Math.floor((b * data.length) / n);
      const end = Math.floor(((b + 1) * data.length) / n);
      let sum = 0;
      for (let i = start; i < end; i++) sum += data[i] * data[i];
      rms.push(end > start ? Math.sqrt(sum / (end - start)) : 0);
    }
    const top = rms.reduce((m, v) => Math.max(m, v), 0);
    return rms.map((v) => (top > 0 ? Math.min(1, Math.sqrt(v / top)) : 0));
  });
}

/** A slice counts as talking above this level (line hiss sits well under it). */
export const TALKING = 0.35;

/** Each channel's share of the talking, in whole percent, e.g. [38, 62]. Null when nobody spoke. */
export function talkShare(lanes: number[][]): number[] | null {
  const counts = lanes.map((lane) => lane.filter((v) => v >= TALKING).length);
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const shares = counts.map((c) => Math.round((c / total) * 100));
  // Keep the shares adding to 100 after rounding
  if (shares.length > 1) shares[shares.length - 1] = 100 - shares.slice(0, -1).reduce((a, b) => a + b, 0);
  return shares;
}

type SttWord = { text: string; type?: string; start?: number | null; end?: number | null; channel_index?: number | null; bg?: boolean };

/** A 16-bit PCM WAV (what Twilio serves at <recording>.wav) as one float array per channel. Null if it isn't one. */
export function decodeWav(buf: Uint8Array): { rate: number; channels: Float32Array[] } | null {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o: number) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (buf.length < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let o = 12;
  let fmt: { count: number; rate: number; bits: number; format: number } | null = null;
  while (o + 8 <= buf.length) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    if (id === "fmt ") fmt = { format: v.getUint16(o + 8, true), count: v.getUint16(o + 10, true), rate: v.getUint32(o + 12, true), bits: v.getUint16(o + 22, true) };
    if (id === "data") {
      if (!fmt || fmt.format !== 1 || fmt.bits !== 16 || fmt.count < 1) return null;
      const n = Math.floor(Math.min(size, buf.length - o - 8) / (2 * fmt.count));
      const channels = Array.from({ length: fmt.count }, () => new Float32Array(n));
      for (let i = 0; i < n; i++) for (let c = 0; c < fmt.count; c++) channels[c][i] = v.getInt16(o + 8 + (i * fmt.count + c) * 2, true) / 32768;
      return { rate: fmt.rate, channels };
    }
    o += 8 + size + (size % 2);
  }
  return null;
}

/** Each 20 ms frame's loudness in dB, per channel. */
function frameDb(channel: Float32Array, rate: number) {
  const size = Math.max(1, Math.round(rate / 50));
  const out = new Float32Array(Math.floor(channel.length / size));
  for (let f = 0; f < out.length; f++) {
    let s = 0;
    for (let j = f * size; j < (f + 1) * size; j++) s += channel[j] * channel[j];
    out[f] = 10 * Math.log10(s / size + 1e-12);
  }
  return out;
}

/** How far below a line's main speaker (dB) a word must be to count as background. */
export const BACKGROUND_DB = 13;

/**
 * Marks words said quietly in the background of a line (a passenger, a TV, someone across the room) so they
 * don't land in the transcript as the person on the call. On each channel, a word's loudness is the 90th
 * percentile of its 20 ms frames; the main speaker's level is the 75th percentile across that channel's words;
 * two or more words in a row BACKGROUND_DB below that are background (a single quiet word, like a trailing "uh", stays).
 * A channel where most words would go is left alone: then we can't tell who the main speaker is.
 */
export function markBackground<T extends { words?: SttWord[] }>(transcripts: T[], audio: { rate: number; channels: Float32Array[] }): T[] {
  return transcripts.map((t, i) => {
    const words = t.words ?? [];
    const spoken = words.map((w, k) => ({ w, k })).filter(({ w }) => w.type !== "spacing" && w.type !== "audio_event" && w.start != null && w.end != null && /[\p{L}\p{N}]/u.test(w.text));
    if (spoken.length < 4) return t;
    const ch = Math.min(audio.channels.length - 1, Math.max(0, spoken[0].w.channel_index ?? i));
    const frames = frameDb(audio.channels[ch], audio.rate);
    const level = spoken.map(({ w }) => {
      // 80 ms either side: word timings are approximate, and a word that starts a little early shouldn't read as quiet
      const a = Math.max(0, Math.floor((w.start! - 0.08) * 50));
      const b = Math.min(frames.length, Math.max(a + 1, Math.ceil((w.end! + 0.08) * 50)));
      const f = Array.from(frames.subarray(a, b)).sort((x, y) => x - y);
      return f.length ? f[Math.min(f.length - 1, Math.floor(f.length * 0.9))] : -120;
    });
    const sorted = [...level].sort((x, y) => x - y);
    const main = sorted[Math.floor(sorted.length * 0.75)];
    const low = level.map((l) => l < main - BACKGROUND_DB);
    // Only runs of two or more quiet words: a single quiet word is usually the speaker trailing off
    const run = low.map((q, j) => q && (!!low[j - 1] || !!low[j + 1]));
    // ...and a lone word wedged between two background runs belongs to them ("take the | phone. | She'd be")
    const quiet = run.map((q, j) => q || (j > 0 && j < run.length - 1 && run[j - 1] && run[j + 1]));
    if (quiet.filter(Boolean).length > spoken.length / 2) return t;
    const bg = new Set(spoken.filter((_, j) => quiet[j]).map(({ k }) => k));
    return { ...t, words: words.map((w, k) => (bg.has(k) ? { ...w, bg: true } : w)) };
  });
}

/**
 * ElevenLabs' per-channel transcripts into who-said-what lines, in time order. A new line starts when the same
 * person pauses for more than 1.5 seconds (or a line runs long), so the transcript reads like a conversation.
 */
export function transcriptLines(transcripts: { words?: SttWord[] }[]): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  transcripts.forEach((t, i) => {
    let cur: TranscriptLine | null = null;
    let lastEnd = -Infinity;
    for (const w of t.words ?? []) {
      if (w.type === "audio_event") continue;
      const who = (Math.min(1, Math.max(0, w.channel_index ?? i)) as 0 | 1);
      if (w.type === "spacing") {
        if (cur) cur.text += w.text;
        continue;
      }
      // A stray "." or "," after a pause belongs to the line before it, not a line of its own
      if (!/[\p{L}\p{N}]/u.test(w.text)) {
        if (cur) cur.text = cur.text.trimEnd() + w.text;
        continue;
      }
      const start = w.start ?? lastEnd;
      // Background speech gets lines of its own, so it can be shown apart and left out of the write-up
      if (!cur || start - lastEnd > 1.5 || cur.text.length > 400 || !!cur.bg !== !!w.bg) {
        if (cur?.text.trim()) lines.push({ ...cur, text: cur.text.trim() });
        cur = { who, start: Math.max(0, Math.round((start ?? 0) * 10) / 10), text: "", ...(w.bg ? { bg: true as const } : {}) };
      }
      cur.text += w.text;
      lastEnd = w.end ?? start;
    }
    if (cur?.text.trim()) lines.push({ ...cur, text: cur.text.trim() });
  });
  return lines.sort((a, b) => a.start - b.start || a.who - b.who);
}

/** The transcript as Claude reads it: "[1:05] Dane: …". */
export const transcriptText = (lines: TranscriptLine[], names: [string, string]) => lines.filter((l) => !l.bg).map((l) => `[${clock(l.start)}] ${names[l.who]}: ${l.text}`).join("\n");

/** The coach after a call. talked: false = nobody to coach on (voicemail). better: the moments that mattered, each at a real line of the call. */
export type CallReview = { talked: boolean; summary: string; well: string[]; better: { at: number; who: 0 | 1; quote: string; did: string; say: string; why: string }[]; practice: string };

/** Claude's review, tidied. The quotes come from the transcript itself, so they're always what was said; a moment that points at no line is dropped. */
export function readReview(raw: unknown, lines: TranscriptLine[]): CallReview {
  const o = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const quoted = (v: unknown) => str(v).replace(/^["“]|["”]$/g, "");
  const list = (v: unknown) => (Array.isArray(v) ? v : []) as unknown[];
  const none = { talked: false, summary: "", well: [], better: [], practice: "" };
  const summary = str(o.summary, 600);
  if (o.talked !== true || !summary) return none;
  const better = list(o.better).flatMap((v) => {
    const b = (v ?? {}) as Record<string, unknown>;
    const l = lines[Number(b.line)];
    const say = quoted(b.say);
    if (!l || l.bg || !say) return [];
    return [{ at: l.start, who: l.who, quote: l.text.length > 220 ? `${l.text.slice(0, 220).trimEnd()}…` : l.text, did: str(b.what_happened), say, why: str(b.why) }];
  });
  return { talked: true, summary, well: list(o.went_well).map((w) => str(w)).filter(Boolean).slice(0, 3), better: better.slice(0, 3), practice: str(o.practice) };
}

/** A next step Claude heard on the call. due_time "" and part_of_day "none" when no time was said. */
export type CallStep = { title: string; kind: "email" | "call" | "meeting" | "other"; due_date: string; due_time: string; part_of_day: "morning" | "afternoon" | "evening" | "none" };

const PART_HOUR = { morning: 9, afternoon: 14, evening: 17 } as const;

/**
 * When a next step is due and when Slack reminds about it, in the staff timezone. A said time ("at 3") or part of
 * the day ("tomorrow afternoon" = 2 PM) gives a due time, reminded 15 minutes before; a day alone is reminded at
 * 9 AM that day. Dates in the past become today and nothing is more than a year out. A reminder whose time
 * has already passed goes out on the next run.
 */
export function resolveDue(step: Pick<CallStep, "due_date" | "due_time" | "part_of_day">, zone: string, now: number) {
  const today = DateTime.fromMillis(now, { zone }).startOf("day");
  let day = DateTime.fromISO(step.due_date, { zone });
  if (!day.isValid || day < today) day = today;
  if (day > today.plus({ years: 1 })) day = today.plus({ years: 1 });
  const m = /^(\d{1,2}):(\d{2})$/.exec(step.due_time.trim());
  const hour = m ? Math.min(23, Number(m[1])) : step.part_of_day !== "none" ? PART_HOUR[step.part_of_day] : null;
  const minute = m ? Math.min(59, Number(m[2])) : 0;
  const dueAt = hour === null ? null : day.set({ hour, minute });
  const remind = dueAt ? dueAt.minus({ minutes: 15 }) : day.set({ hour: 9 });
  return { due_on: day.toISODate()!, due_at: dueAt ? dueAt.toUTC().toISO()! : null, remind_at: DateTime.max(remind, DateTime.fromMillis(now)).toUTC().toISO()! };
}
