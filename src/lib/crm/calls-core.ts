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
};

/** One stretch of one person talking. who: 0 = the caller (our side), 1 = the client. start in seconds. */
export type TranscriptLine = { who: 0 | 1; start: number; text: string };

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

type SttWord = { text: string; type?: string; start?: number | null; end?: number | null; channel_index?: number | null };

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
      if (!cur || start - lastEnd > 1.5 || cur.text.length > 400) {
        if (cur?.text.trim()) lines.push({ ...cur, text: cur.text.trim() });
        cur = { who, start: Math.max(0, Math.round((start ?? 0) * 10) / 10), text: "" };
      }
      cur.text += w.text;
      lastEnd = w.end ?? start;
    }
    if (cur?.text.trim()) lines.push({ ...cur, text: cur.text.trim() });
  });
  return lines.sort((a, b) => a.start - b.start || a.who - b.who);
}

/** The transcript as Claude reads it: "[1:05] Dane: …". */
export const transcriptText = (lines: TranscriptLine[], names: [string, string]) => lines.map((l) => `[${clock(l.start)}] ${names[l.who]}: ${l.text}`).join("\n");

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
