import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { openSecret, sealSecret } from "@/lib/crm/secrets";
import { defaultGreeting } from "@/lib/crm/calls-core";

// Calling from the CRM, per agency. Anryh Labs (the home agency) runs on the env setup (TWILIO_*); every other
// agency connects its own Twilio account here: the owner pastes the Account SID and Auth Token and picks a number,
// and we create an API key and a TwiML App in their account and point the number's incoming calls at our
// voicemail. Transcripts use the agency's ElevenLabs key and the write-up its Anthropic key (Anryh Labs: env).
// Setup steps for agencies are in docs/crm-calling.md and on CRM Settings → Calling.

const TWILIO = "https://api.twilio.com/2010-04-01";

export type CallingConfig = {
  agencyId: string;
  home: boolean;
  accountSid: string;
  authToken: string;
  apiKey: string;
  apiSecret: string;
  appSid: string;
  callerId: string;
  base: string;
  /** ElevenLabs key for transcripts; null = recorded, not transcribed */
  eleven: string | null;
  /** Who writes up the call: our env key ("env"), the agency's own key, or nobody (transcript only) */
  writeUp: "env" | { apiKey: string } | null;
  greeting: string;
};

export const appBase = () => process.env.APP_URL?.replace(/\/$/, "") ?? "";

/** Anryh Labs' own setup from env (TWILIO_*), as before. Null when any piece is missing. */
function envTwilio() {
  const c = {
    accountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
    authToken: process.env.TWILIO_AUTH_TOKEN ?? "",
    apiKey: process.env.TWILIO_API_KEY ?? "",
    apiSecret: process.env.TWILIO_API_SECRET ?? "",
    appSid: process.env.TWILIO_TWIML_APP_SID ?? "",
    callerId: process.env.TWILIO_CRM_CALLER_ID ?? "",
    base: appBase(),
  };
  return Object.values(c).every(Boolean) ? c : null;
}

let homeId: string | null = null;
/** The home agency's id (Anryh Labs), kept once found (a failed read is tried again next time). */
export async function homeAgencyId(): Promise<string | null> {
  if (homeId) return homeId;
  const { data } = await supabaseAdmin.from("crm_agencies").select("id").eq("is_home", true).maybeSingle();
  homeId = (data?.id as string | undefined) ?? null;
  return homeId;
}

async function homeConfig(): Promise<CallingConfig | null> {
  const env = envTwilio();
  const agencyId = env ? await homeAgencyId() : null;
  if (!env || !agencyId) return null;
  const notesOff = process.env.CRM_CALL_NOTES === "off";
  return {
    ...env,
    agencyId,
    home: true,
    eleven: notesOff ? null : process.env.ELEVENLABS_API_KEY?.trim() || null,
    writeUp: notesOff || !process.env.ANTHROPIC_API_KEY ? null : "env",
    greeting: defaultGreeting(null),
  };
}

type Row = {
  agency_id: string;
  account_sid: string;
  auth_token_enc: string;
  api_key_sid: string;
  api_secret_enc: string;
  twiml_app_sid: string;
  phone_number_sid: string;
  caller_id: string;
  trial: boolean;
  elevenlabs_key_enc: string | null;
  anthropic_key_enc: string | null;
  voicemail_greeting: string | null;
  connected_by: string | null;
  updated_at: string;
};
const COLS = "agency_id, account_sid, auth_token_enc, api_key_sid, api_secret_enc, twiml_app_sid, phone_number_sid, caller_id, trial, elevenlabs_key_enc, anthropic_key_enc, voicemail_greeting, connected_by, updated_at";

async function agencyName(agencyId: string) {
  const { data } = await supabaseAdmin.from("crm_agencies").select("name").eq("id", agencyId).maybeSingle();
  return (data?.name as string | undefined) ?? null;
}

