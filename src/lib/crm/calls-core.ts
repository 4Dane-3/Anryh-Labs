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
};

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
