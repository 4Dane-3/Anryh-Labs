"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getCrm } from "@/lib/crm/agency";
import { readLayout } from "@/lib/crm/dashboard-core";

type Result = { ok: true } | { ok: false; error: string };

/** Saves this person's own dashboard layout (which widgets show, in which order). */
export async function saveDashboardLayout(layout: unknown): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const { error } = await supabaseAdmin.from("crm_members").update({ dashboard: readLayout(layout) }).eq("id", ctx.member.id);
  if (error && (error.code === "PGRST204" || error.code === "42703")) return { ok: false, error: "Run migration 20270113000000_crm_member_profile.sql in Supabase to save your layout." };
  if (error) return { ok: false, error: "Couldn't save your layout." };
  revalidatePath("/crm/dashboard");
  return { ok: true };
}
