import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getSettings } from "@/lib/crm/data";
import { calledValues, cityOf, detailChanges, emailSettles, type CallDetails, type DetailsClient } from "@/lib/crm/auto-core";
import { dayIn, type CrmColumn, type CustomValue } from "@/lib/crm/types";

// The writes behind auto-core.ts. None of these may break what called them (an email that already went out, a
// Twilio callback, the call notes), so problems are logged and the caller carries on.

export async function getColumns(agencyId: string): Promise<CrmColumn[]> {
  const { data, error } = await supabaseAdmin.from("crm_columns").select("id, label, type, options, position").eq("agency_id", agencyId).order("position");
  if (error) console.error("crm columns", error.message);
  return (data ?? []) as CrmColumn[];
}

/** The city to name in an email to this client. */
export async function clientCity(agencyId: string, client: { custom?: Record<string, CustomValue> | null } | null) {
  return client?.custom && Object.keys(client.custom).length ? cityOf(await getColumns(agencyId), client.custom) : null;
}

/**
 * Ticks off the client's open tasks that an email settles, and returns their titles. An email someone sent covers
 * tasks due in the coming week; one the CRM sent on its own covers what's due by today.
 */
export async function settleEmailTasks(agencyId: string, clientId: string, opts: { automatic?: boolean } = {}): Promise<string[]> {
  try {
    const { timezone } = await getSettings(agencyId);
    const { data, error } = await supabaseAdmin
      .from("crm_tasks")
      .select("id, title")
      .eq("agency_id", agencyId)
      .eq("client_id", clientId)
      .is("done_at", null)
      .lte("due_on", dayIn(timezone, Date.now(), opts.automatic ? 0 : 7));
    if (error) throw new Error(error.message);
    const ids = (data ?? []).filter((t) => emailSettles(t.title, opts.automatic)).map((t) => t.id);
    if (!ids.length) return [];
    const { data: done, error: upError } = await supabaseAdmin.from("crm_tasks").update({ done_at: new Date().toISOString() }).eq("agency_id", agencyId).in("id", ids).is("done_at", null).select("title");
    if (upError) throw new Error(upError.message);
    return (done ?? []).map((t) => t.title as string);
  } catch (e) {
    console.error("crm settle email tasks failed", clientId, e);
    return [];
  }
}

/** After a call that rang: a Lead becomes Called, and so does the agency's own "Called" column. */
export async function markCalled(agencyId: string, clientId: string) {
  // updated_at stays as it is: that's how the call notes tell whether a person edited the client since the call
  const { error } = await supabaseAdmin.from("crm_clients").update({ status: "called" }).eq("agency_id", agencyId).eq("id", clientId).eq("status", "lead");
  if (error) console.error("crm mark called failed (run migration 20270109000000_crm_called_status.sql?)", clientId, error.message);
  const [columns, { data: client }] = await Promise.all([getColumns(agencyId), supabaseAdmin.from("crm_clients").select("custom").eq("agency_id", agencyId).eq("id", clientId).maybeSingle()]);
  if (!client) return;
  const custom = (client.custom ?? {}) as Record<string, CustomValue>;
  const called = calledValues(columns, custom);
  if (!Object.keys(called).length) return;
  const { error: customError } = await supabaseAdmin.from("crm_clients").update({ custom: { ...custom, ...called } }).eq("agency_id", agencyId).eq("id", clientId);
  if (customError) console.error("crm called column failed", clientId, customError.message);
}

/** Fills in a client from what was said on a call. Returns the lines for the call's note ("Response: Said no"). */
export async function applyCallDetails(input: { agencyId: string; clientId: string; columns: CrmColumn[]; details: CallDetails; callStartedAt: string; callbackAt: string | null }): Promise<string[]> {
  const { agencyId, clientId } = input;
  try {
    const { data, error } = await supabaseAdmin.from("crm_clients").select("*").eq("agency_id", agencyId).eq("id", clientId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return [];
    const client = data as DetailsClient;
    const now = Date.now();
    const change = detailChanges({ client, columns: input.columns, details: input.details, callStartedAt: input.callStartedAt, callbackAt: input.callbackAt, now });
    if (!change.lines.length) return [];
    const row = { ...change.fields, ...(Object.keys(change.custom).length ? { custom: { ...(client.custom ?? {}), ...change.custom } } : {}), updated_at: new Date(now).toISOString() };
    const write = (r: Record<string, unknown>) => supabaseAdmin.from("crm_clients").update(r).eq("agency_id", agencyId).eq("id", clientId);
    let lines = change.lines;
    let { error: upError } = await write(row);
    if (upError?.code === "23505" && "email" in row) {
      // Another client already has that email: save the rest
      const rest = Object.fromEntries(Object.entries(row).filter(([k]) => k !== "email"));
      lines = lines.filter((l) => !l.startsWith("Email:"));
      if (!lines.length) return [];
      ({ error: upError } = await write(rest));
    }
    if (upError) throw new Error(upError.message);
    if (change.lost) {
      // Same as marking them Lost by hand: everything stops but the monthly retainer
      await supabaseAdmin
        .from("crm_followups")
        .update({ status: "stopped", stop_reason: "They said no on a call", next_send_at: null, updated_at: new Date(now).toISOString() })
        .eq("agency_id", agencyId)
        .eq("client_id", clientId)
        .in("status", ["active", "paused"])
        .neq("cadence", "monthly");
    }
    return lines;
  } catch (e) {
    console.error("crm call details failed", clientId, e);
    return [];
  }
}
