"use server";

import { revalidatePath } from "next/cache";
import { getCrm, need } from "@/lib/crm/agency";
import { COACH_PLAN_MIGRATION, DEFAULT_PLAN, MAX_PLAN } from "@/lib/room/core";
import { MAX_SCRIPT, SCRIPT_COLUMN, SCRIPT_MIGRATION, tidyScript, type Script, type ScriptFor } from "@/lib/room/script";
import { supabaseAdmin } from "@/lib/supabase-admin";

/** How the coach should run this agency's calls. Saving it empty, or unchanged from ours, goes back to the built-in plan. */
export async function saveCoachPlan(text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const denied = need(ctx, "calendar", "clients");
  if (denied) return { ok: false, error: denied };
  const plan = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (plan.length > MAX_PLAN) return { ok: false, error: `That's too long for the coach to use during a call. Keep it under ${MAX_PLAN.toLocaleString("en-US")} characters.` };
  const { error } = await supabaseAdmin.from("crm_settings").upsert({ agency_id: ctx.agency.id, coach_plan: plan && plan !== DEFAULT_PLAN ? plan : null, updated_at: new Date().toISOString() });
  if (error) {
    console.error("coach plan didn't save", error);
    return { ok: false, error: /coach_plan/.test(error.message) ? `Run migration ${COACH_PLAN_MIGRATION} first.` : "Couldn't save it. Try again." };
  }
  revalidatePath("/crm/meeting-room");
  return { ok: true };
}

/** The script the coach feeds line by line on video calls, or on phone calls from the CRM. null takes it away. */
export async function saveCoachScript(use: ScriptFor, script: Script | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  if (use !== "video" && use !== "phone") return { ok: false, error: "Couldn't save it. Try again." };
  // The same people who can change the coach's plan for video calls, and its answers for phone calls
  const denied = use === "video" ? need(ctx, "calendar", "clients") : ctx.canManage ? null : "Only the agency's owners can change the call script.";
  if (denied) return { ok: false, error: denied };
  const text = tidyScript(String(script?.text ?? ""));
  if (script && !text) return { ok: false, error: "The script is empty." };
  if (text.length > MAX_SCRIPT) return { ok: false, error: `That's too long for the coach to use during a call. Keep it under ${MAX_SCRIPT.toLocaleString("en-US")} characters.` };
  const column = SCRIPT_COLUMN[use];
  const { error } = await supabaseAdmin.from("crm_settings").upsert({ agency_id: ctx.agency.id, [column]: script ? { name: String(script.name ?? "").trim().slice(0, 160) || "Your script", text } : null, updated_at: new Date().toISOString() });
  if (error) {
    console.error("coach script didn't save", error);
    return { ok: false, error: error.message.includes(column) ? `Run migration ${SCRIPT_MIGRATION} first.` : "Couldn't save it. Try again." };
  }
  revalidatePath(use === "video" ? "/crm/meeting-room" : "/crm/settings");
  return { ok: true };
}
