"use server";

import { revalidatePath } from "next/cache";
import { getCrm, need } from "@/lib/crm/agency";
import { callingForAgency } from "@/lib/crm/calling";
import { createMessageFor } from "@/lib/crm/call-notes";
import { reviewCall } from "@/lib/crm/call-review";
import type { TranscriptLine } from "@/lib/crm/calls-core";
import { allowWithin } from "@/lib/rate-limit";
import { supabaseAdmin } from "@/lib/supabase-admin";

/** Asks the coach about a call that has a transcript but no review: one from before this existed, or that failed. */
export async function coachCall(callId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const no = (error: string) => ({ ok: false as const, error });
  const ctx = await getCrm().catch(() => null);
  if (!ctx) return no("Sign in to the CRM again.");
  const denied = need(ctx, "calls");
  if (denied) return no(denied);
  if (ctx.visiting) return no("Staff can't do this while visiting.");
  if (typeof callId !== "string" || !/^[0-9a-f-]{36}$/i.test(callId)) return no("That call is gone.");
  if (!(await allowWithin(`crm-review:${ctx.member.id}`, 60, 6))) return no("Too many at once. Wait a minute.");
  const { data: call } = await supabaseAdmin.from("crm_calls").select("client_id, caller, transcript").eq("agency_id", ctx.agency.id).eq("id", callId).maybeSingle();
  if (!call) return no("That call is gone.");
  const lines = (call.transcript ?? []) as TranscriptLine[];
  if (!lines.length) return no("This call has no transcript to go on.");
  const cfg = await callingForAgency(ctx.agency.id);
  if (!cfg?.writeUp) return no("Add an Anthropic key in CRM Settings → Calling first.");
  const { data: client } = await supabaseAdmin.from("crm_clients").select("name, company").eq("agency_id", ctx.agency.id).eq("id", call.client_id).maybeSingle();
  const done = await reviewCall({ callId, agencyId: ctx.agency.id, home: ctx.agency.is_home, lines, caller: call.caller?.trim() || "Caller", client: client?.name?.trim() || client?.company?.trim() || "Client", createMessage: createMessageFor(cfg) });
  if (done !== "done") return no(done === "not ready" ? "Run migration 20270120000000_crm_call_coaching.sql first." : "The coach couldn't look at this call. Try again in a minute.");
  revalidatePath(`/crm/clients/${call.client_id}`);
  return { ok: true };
}
