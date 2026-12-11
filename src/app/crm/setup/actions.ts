"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getCrm } from "@/lib/crm/agency";
import { setupChecklist } from "@/lib/crm/setup";

/** Opens the CRM once every required step is done (checked again here, not trusted from the page). */
export async function finishSetup(): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  if (!ctx.canManage) return { ok: false, error: "Only the agency's owners can finish setup." };
  const { items, ready } = await setupChecklist(ctx);
  if (!ready) return { ok: false, error: `Still to do: ${items.filter((i) => !i.done).map((i) => i.label.charAt(0).toLowerCase() + i.label.slice(1)).join(", ")}.` };
  const { error } = await supabaseAdmin.from("crm_agencies").update({ setup_completed_at: new Date().toISOString() }).eq("id", ctx.agency.id).is("setup_completed_at", null);
  if (error) return { ok: false, error: "Couldn't save. Try again." };
  revalidatePath("/crm", "layout");
  return { ok: true };
}
