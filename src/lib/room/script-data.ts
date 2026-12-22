import "server-only";
import { SCRIPT_COLUMN, type Script, type ScriptFor } from "@/lib/room/script";
import { supabaseAdmin } from "@/lib/supabase-admin";

/** The agency's script for these calls, if it has one. ready: its column exists. */
export async function getScript(agencyId: string, use: ScriptFor): Promise<{ script: Script | null; ready: boolean }> {
  const column = SCRIPT_COLUMN[use];
  const { data, error } = await supabaseAdmin.from("crm_settings").select(column).eq("agency_id", agencyId).maybeSingle();
  const s = (data as Record<string, Partial<Script> | null> | null)?.[column];
  return { script: s?.text ? { name: s.name || "Your script", text: s.text } : null, ready: !error };
}
