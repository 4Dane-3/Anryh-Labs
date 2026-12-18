"use server";

import { revalidatePath } from "next/cache";
import { getCrm, need, senderName } from "@/lib/crm/agency";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { displayPhone, usPhone } from "@/lib/booking/call";
import { isDoNotCall } from "@/lib/voice/dial";
import { placeOutboundCall } from "@/lib/voice/elevenlabs";
import { agencyVoiceCredentials } from "@/lib/crm/voice";
import { getSettings } from "@/lib/crm/data";
import { runEmmaDemo } from "@/lib/voice/emma-demo";

// A live demo from the CRM: the agency's own ElevenLabs agent calls the number typed in, right now, usually the
// prospect's cell while they're on the sales call. The agent's script lives in ElevenLabs; these values fill
// its dynamic variables ({{first_name}}, {{company}}, …). Anryh Labs' team gets Emma, as a hair clinic, the same
// call as Admin → Voice (lib/voice/emma-demo.ts).

type Result = { ok: true; message: string; simulated: boolean } | { ok: false; error: string };

export type CrmDemoCallInput = {
  /** The client it's for (the call is noted on them), or null from the sidebar's Demo call */
  clientId: string | null;
  phone: string;
  firstName: string;
  company: string; // the business the agent speaks for
  city: string;
  interest: string; // what the caller asked about, as the agent should hear it
  consent: boolean;
};

/** The client a demo is for: null when there isn't one, false when the id doesn't belong to this agency. */
async function clientFor(agencyId: string, id: string | null | undefined): Promise<{ id: string } | null | false> {
  if (!id) return null;
  const { data } = await supabaseAdmin.from("crm_clients").select("id").eq("agency_id", agencyId).eq("id", id).maybeSingle();
  return data ? { id: data.id as string } : false;
}

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ").slice(0, max) : "");

export async function placeCrmDemoCall(input: CrmDemoCallInput): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const denied = need(ctx, "calls");
  if (denied) return { ok: false, error: denied };
  const ag = ctx.agency.id;
  if (ctx.agency.is_home) return emmaDemo(ctx.member.email, ag, input);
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

  const client = await clientFor(ag, input.clientId);
  if (client === false) return { ok: false, error: "That client is gone." };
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
      client_id: client?.id ?? "",
      demo: "true",
    },
    { agentId: creds.agentId, apiKey: creds.apiKey, phoneNumberId: creds.phoneNumberId, provider: creds.provider },
  );
  if (!result.ok) return { ok: false, error: `The call didn't start: ${result.error}` };

  if (client) {
    await supabaseAdmin.from("crm_notes").insert({
      agency_id: ag,
      client_id: client.id,
      body: `Demo call ${result.simulated ? "simulated (not dialed)" : "placed"} to ${displayPhone(phone)} as ${company}.`,
      author: ctx.member.email,
    });
    revalidatePath(`/crm/clients/${client.id}`);
  }
  return result.simulated
    ? { ok: true, simulated: true, message: "Simulated, nothing was dialed (outside production the app only dials VOICE_TEST_NUMBER, and only with VOICE_LIVE_CALLS=1)." }
    : { ok: true, simulated: false, message: `Your agent is calling ${displayPhone(phone)} now${creds.phoneNumber ? ` from ${creds.phoneNumber}` : ""}.` };
}

/**
 * The account Emma's demo leads go on: one with "demo" in its name (as Admin → Voice picks by default), else
 * CRM_DEMO_ACCOUNT_SLUG.
 */
async function demoAccountId(): Promise<string | null> {
  const { data } = await supabaseAdmin.from("agents").select("id").ilike("full_name", "%demo%").order("full_name").limit(1).maybeSingle();
  if (data?.id) return data.id as string;
  const slug = process.env.CRM_DEMO_ACCOUNT_SLUG?.trim();
  if (!slug) return null;
  const { data: bySlug } = await supabaseAdmin.from("agents").select("id").eq("slug", slug).maybeSingle();
  return (bySlug?.id as string | undefined) ?? null;
}

/** Anryh Labs' team: Emma calls the prospect as a hair clinic, from the client's page in the CRM. */
async function emmaDemo(by: string, agencyId: string, input: CrmDemoCallInput): Promise<Result> {
  if (!input.consent) return { ok: false, error: "Only call someone who has said yes to the call." };
  const client = await clientFor(agencyId, input.clientId);
  if (client === false) return { ok: false, error: "That client is gone." };
  const accountId = await demoAccountId();
  if (!accountId) return { ok: false, error: "There's no demo account for Emma's demo leads. Add an account with \"Demo\" in its name, or set CRM_DEMO_ACCOUNT_SLUG." };
  const settings = await getSettings(agencyId);
  const company = clean(input.company, 80);
  const result = await runEmmaDemo(
    {
      accountId,
      phone: input.phone ?? "",
      firstName: clean(input.firstName, 40),
      company,
      business: "hair clinic",
      city: clean(input.city, 60),
      address: "",
      roofIssue: "",
      interest: clean(input.interest, 200),
      serviceArea: "",
      hours: "",
      timezone: settings.timezone,
    },
    `Demo call placed from the CRM by ${by}. The person asked for this call.`,
  );
  if (!result.ok) return result;
  if (!client) return result;
  const phone = usPhone(input.phone ?? "");
  await supabaseAdmin.from("crm_notes").insert({
    agency_id: agencyId,
    client_id: client.id,
    body: `Emma demo call ${result.simulated ? "simulated (not dialed)" : "placed"} to ${phone ? displayPhone(phone) : input.phone} as ${company}.`,
    author: by,
  });
  revalidatePath(`/crm/clients/${client.id}`);
  return result;
}
