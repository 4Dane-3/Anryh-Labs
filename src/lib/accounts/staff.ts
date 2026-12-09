import "server-only";
import { notFound } from "next/navigation";
import { isAnryhAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Agent } from "@/lib/booking/data";

/** A client account for the staff console, by slug. Staff only; anyone else gets a plain 404. */
export async function accountForStaff(slug: string): Promise<Agent> {
  if (!(await isAnryhAdmin())) notFound();
  const { data } = await supabaseAdmin.from("agents").select("*").eq("slug", slug).maybeSingle();
  if (!data) notFound();
  return data as Agent;
}

/** The account a staff action targets, or an error to return. Checks the caller is staff first. */
export async function staffTarget(agentId: string): Promise<{ ok: true; agent: Agent } | { ok: false; error: string }> {
  if (!(await isAnryhAdmin())) return { ok: false, error: "Staff only." };
  const { data } = await supabaseAdmin.from("agents").select("*").eq("id", agentId).maybeSingle();
  if (!data) return { ok: false, error: "That account no longer exists." };
  return { ok: true, agent: data as Agent };
}
