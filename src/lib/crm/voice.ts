import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { cleanElevenLabsId } from "@/lib/voice/elevenlabs";
import { openSecret, sealSecret } from "@/lib/crm/secrets";
import { displayPhone } from "@/lib/booking/call";

/** "+15555550100" → "(555) 555-0100"; other formats as ElevenLabs gave them. */
const pretty = (n: string | null) => (n && /^\+1\d{10}$/.test(n) ? displayPhone(n) : n);

// An agency's own ElevenLabs voice agent, for live demo calls from the CRM (Anryh Labs uses Emma from
// Admin → Voice). The agency builds the agent in ElevenLabs and imports a phone number; here they connect it
// with their API key. The key is sealed before it's stored and never leaves the server.

const API = "https://api.elevenlabs.io";

export type AgencyVoice = {
  connected: boolean;
  /** Stored, but the key no longer decrypts (CRM_SECRETS_KEY changed): reconnect */
  broken?: boolean;
  agentId?: string;
  agentName?: string | null;
  phoneNumberId?: string;
  phoneNumber?: string | null;
  provider?: "twilio" | "sip_trunk";
  ready: boolean; // the migration has run
};

type Row = { api_key_enc: string; agent_id: string; agent_name: string | null; phone_number_id: string; phone_number: string | null; provider: "twilio" | "sip_trunk" };

async function row(agencyId: string): Promise<{ row: Row | null; ready: boolean }> {
  const { data, error } = await supabaseAdmin.from("crm_agency_voice").select("api_key_enc, agent_id, agent_name, phone_number_id, phone_number, provider").eq("agency_id", agencyId).maybeSingle();
  return { row: (data as Row | null) ?? null, ready: !error };
}

/** What the settings page and the Demo call button show. Never includes the key. */
export async function getAgencyVoice(agencyId: string): Promise<AgencyVoice> {
  const { row: r, ready } = await row(agencyId);
  if (!r) return { connected: false, ready };
  const broken = !openSecret(r.api_key_enc);
  return { connected: !broken, broken, agentId: r.agent_id, agentName: r.agent_name, phoneNumberId: r.phone_number_id, phoneNumber: pretty(r.phone_number), provider: r.provider, ready };
}

/** Everything a call needs, key included. Server only, for placing the call. */
export async function agencyVoiceCredentials(agencyId: string) {
  const { row: r } = await row(agencyId);
  const apiKey = openSecret(r?.api_key_enc);
  if (!r || !apiKey) return null;
  return { apiKey, agentId: r.agent_id, phoneNumberId: r.phone_number_id, provider: r.provider, phoneNumber: pretty(r.phone_number) };
}

async function get<T>(path: string, apiKey: string): Promise<{ ok: true; data: T } | { ok: false; status: number }> {
  try {
    const res = await fetch(`${API}${path}`, { headers: { "xi-api-key": apiKey }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0 };
  }
}

/**
 * Checks the key, agent and number with ElevenLabs (read-only lookups, nothing is generated or dialed), then
 * stores them. A blank key keeps the one already saved, so an owner can swap the agent without re-pasting it.
 */
export async function connectAgencyVoice(input: { agencyId: string; apiKey: string; agentId: string; phoneNumberId: string; by: string }): Promise<{ ok: true; voice: AgencyVoice } | { ok: false; error: string }> {
  const agentId = cleanElevenLabsId(input.agentId, "agent_");
  const phoneNumberId = cleanElevenLabsId(input.phoneNumberId, "phnum_");
  if (!/^agent_[A-Za-z0-9]+$/.test(agentId)) return { ok: false, error: "Paste the agent ID from ElevenLabs. It starts with agent_." };
  if (!/^phnum_[A-Za-z0-9]+$/.test(phoneNumberId)) return { ok: false, error: "Paste the phone number ID from ElevenLabs (Phone Numbers). It starts with phnum_." };
  const apiKey = input.apiKey.trim() || (await agencyVoiceCredentials(input.agencyId))?.apiKey || "";
  if (!apiKey) return { ok: false, error: "Paste your ElevenLabs API key." };
  if (apiKey.length > 200 || /\s/.test(apiKey)) return { ok: false, error: "That doesn't look like an ElevenLabs API key." };

  const agent = await get<{ agent_id?: string; name?: string }>(`/v1/convai/agents/${agentId}`, apiKey);
  if (!agent.ok) {
    if (agent.status === 401) return { ok: false, error: "ElevenLabs didn't accept that API key. Make one under Developers → API Keys, with access to Agents." };
    if (agent.status === 404) return { ok: false, error: "ElevenLabs can't find that agent with this key. Check the agent ID and that it's in the same workspace as the key." };
    return { ok: false, error: `Couldn't reach ElevenLabs to check the agent${agent.status ? ` (${agent.status})` : ""}. Try again.` };
  }
  const phone = await get<{ phone_number?: string; provider?: string }>(`/v1/convai/phone-numbers/${phoneNumberId}`, apiKey);
  if (!phone.ok) {
    if (phone.status === 404) return { ok: false, error: "ElevenLabs can't find that phone number ID with this key. Import a Twilio or SIP number under Phone Numbers first." };
    return { ok: false, error: `Couldn't check the phone number with ElevenLabs${phone.status ? ` (${phone.status})` : ""}.` };
  }
  const provider = phone.data.provider === "sip_trunk" ? "sip_trunk" : "twilio";

  const { error } = await supabaseAdmin.from("crm_agency_voice").upsert({
    agency_id: input.agencyId,
    api_key_enc: sealSecret(apiKey),
    agent_id: agentId,
    agent_name: agent.data.name?.slice(0, 120) ?? null,
    phone_number_id: phoneNumberId,
    phone_number: phone.data.phone_number ?? null,
    provider,
    connected_by: input.by,
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: error.code === "42P01" || error.code === "PGRST205" ? "Run migration 20261227000000_crm_agency_voice_slack.sql first." : "Couldn't save the connection." };
  return { ok: true, voice: await getAgencyVoice(input.agencyId) };
}

export async function disconnectAgencyVoice(agencyId: string) {
  const { error } = await supabaseAdmin.from("crm_agency_voice").delete().eq("agency_id", agencyId);
  return !error;
}
