import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { missingTable } from "@/lib/crm/data";
import type { CrmCall } from "@/lib/crm/calls-core";

// Calling from the CRM: reads and Twilio request helpers. Each agency's setup is in calling.ts (docs/crm-calling.md).

/** A client's calls, newest first (empty before migration 20261228000000). */
export async function getClientCalls(agencyId: string, clientId: string): Promise<{ ready: boolean; calls: CrmCall[] }> {
  const base = "id, agency_id, client_id, member_id, caller, to_phone, from_phone, call_sid, status, duration_seconds, recording_sid, recording_seconds, started_at, ended_at";
  const read = (cols: string) => supabaseAdmin.from("crm_calls").select(cols).eq("agency_id", agencyId).eq("client_id", clientId).order("started_at", { ascending: false }).limit(100);
  const notes = `${base}, transcript, summary, notes_status, notes_attempts`;
  let { data, error } = await read(`${notes}, coaching`);
  // Before the coaching migration (20270120000000)
  if (error?.code === "42703") ({ data, error } = await read(notes));
  // Before the call notes migration (20261229000000) those columns aren't there yet
  if (error?.code === "42703") ({ data, error } = await read(base));
  if (missingTable(error)) return { ready: false, calls: [] };
  if (error) throw new Error(error.message);
  return { ready: true, calls: (data ?? []) as unknown as CrmCall[] };
}

/** Twilio posts form fields; this reads them into a plain object for the signature check. */
export async function twilioForm(req: Request) {
  return Object.fromEntries((await req.formData()).entries()) as Record<string, string>;
}

export const twimlResponse = (body: string) => new Response(body, { headers: { "Content-Type": "text/xml" } });
