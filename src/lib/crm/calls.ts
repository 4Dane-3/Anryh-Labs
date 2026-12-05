import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { missingTable } from "@/lib/crm/data";
import type { CrmCall } from "@/lib/crm/calls-core";

// Calling from the CRM: setup and reads. Only Anryh Labs' own agency calls for now (one caller ID, ours).
// Setup is in docs/crm-calling.md.

export function callingConfig() {
  const c = {
    accountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
    authToken: process.env.TWILIO_AUTH_TOKEN ?? "",
    apiKey: process.env.TWILIO_API_KEY ?? "",
    apiSecret: process.env.TWILIO_API_SECRET ?? "",
    appSid: process.env.TWILIO_TWIML_APP_SID ?? "",
    callerId: process.env.TWILIO_CRM_CALLER_ID ?? "",
    base: process.env.APP_URL?.replace(/\/$/, "") ?? "",
  };
  return Object.values(c).every(Boolean) ? c : null;
}

export const callingReady = () => !!callingConfig();

/** A client's calls, newest first (empty before migration 20261228000000). */
export async function getClientCalls(agencyId: string, clientId: string): Promise<{ ready: boolean; calls: CrmCall[] }> {
  const { data, error } = await supabaseAdmin
    .from("crm_calls")
    .select("id, agency_id, client_id, member_id, caller, to_phone, from_phone, call_sid, status, duration_seconds, recording_sid, recording_seconds, started_at, ended_at")
    .eq("agency_id", agencyId)
    .eq("client_id", clientId)
    .order("started_at", { ascending: false })
    .limit(100);
  if (missingTable(error)) return { ready: false, calls: [] };
  if (error) throw new Error(error.message);
  return { ready: true, calls: (data ?? []) as CrmCall[] };
}

/** Twilio posts form fields; this reads them into a plain object for the signature check. */
export async function twilioForm(req: Request) {
  return Object.fromEntries((await req.formData()).entries()) as Record<string, string>;
}

export const twimlResponse = (body: string) => new Response(body, { headers: { "Content-Type": "text/xml" } });
