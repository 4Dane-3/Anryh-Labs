"use server";

import { revalidatePath } from "next/cache";
import { getCrm, need } from "@/lib/crm/agency";
import { COACH_PLAN_MIGRATION, DEFAULT_PLAN, MAX_PLAN } from "@/lib/room/core";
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