async function fromRow(r: Row): Promise<CallingConfig | null> {
  const authToken = openSecret(r.auth_token_enc);
  const apiSecret = openSecret(r.api_secret_enc);
  if (!authToken || !apiSecret || !appBase()) return null;
  const anthropic = openSecret(r.anthropic_key_enc);
  return {
    agencyId: r.agency_id,
    home: false,
    accountSid: r.account_sid,
    authToken,
    apiKey: r.api_key_sid,
    apiSecret,
    appSid: r.twiml_app_sid,
    callerId: r.caller_id,
    base: appBase(),
    eleven: openSecret(r.elevenlabs_key_enc),
    writeUp: anthropic ? { apiKey: anthropic } : null,
    greeting: r.voicemail_greeting?.trim() || defaultGreeting(await agencyName(r.agency_id)),
  };
}

/** How an agency calls: its own Twilio connection, or (Anryh Labs) the env setup. Null when it can't call. */
export async function callingForAgency(agencyId: string): Promise<CallingConfig | null> {
  const { data } = await supabaseAdmin.from("crm_agency_calling").select(COLS).eq("agency_id", agencyId).maybeSingle();
  if (data) return fromRow(data as Row);
  const home = await homeConfig();
  return home?.agencyId === agencyId ? home : null;
}

/** Whose Twilio account a webhook came from (Twilio sends AccountSid with every request). */
export async function callingForAccount(accountSid: string | undefined): Promise<CallingConfig | null> {
  if (!accountSid || !/^AC[0-9a-f]{32}$/.test(accountSid)) return null;
  const home = await homeConfig();
  if (home?.accountSid === accountSid) return home;
  const { data } = await supabaseAdmin.from("crm_agency_calling").select(COLS).eq("account_sid", accountSid).maybeSingle();
  return data ? fromRow(data as Row) : null;
}

// ---------------------------------------------------------------- what the settings page shows (no secrets)

export type CallingStatus = {
  ready: boolean; // the migration has run
  home: boolean; // Anryh Labs: set up in env, nothing to connect here
  homeReady?: boolean;
  connected: boolean;
  broken?: boolean; // stored, but the secrets no longer decrypt (CRM_SECRETS_KEY changed): reconnect
  accountSid?: string;
  callerId?: string;
  trial?: boolean;
  transcripts: boolean;
  writeUps: boolean;
  greeting: string;
  customGreeting: boolean;
  connectedBy?: string | null;
  updatedAt?: string;
  publicUrl: boolean; // APP_URL is a public https address Twilio can reach
};

export async function getCallingStatus(agencyId: string, isHome: boolean): Promise<CallingStatus> {
  const publicUrl = /^https:\/\//.test(appBase()) && !/localhost|127\.0\.0\.1/.test(appBase());
  if (isHome) {
    const home = await homeConfig();
    return { ready: true, home: true, homeReady: !!home, connected: !!home, callerId: home?.callerId, transcripts: !!home?.eleven, writeUps: !!home?.writeUp, greeting: defaultGreeting(null), customGreeting: false, publicUrl };
  }
  const { data, error } = await supabaseAdmin.from("crm_agency_calling").select(COLS).eq("agency_id", agencyId).maybeSingle();
  const name = await agencyName(agencyId);
  const base = { ready: !error, home: false, transcripts: false, writeUps: false, greeting: defaultGreeting(name), customGreeting: false, publicUrl };
  if (!data) return { ...base, connected: false };
  const r = data as Row;
  const broken = !openSecret(r.auth_token_enc) || !openSecret(r.api_secret_enc);
  return {
    ...base,
    connected: !broken,
    broken,
    accountSid: r.account_sid,
    callerId: r.caller_id,
    trial: r.trial,
    transcripts: !!openSecret(r.elevenlabs_key_enc),
    writeUps: !!openSecret(r.anthropic_key_enc),
    greeting: r.voicemail_greeting?.trim() || base.greeting,
    customGreeting: !!r.voicemail_greeting?.trim(),
    connectedBy: r.connected_by,
    updatedAt: r.updated_at,
  };
}

// ---------------------------------------------------------------- Twilio setup (owner only; callers check)

type TwilioResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

