import "server-only";
import { DateTime } from "luxon";
import { supabaseAdmin } from "@/lib/supabase-admin";
import Anthropic from "@anthropic-ai/sdk";
import { callModel, defaultCreateMessage, type CreateMessage } from "@/lib/migz/router";
import { getSettings } from "@/lib/crm/data";
import { callingForAgency, type CallingConfig } from "@/lib/crm/calling";
import { callNotesText, crmSlackReady, tellAgency } from "@/lib/crm/slack";
import { clock, decodeWav, markBackground, resolveDue, transcriptLines, transcriptText, type CallStep, type TranscriptLine } from "@/lib/crm/calls-core";

// After a recorded CRM call: ElevenLabs transcribes it (one channel per side, so we know who said what), Claude
// writes a short summary and the next steps it heard ("send them the pricing", "call back Thursday afternoon"),
// the summary goes in the client's Notes and each step becomes a Task with a Slack reminder when it's due.
// Each agency brings its own keys (CRM Settings → Calling): ElevenLabs for the transcript, Anthropic for the
// write-up. With only ElevenLabs the transcript is kept and nothing is written up. Anryh Labs uses ours.
// Runs right after Twilio delivers the recording, and the crm-reminders cron retries anything that failed.

const MIN = 60_000;
const MAX_ATTEMPTS = 3;
const RETRY_DAYS = 3;

type NotesConfig = CallingConfig & { eleven: string };

/** Each agency's own Anthropic key gets its own client (Anryh Labs uses the shared one). */
const agencyClients = new Map<string, Anthropic>();
export function createMessageFor(cfg: CallingConfig): CreateMessage {
  if (cfg.writeUp === "env" || !cfg.writeUp) return defaultCreateMessage;
  const key = cfg.writeUp.apiKey;
  let client = agencyClients.get(key);
  if (!client) {
    client = new Anthropic({ apiKey: key, timeout: 150_000, maxRetries: 1 });
    agencyClients.set(key, client);
  }
  const c = client;
  return (params) => c.beta.messages.create(params);
}

/**
 * The recording from Twilio (as WAV, so we can measure it), then ElevenLabs Scribe with each channel transcribed
 * on its own, then quiet background speech on either line is marked so it isn't taken for the person on the call.
 */
