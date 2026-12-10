import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { callingConfig } from "@/lib/crm/calls";
import { clock, samePhone } from "@/lib/crm/calls-core";
import { appUrl } from "@/lib/crm/email";
import { tellAgency } from "@/lib/crm/slack";
import { clientLabel } from "@/lib/crm/types";

// Voicemail on our CRM caller ID. Only Anryh Labs' own agency calls out (one caller ID), so a call back to it
// belongs to that agency. The message is transcribed by ElevenLabs, noted on the caller's client page when we
// know their number, and DMed to the team on Slack with a link to play it.

/** The agency our caller ID belongs to (Anryh Labs, is_home). */
export async function homeAgencyId(): Promise<string | null> {
  const { data } = await supabaseAdmin.from("crm_agencies").select("id").eq("is_home", true).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** The agency's client with this phone number, if any (newest first when several share it). */
export async function clientByPhone(agencyId: string, phone: string) {
  const last4 = phone.replace(/\D/g, "").slice(-4);
  if (last4.length < 4) return null;
  const { data } = await supabaseAdmin
    .from("crm_clients")
    .select("id, name, company, phone")
    .eq("agency_id", agencyId)
    .ilike("phone", `%${last4.slice(0, 2)}%${last4.slice(2)}%`)
    .order("created_at", { ascending: false })
    .limit(50);
  return ((data ?? []) as { id: string; name: string | null; company: string | null; phone: string | null }[]).find((c) => samePhone(c.phone, phone)) ?? null;
}

/** The message as plain text (ElevenLabs Scribe, one speaker). Empty when nothing was said. */
async function transcribe(recordingUrl: string): Promise<string> {
  const cfg = callingConfig();
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!cfg || !key || process.env.CRM_CALL_NOTES === "off") return "";
  const auth = `Basic ${Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64")}`;
  const audio = await fetch(`${recordingUrl}.mp3`, { headers: { Authorization: auth }, cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!audio.ok) throw new Error(`recording fetch ${audio.status}`);
  const form = new FormData();
  form.set("model_id", process.env.CRM_TRANSCRIBE_MODEL?.trim() || "scribe_v2");
  form.set("file", new Blob([await audio.arrayBuffer()], { type: "audio/mpeg" }), "voicemail.mp3");
  form.set("tag_audio_events", "false");
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`speech-to-text ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (((await res.json()) as { text?: string }).text ?? "").trim();
}

/**
 * After Twilio delivers a voicemail recording: transcribe it, add a note to the client (when we know them) and DM
 * the team. A failed transcription still sends the ping, without the words. Runs once (status claims it).
 */
export async function processVoicemail(id: string) {
  const { data: vm } = await supabaseAdmin
    .from("crm_voicemails")
    .update({ status: "notifying" })
    .eq("id", id)
    .eq("status", "recorded")
    .select("id, agency_id, client_id, from_phone, recording_url, recording_seconds")
    .maybeSingle();
  if (!vm?.recording_url) return;

  let transcript = "";
  try {
    transcript = await transcribe(vm.recording_url);
  } catch (e) {
    console.error("crm voicemail transcribe failed", id, e);
  }

  const { data: client } = vm.client_id ? await supabaseAdmin.from("crm_clients").select("id, name, company, phone").eq("id", vm.client_id).maybeSingle() : { data: null };
  const length = clock(vm.recording_seconds);
  if (client) {
    const body = `📞 Voicemail (${length})\n${transcript ? `"${transcript}"` : "No transcript. Play it from the Slack message."}`;
    const { error } = await supabaseAdmin.from("crm_notes").insert({ agency_id: vm.agency_id, client_id: client.id, body, author: "Migz (voicemail)" });
    if (error) console.error("crm voicemail note failed", id, error.message);
  }

  const title = client ? `*${client.company?.trim() || clientLabel(client)}*${client.company?.trim() && client.name?.trim() ? ` (${client.name.trim()})` : ""} · ${vm.from_phone} · <${appUrl()}/crm/clients/${client.id}|Open>` : `*Unknown caller* · ${vm.from_phone} (not in the CRM)`;
  const text = [`📞 New voicemail (${length}): ${title}`, transcript ? `> ${transcript.replace(/\n+/g, " ").slice(0, 1500)}` : "_No transcript._", `<${appUrl()}/api/crm/voicemails/${vm.id}/audio|▶︎ Play it>`].join("\n");
  try {
    await tellAgency(vm.agency_id, text);
  } catch (e) {
    console.error("crm voicemail slack failed", id, e);
  }
  await supabaseAdmin.from("crm_voicemails").update({ status: "notified", transcript: transcript || null }).eq("id", vm.id);
}
