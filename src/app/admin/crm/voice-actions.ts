"use server";

import { revalidatePath } from "next/cache";
import { getCrm, need, senderName } from "@/lib/crm/agency";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { displayPhone, usPhone } from "@/lib/booking/call";
import { isDoNotCall } from "@/lib/voice/dial";
import { placeOutboundCall } from "@/lib/voice/elevenlabs";
import { agencyVoiceCredentials } from "@/lib/crm/voice";
import { getSettings } from "@/lib/crm/data";

// A live demo from the CRM: the agency's own ElevenLabs agent calls the number typed in, right now, usually the
// prospect's cell while they're on the sales call. The agent's script lives in ElevenLabs; these values fill
// its dynamic variables ({{first_name}}, {{company}}, …). Anryh Labs uses Emma from Admin → Voice instead.

type Result = { ok: true; message: string; simulated: boolean } | { ok: false; error: string };

export type CrmDemoCallInput = {
  clientId: string;
  phone: string;
  firstName: string;
  company: string; // the business the agent speaks for
  city: string;
  interest: string; // what the caller asked about, as the agent should hear it
  consent: boolean;
};

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ").slice(0, max) : "");

export async function placeCrmDemoCall(input: CrmDemoCallInput): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const denied = need(ctx, "calls");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  if (ctx.agency.is_home) return { ok: false, error: "Anryh Labs' demo calls use Emma: Admin → Voice." };
  if (!input.consent) return { ok: false, error: "Only call someone who has said yes to the call." };
  const creds = await agencyVoiceCredentials(ag);
  if (!creds) return { ok: false, error: "Connect your ElevenLabs agent first: CRM Settings → Voice demo calls." };
  const phone = usPhone(input.phone ?? "");
  if (!phone) return { ok: false, error: "Enter a US phone number with its area code." };
  if (await isDoNotCall(phone)) return { ok: false, error: "That number is on the do-not-call list." };
  const firstName = clean(input.firstName, 40);
  if (!firstName) return { ok: false, error: "Add the first name the agent should use." };
  const company = clean(input.company, 80);
  if (!company) return { ok: false, error: "Add the company name the agent speaks for." };

  const { data: client } = await supabaseAdmin.from("crm_clients").select("id").eq("agency_id", ag).eq("id", input.clientId).maybeSingle();
  if (!client) return { ok: false, error: "That client is gone." };
  const settings = await getSettings(ag);

  const result = await placeOutboundCall(
    phone,
    {
      first_name: firstName,
      company,
      city: clean(input.city, 60),
      interest: clean(input.interest, 200),
      caller_name: senderName(ctx.member, settings.from_name),
      agency_name: ctx.agency.name,
      client_id: client.id,
      demo: "true",
    },
    { agentId: creds.agentId, apiKey: creds.apiKey, phoneNumberId: creds.phoneNumberId, provider: creds.provider },
  );
  if (!result.ok) return { ok: false, error: `The call didn't start: ${result.error}` };

  await supabaseAdmin.from("crm_notes").insert({
    agency_id: ag,
    client_id: client.id,
    body: `Demo call ${result.simulated ? "simulated (not dialed)" : "placed"} to ${displayPhone(phone)} as ${company}.`,
    author: ctx.member.email,
  });
  revalidatePath(`/crm/clients/${client.id}`);
  return result.simulated
    ? { ok: true, simulated: true, message: "Simulated, nothing was dialed (outside production the app only dials VOICE_TEST_NUMBER, and only with VOICE_LIVE_CALLS=1)." }
    : { ok: true, simulated: false, message: `Your agent is calling ${displayPhone(phone)} now${creds.phoneNumber ? ` from ${creds.phoneNumber}` : ""}.` };
}