async function transcribe(cfg: NotesConfig, recordingUrl: string): Promise<TranscriptLine[]> {
  const auth = `Basic ${Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64")}`;
  const audio = await fetch(`${recordingUrl}.wav`, { headers: { Authorization: auth }, cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!audio.ok) throw new Error(`recording fetch ${audio.status}`);
  const bytes = new Uint8Array(await audio.arrayBuffer());
  const form = new FormData();
  form.set("model_id", process.env.CRM_TRANSCRIBE_MODEL?.trim() || "scribe_v2");
  form.set("file", new Blob([bytes], { type: "audio/wav" }), "call.wav");
  form.set("use_multi_channel", "true");
  form.set("timestamps_granularity", "word");
  form.set("tag_audio_events", "false");
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": cfg.eleven }, body: form, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`speech-to-text ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { transcripts?: { words?: [] }[]; words?: [] };
  const transcripts = body.transcripts ?? [body];
  const pcm = decodeWav(bytes);
  return transcriptLines(pcm ? markBackground(transcripts, pcm) : transcripts);
}

const SYSTEM = `You write up a sales call for a CRM, from its transcript. The caller is on our side; the other person is the client (a prospect or customer).

The transcript has one line per side of the phone call. Quiet background speech (a passenger, a radio, someone else in the room) has already been taken out, but some may slip through: a fragment that doesn't follow the conversation ("should have been told", an unrelated remark) is background, not something the client said. Leave it out of the summary and never attribute it to them.

Return:
- summary: 2 to 5 lines, each starting with "- ". Plain, specific words: who they spoke to, what the client said they need or object to, what was agreed, how it ended. No filler, no praise, nothing that wasn't said. If nobody really talked (voicemail, wrong number, a gatekeeper who hung up), say that in one line.
- next_steps: what our side now has to do, as tasks. Only steps that were agreed on or plainly needed from what was said (they asked for an email, a callback time was set, we promised a proposal). Never invent steps. Usually 0 to 3, at most 5.
  - title: a short imperative a busy person can act on, naming the thing, e.g. "Email Dr. Lee the before/after examples", "Call back to talk pricing with the surgeon". Under 80 characters.
  - kind: email, call, meeting or other.
  - due_date: YYYY-MM-DD, worked out from what was said against the call's date and weekday ("tomorrow", "Thursday", "next week" = next Monday). If no day was said: today for an email or anything promised "right after the call", otherwise the next business day.
  - due_time: "HH:mm" in 24-hour time when a clock time was said ("call me at 3" = "15:00"), otherwise "".
  - part_of_day: morning, afternoon or evening when only that was said ("tomorrow afternoon"), otherwise none.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "next_steps"],
  properties: {
    summary: { type: "string" },
    next_steps: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "kind", "due_date", "due_time", "part_of_day"],
        properties: {
          title: { type: "string" },
          kind: { type: "string", enum: ["email", "call", "meeting", "other"] },
          due_date: { type: "string" },
          due_time: { type: "string" },
          part_of_day: { type: "string", enum: ["morning", "afternoon", "evening", "none"] },
        },
      },
    },
  },
} as const;

async function writeUp(input: { lines: TranscriptLine[]; caller: string; client: string; company: string | null; startedAt: string; zone: string; createMessage: CreateMessage }) {
  const at = DateTime.fromISO(input.startedAt).setZone(input.zone);
  const res = await callModel({
    task: "call_notes",
    tier: "opus",
    agentId: null,
    runId: null,
    createMessage: input.createMessage,
    params: {
      max_tokens: 4000,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            call_started: at.toFormat("cccc, yyyy-MM-dd, h:mm a"),
            timezone: input.zone,
            caller: input.caller,
            client: input.client,
            client_company: input.company,
            transcript: transcriptText(input.lines, [input.caller, input.client]),
          }),
        },
      ],
    },
  });
  const msg = res.message;
  if (msg.stop_reason === "refusal") throw new Error("the model declined to write up this call");
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  const out = JSON.parse(text) as { summary: string; next_steps: CallStep[] };
  const steps = (out.next_steps ?? []).filter((s) => s.title?.trim()).slice(0, 5);
  return { summary: out.summary.trim(), steps };
}

type ClaimedCall = { id: string; agency_id: string; client_id: string; caller: string | null; recording_url: string | null; recording_seconds: number | null; started_at: string; notes_attempts: number; transcript: TranscriptLine[] | null };

/**
 * Transcribes and writes up one call, once: the row is claimed first (status "working"), so the webhook and
 * the cron never both do it. Returns what happened, for the cron's log.
 */
export async function processCallNotes(callId: string): Promise<string> {
  // Whose keys: the call's agency (an agency without an ElevenLabs key gets no transcript, so the call is skipped)
  const { data: pre } = await supabaseAdmin.from("crm_calls").select("agency_id").eq("id", callId).maybeSingle();
  if (!pre) return "gone";
  const calling = await callingForAgency(pre.agency_id as string);
  if (!calling?.eleven) {
    await supabaseAdmin.from("crm_calls").update({ notes_status: "skipped" }).eq("id", callId).is("notes_status", null);
    return "no transcription key";
  }
  const cfg: NotesConfig = { ...calling, eleven: calling.eleven };
  const now = Date.now();
  const stale = new Date(now - 15 * MIN).toISOString();
  const { data: claimed, error } = await supabaseAdmin
    .from("crm_calls")
    .update({ notes_status: "working", notes_at: new Date(now).toISOString() })
    .eq("id", callId)
    .not("recording_url", "is", null)
    .lt("notes_attempts", MAX_ATTEMPTS)
    .or(`notes_status.is.null,notes_status.eq.failed,and(notes_status.eq.working,notes_at.lt."${stale}")`)
    .select("id, agency_id, client_id, caller, recording_url, recording_seconds, started_at, notes_attempts, transcript")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!claimed) return "already handled";
  const call = claimed as ClaimedCall;
  await supabaseAdmin.from("crm_calls").update({ notes_attempts: call.notes_attempts + 1 }).eq("id", call.id);

  try {
    if ((call.recording_seconds ?? 0) < 5) {
      await supabaseAdmin.from("crm_calls").update({ notes_status: "skipped" }).eq("id", call.id);
      return "too short";
    }
    // A retry after the write-up failed reuses the transcript instead of paying to transcribe it again
    let lines = call.transcript?.length ? call.transcript : null;
    if (!lines) {
      lines = await transcribe(cfg, call.recording_url!);
      if (lines.length) await supabaseAdmin.from("crm_calls").update({ transcript: lines }).eq("id", call.id);
    }
    if (!lines.length) {
      await supabaseAdmin.from("crm_calls").update({ notes_status: "skipped", transcript: [] }).eq("id", call.id);
      return "nobody spoke";
    }
    // Transcript only: the agency hasn't added an Anthropic key for the write-up
    if (!cfg.writeUp) {
      await supabaseAdmin.from("crm_calls").update({ notes_status: "done", transcript: lines }).eq("id", call.id);
      return "done: transcript only";
    }
    const [{ data: client }, settings] = await Promise.all([
      supabaseAdmin.from("crm_clients").select("id, name, company, phone").eq("id", call.client_id).maybeSingle(),
      getSettings(call.agency_id),
    ]);
    if (!client) throw new Error("client gone");
    const zone = settings.timezone;
    const caller = call.caller?.trim() || "Caller";
    const clientName = client.name?.trim() || client.company?.trim() || "Client";
    const { summary, steps } = await writeUp({ lines, caller, client: clientName, company: client.company, startedAt: call.started_at, zone, createMessage: createMessageFor(cfg) });

    const tasks = steps.map((s) => ({ step: s, due: resolveDue(s, zone, Date.now()) }));
    const whenOf = (d: ReturnType<typeof resolveDue>) => (d.due_at ? DateTime.fromISO(d.due_at).setZone(zone).toFormat("ccc, LLL d 'at' h:mm a") : DateTime.fromISO(d.due_on).toFormat("ccc, LLL d"));
    const at = DateTime.fromISO(call.started_at).setZone(zone);
    const body = [
      `📞 Call summary · ${at.toFormat("LLL d, h:mm a")} · ${clock(call.recording_seconds)}`,
      summary,
      tasks.length ? `Next steps (added to Tasks):\n${tasks.map((t) => `- ${t.step.title.trim()} · ${whenOf(t.due)}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 10000);

    const { error: noteError } = await supabaseAdmin.from("crm_notes").insert({ agency_id: call.agency_id, client_id: call.client_id, body, author: "Migz (call notes)" });
    if (noteError) throw new Error(`note: ${noteError.message}`);
    if (tasks.length) {
      const { error: taskError } = await supabaseAdmin.from("crm_tasks").insert(
        tasks.map((t) => ({
          agency_id: call.agency_id,
          client_id: call.client_id,
          call_id: call.id,
          title: t.step.title.trim().slice(0, 200),
          due_on: t.due.due_on,
          due_at: t.due.due_at,
          remind_at: t.due.remind_at,
          created_by: "Migz (from the call)",
        })),
      );
      if (taskError) console.error("crm call tasks failed", call.id, taskError.message);
    }
    await supabaseAdmin.from("crm_calls").update({ notes_status: "done", transcript: lines, summary }).eq("id", call.id);

    if (crmSlackReady()) {
      try {
        await tellAgency(call.agency_id, callNotesText(client, summary, tasks.map((t) => ({ title: t.step.title.trim(), when: whenOf(t.due) }))));
      } catch (e) {
        console.error("crm call notes slack failed", call.id, e);
      }
    }
    return `done: ${tasks.length} tasks`;
  } catch (e) {
    console.error("crm call notes failed", call.id, e);
    await supabaseAdmin.from("crm_calls").update({ notes_status: "failed" }).eq("id", call.id);
    return `failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** For the cron: recordings from the last RETRY_DAYS days with no notes yet, failed ones (up to 3 tries) and stuck ones. */
export async function runPendingCallNotes(limit = 2) {
  const now = Date.now();
  const { data, error } = await supabaseAdmin
    .from("crm_calls")
    .select("id")
    .not("recording_url", "is", null)
    .lt("notes_attempts", MAX_ATTEMPTS)
    .gt("started_at", new Date(now - RETRY_DAYS * 24 * 60 * MIN).toISOString())
    .or(`notes_status.is.null,notes_status.eq.failed,and(notes_status.eq.working,notes_at.lt."${new Date(now - 15 * MIN).toISOString()}")`)
    .order("started_at")
    .limit(limit);
  if (error) {
    // Before migration 20261229000000 there's nothing to do
    if (/notes_status|notes_attempts/.test(error.message)) return { due: 0, sent: 0, skipped: "Run migration 20261229000000_crm_call_notes.sql" };
    throw new Error(error.message);
  }
  let sent = 0;
  const results: string[] = [];
  for (const c of data ?? []) {
    const result = await processCallNotes(c.id);
    results.push(`${c.id}: ${result}`);
    if (result.startsWith("done")) sent++;
  }
  return { due: data?.length ?? 0, sent, results };
}
