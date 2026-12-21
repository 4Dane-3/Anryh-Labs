import "server-only";
import { builtInPlaybook } from "@/lib/crm/call-coach-core";
import { supabaseAdmin } from "@/lib/supabase-admin";

/** How this agency answers objections: its own playbook, or the built-in one. ready: its column exists. */
export async function getPlaybook(agencyId: string, home: boolean): Promise<{ text: string; ready: boolean }> {
  const { data, error } = await supabaseAdmin.from("crm_settings").select("objection_playbook").eq("agency_id", agencyId).maybeSingle();
  return { text: (data?.objection_playbook as string | null | undefined)?.trim() || builtInPlaybook(home), ready: error?.code !== "42703" };
}