async function twilio<T>(sid: string, token: string, method: "GET" | "POST" | "DELETE", path: string, body?: Record<string, string>): Promise<TwilioResult<T>> {
  try {
    const res = await fetch(`${TWILIO}/Accounts/${sid}${path}`, {
      method,
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
      body: body ? new URLSearchParams(body) : undefined,
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (res.status === 204) return { ok: true, data: {} as T };
    const json = (await res.json().catch(() => ({}))) as T & { message?: string };
    if (!res.ok) return { ok: false, status: res.status, message: json.message ?? `Twilio said ${res.status}` };
    return { ok: true, data: json };
  } catch {
    return { ok: false, status: 0, message: "Couldn't reach Twilio. Try again in a minute." };
  }
}

export type TwilioNumber = { sid: string; number: string; label: string; voiceUrl: string | null; ours: boolean };

const cleanSid = (s: string) => s.trim().replace(/\s+/g, "");

/** Checks the Account SID and Auth Token (read-only) and lists the account's voice numbers. */
export async function lookupTwilio(rawSid: string, rawToken: string): Promise<{ ok: true; name: string; trial: boolean; numbers: TwilioNumber[] } | { ok: false; error: string }> {
  const sid = cleanSid(rawSid);
  const token = rawToken.trim();
  if (!/^AC[0-9a-f]{32}$/.test(sid)) return { ok: false, error: "Paste your Account SID from the Twilio Console home page. It starts with AC and is 34 characters." };
  if (!/^[0-9a-f]{32}$/.test(token)) return { ok: false, error: "Paste your Auth Token from the Twilio Console home page (press Show). It's 32 letters and digits." };
  if (sid === envTwilio()?.accountSid) return { ok: false, error: "That's Anryh Labs' own Twilio account. Use your agency's account." };
  const acct = await twilio<{ status?: string; type?: string; friendly_name?: string }>(sid, token, "GET", ".json");
  if (!acct.ok) return { ok: false, error: acct.status === 401 || acct.status === 404 ? "Twilio didn't accept that Account SID and Auth Token. Copy both again from the Console home page." : acct.message };
  if (acct.data.status && acct.data.status !== "active") return { ok: false, error: `That Twilio account is ${acct.data.status}. Reactivate it in Twilio first.` };
  const nums = await twilio<{ incoming_phone_numbers?: { sid: string; phone_number: string; friendly_name: string; voice_url: string | null; capabilities?: { voice?: boolean } }[] }>(sid, token, "GET", "/IncomingPhoneNumbers.json?PageSize=100");
  if (!nums.ok) return { ok: false, error: nums.message };
  const base = appBase();
  const numbers = (nums.data.incoming_phone_numbers ?? [])
    .filter((n) => n.capabilities?.voice !== false && /^\+1[2-9]\d{9}$/.test(n.phone_number))
    .map((n) => ({ sid: n.sid, number: n.phone_number, label: n.friendly_name, voiceUrl: n.voice_url || null, ours: !!base && !!n.voice_url?.startsWith(`${base}/api/crm/call/`) }));
  return { ok: true, name: acct.data.friendly_name ?? "Twilio", trial: acct.data.type === "Trial", numbers };
}

/**
 * Connects an agency's Twilio account: checks it, creates an API key and a TwiML App (Voice URL = our
 * /api/crm/call/twiml) and points the chosen number's incoming calls at our voicemail. Reconnecting reuses
 * what's there and only moves the number. Everything is created in the agency's own account, billed to them.
 */
export async function connectTwilio(input: { agencyId: string; accountSid: string; authToken: string; phoneSid: string; by: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const base = appBase();
  if (!/^https:\/\//.test(base) || /localhost|127\.0\.0\.1/.test(base)) return { ok: false, error: "Calling needs the CRM's public https address (APP_URL) so Twilio can reach it. Ask Anryh Labs to set it." };
  const sid = cleanSid(input.accountSid);
  const { data: existing } = await supabaseAdmin.from("crm_agency_calling").select(COLS).eq("agency_id", input.agencyId).maybeSingle();
  const prev = existing as Row | null;
  // A blank token keeps the saved one when it's the same account (changing the number only)
  const token = input.authToken.trim() || (prev && prev.account_sid === sid ? openSecret(prev.auth_token_enc) : null) || "";
  const found = await lookupTwilio(sid, token);
  if (!found.ok) return found;
  const num = found.numbers.find((n) => n.sid === input.phoneSid);
  if (!num) return { ok: false, error: "Pick one of the numbers in your Twilio account. Buy one in Twilio first if the list is empty." };

  const { data: taken } = await supabaseAdmin.from("crm_agency_calling").select("agency_id").eq("account_sid", sid).neq("agency_id", input.agencyId).maybeSingle();
  if (taken) return { ok: false, error: "That Twilio account is already connected to another agency in the CRM." };

  const sameAccount = prev?.account_sid === sid;
  let apiKey = sameAccount ? prev!.api_key_sid : "";
  let apiSecret = sameAccount ? openSecret(prev!.api_secret_enc) : null;
  let appSid = sameAccount ? prev!.twiml_app_sid : "";

  // The API key and TwiML App: reuse ours when they still exist, else make new ones
  if (apiKey && !(await twilio(sid, token, "GET", `/Keys/${apiKey}.json`)).ok) apiKey = "";
  if (!apiKey || !apiSecret) {
    const key = await twilio<{ sid?: string; secret?: string }>(sid, token, "POST", "/Keys.json", { FriendlyName: "Anryh Labs CRM calling" });
    if (!key.ok || !key.data.sid || !key.data.secret) return { ok: false, error: `Couldn't create an API key in your Twilio account: ${key.ok ? "no key came back" : key.message}` };
    apiKey = key.data.sid;
    apiSecret = key.data.secret;
  }
  const appBody = { FriendlyName: "Anryh Labs CRM calling", VoiceUrl: `${base}/api/crm/call/twiml`, VoiceMethod: "POST" };
  const app = appSid && (await twilio(sid, token, "GET", `/Applications/${appSid}.json`)).ok ? await twilio<{ sid?: string }>(sid, token, "POST", `/Applications/${appSid}.json`, appBody) : await twilio<{ sid?: string }>(sid, token, "POST", "/Applications.json", appBody);
  if (!app.ok || !app.data.sid) return { ok: false, error: `Couldn't set up calling in your Twilio account: ${app.ok ? "no app came back" : app.message}` };
  appSid = app.data.sid;

  // Incoming calls to the number (people calling back) go to our voicemail
  const routed = await twilio(sid, token, "POST", `/IncomingPhoneNumbers/${num.sid}.json`, { VoiceUrl: `${base}/api/crm/call/voicemail`, VoiceMethod: "POST", VoiceFallbackUrl: "" });
  if (!routed.ok) return { ok: false, error: `Couldn't route calls to ${num.number}: ${routed.message}` };
  // The old number (when they switched) stops sending to our voicemail
  if (sameAccount && prev!.phone_number_sid !== num.sid) await twilio(sid, token, "POST", `/IncomingPhoneNumbers/${prev!.phone_number_sid}.json`, { VoiceUrl: "" });

  const row = {
    agency_id: input.agencyId,
    account_sid: sid,
    auth_token_enc: sealSecret(token),
    api_key_sid: apiKey,
    api_secret_enc: sealSecret(apiSecret),
    twiml_app_sid: appSid,
    phone_number_sid: num.sid,
    caller_id: num.number,
    trial: found.trial,
    connected_by: input.by,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabaseAdmin.from("crm_agency_calling").upsert(row, { onConflict: "agency_id" });
  if (error) return { ok: false, error: /crm_agency_calling/.test(error.message) ? "Ask Anryh Labs to run migration 20270103000000_crm_agency_calling.sql." : "Couldn't save the connection." };
  return { ok: true };
}

/** Takes calling off: removes the API key and TwiML App we made and stops sending the number's calls to us. */
export async function disconnectTwilio(agencyId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from("crm_agency_calling").select(COLS).eq("agency_id", agencyId).maybeSingle();
  if (!data) return true;
  const r = data as Row;
  const token = openSecret(r.auth_token_enc);
  if (token) {
    await twilio(r.account_sid, token, "POST", `/IncomingPhoneNumbers/${r.phone_number_sid}.json`, { VoiceUrl: "" });
    await twilio(r.account_sid, token, "DELETE", `/Applications/${r.twiml_app_sid}.json`);
    await twilio(r.account_sid, token, "DELETE", `/Keys/${r.api_key_sid}.json`);
  }
  const { error } = await supabaseAdmin.from("crm_agency_calling").delete().eq("agency_id", agencyId);
  return !error;
}

/** Checks an ElevenLabs key (read-only: the account's subscription). */
export async function checkElevenLabs(key: string) {
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": key }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (res.ok) return null;
    return res.status === 401 ? "ElevenLabs didn't accept that key. Make one under Developers → API Keys with Speech to Text access." : `ElevenLabs said ${res.status}. Try again.`;
  } catch {
    return "Couldn't reach ElevenLabs. Try again.";
  }
}

/** Checks an Anthropic key (read-only: lists models; costs nothing). */
export async function checkAnthropic(key: string) {
  try {
    const res = await fetch("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (res.ok) return null;
    return res.status === 401 ? "Anthropic didn't accept that key. Make one at console.anthropic.com → API Keys." : `Anthropic said ${res.status}. Try again.`;
  } catch {
    return "Couldn't reach Anthropic. Try again.";
  }
}

/**
 * Saves the agency's transcription keys after checking them. "" leaves a key as it is, "-" removes it.
 * useVoiceKey copies the ElevenLabs key already saved for voice demo calls.
 */
export async function saveCallNotesKeys(input: { agencyId: string; elevenlabs: string; anthropic: string; useVoiceKey?: boolean }): Promise<{ ok: true } | { ok: false; error: string }> {
  const update: Record<string, string | null> = {};
  let eleven = input.elevenlabs.trim();
  if (input.useVoiceKey) {
    const { data } = await supabaseAdmin.from("crm_agency_voice").select("api_key_enc").eq("agency_id", input.agencyId).maybeSingle();
    eleven = openSecret(data?.api_key_enc as string | undefined) ?? "";
    if (!eleven) return { ok: false, error: "No ElevenLabs key is saved under Voice demo calls. Paste one here instead." };
  }
  if (eleven === "-") update.elevenlabs_key_enc = null;
  else if (eleven) {
    if (eleven.length > 200 || /\s/.test(eleven)) return { ok: false, error: "That doesn't look like an ElevenLabs API key." };
    const bad = await checkElevenLabs(eleven);
    if (bad) return { ok: false, error: bad };
    update.elevenlabs_key_enc = sealSecret(eleven);
  }
  const anthropic = input.anthropic.trim();
  if (anthropic === "-") update.anthropic_key_enc = null;
  else if (anthropic) {
    if (!/^sk-ant-[\w-]{20,}$/.test(anthropic)) return { ok: false, error: "That doesn't look like an Anthropic API key. It starts with sk-ant-." };
    const bad = await checkAnthropic(anthropic);
    if (bad) return { ok: false, error: bad };
    update.anthropic_key_enc = sealSecret(anthropic);
  }
  if (!Object.keys(update).length) return { ok: false, error: "Paste a key to save." };
  const { data, error } = await supabaseAdmin.from("crm_agency_calling").update({ ...update, updated_at: new Date().toISOString() }).eq("agency_id", input.agencyId).select("agency_id").maybeSingle();
  if (error) return { ok: false, error: "Couldn't save the keys." };
  if (!data) return { ok: false, error: "Connect Twilio first (step 1), then add the transcription keys." };
  return { ok: true };
}

/** The voicemail greeting callers hear; empty goes back to the default with the agency's name. */
export async function saveGreeting(agencyId: string, text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const greeting = text.trim().replace(/\s+/g, " ");
  if (greeting && (greeting.length < 10 || greeting.length > 500)) return { ok: false, error: "Keep the greeting between 10 and 500 characters." };
  const { data, error } = await supabaseAdmin.from("crm_agency_calling").update({ voicemail_greeting: greeting || null, updated_at: new Date().toISOString() }).eq("agency_id", agencyId).select("agency_id").maybeSingle();
  if (error || !data) return { ok: false, error: data ? "Couldn't save the greeting." : "Connect Twilio first." };
  return { ok: true };
}

/** A health check for the settings page: the account, the app's Voice URL and the number's routing, read-only. */
export async function checkCalling(agencyId: string): Promise<{ ok: boolean; items: { label: string; ok: boolean; detail: string }[] }> {
  const cfg = await callingForAgency(agencyId);
  if (!cfg || cfg.home) return { ok: !!cfg, items: [{ label: "Twilio", ok: !!cfg, detail: cfg ? "Anryh Labs runs on its own setup." : "Not connected." }] };
  const { data } = await supabaseAdmin.from("crm_agency_calling").select("phone_number_sid").eq("agency_id", agencyId).maybeSingle();
  const items: { label: string; ok: boolean; detail: string }[] = [];
  const acct = await twilio<{ status?: string; type?: string }>(cfg.accountSid, cfg.authToken, "GET", ".json");
  // Twilio no longer takes the saved token (rotated in Twilio, or the account closed): nothing else can be checked
  if (!acct.ok && (acct.status === 401 || acct.status === 404))
    return { ok: false, items: [{ label: "Twilio account", ok: false, detail: "Twilio doesn't accept the saved Auth Token anymore. It was probably changed in Twilio, or the account was closed. Press Change number and paste the current Auth Token to reconnect." }] };
  if (!acct.ok) return { ok: false, items: [{ label: "Twilio account", ok: false, detail: acct.message }] };
  const active = acct.data.status === "active";
  items.push({ label: "Twilio account", ok: active, detail: !active ? `The account is ${acct.data.status ?? "not active"}. Reactivate it in Twilio.` : acct.data.type === "Trial" ? "Active, but a trial: it can only call numbers you've verified in Twilio, and calls start with Twilio's trial message. Upgrade in Twilio to call clients." : "Active." });
  const app = await twilio<{ voice_url?: string }>(cfg.accountSid, cfg.authToken, "GET", `/Applications/${cfg.appSid}.json`);
  items.push({ label: "Calling app", ok: app.ok && app.data.voice_url === `${cfg.base}/api/crm/call/twiml`, detail: !app.ok ? "Missing in Twilio. Reconnect to recreate it." : app.data.voice_url === `${cfg.base}/api/crm/call/twiml` ? "Points at the CRM." : `Its Voice URL was changed to ${app.data.voice_url || "nothing"}. Reconnect to fix it.` });
  const key = await twilio(cfg.accountSid, cfg.authToken, "GET", `/Keys/${cfg.apiKey}.json`);
  items.push({ label: "API key", ok: key.ok, detail: key.ok ? "In place." : "Deleted in Twilio. Reconnect to make a new one." });
  const num = data?.phone_number_sid ? await twilio<{ voice_url?: string; phone_number?: string }>(cfg.accountSid, cfg.authToken, "GET", `/IncomingPhoneNumbers/${data.phone_number_sid}.json`) : null;
  items.push({ label: "Callbacks to voicemail", ok: !!num?.ok && num.data.voice_url === `${cfg.base}/api/crm/call/voicemail`, detail: !num?.ok ? "The number is gone from your Twilio account. Reconnect and pick another." : num.data.voice_url === `${cfg.base}/api/crm/call/voicemail` ? `Calls to ${cfg.callerId} go to voicemail.` : "The number's incoming calls go somewhere else now. Reconnect to send them to voicemail." });
  items.push({ label: "Transcripts", ok: !!cfg.eleven, detail: cfg.eleven ? "ElevenLabs key saved." : "Add an ElevenLabs key to get transcripts." });
  items.push({ label: "Call notes", ok: !!cfg.writeUp, detail: cfg.writeUp ? "Anthropic key saved: summaries and tasks after each call." : "Add an Anthropic key to get a summary and tasks after each call." });
  return { ok: items.slice(0, 4).every((i) => i.ok), items };
}
