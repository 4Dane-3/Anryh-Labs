"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getCrm, type CrmMember } from "@/lib/crm/agency";
import { actorOf, targetOf } from "@/lib/crm/access-view";
import { mayGrantAccessControl, maySetAccess, overridesFor } from "@/lib/crm/access";

// Changing someone's CRM access (lib/crm/access.ts says who may change whose).

type Result = { ok: true; message?: string } | { ok: false; error: string };
const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
const MIGRATION = "Run migration 20270112000000_crm_member_access.sql in Supabase first.";
const noColumn = (e: { code?: string; message?: string } | null) => !!e && (e.code === "PGRST204" || e.code === "42703");

const refresh = () => {
  revalidatePath("/crm", "layout");
  revalidatePath("/admin/access");
};

async function load(memberId: string) {
  if (!isUuid(memberId)) return null;
  const { data } = await supabaseAdmin.from("crm_members").select("*").eq("id", memberId).maybeSingle();
  return (data as CrmMember | null) ?? null;
}

export async function setMemberAccess(memberId: string, access: Record<string, boolean>): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const m = await load(memberId);
  if (!m) return { ok: false, error: "That person is gone." };
  if (!maySetAccess(actorOf(ctx), targetOf(m))) return { ok: false, error: "You can't change this person's access." };
  const { error } = await supabaseAdmin.from("crm_members").update({ access: overridesFor(m.role, access ?? {}) }).eq("id", m.id);
  if (noColumn(error)) return { ok: false, error: MIGRATION };
  if (error) return { ok: false, error: "Couldn't save their access." };
  refresh();
  return { ok: true, message: "Saved. It applies the next time they open a page." };
}

export async function setOwnerAccessControl(memberId: string, on: boolean): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const m = await load(memberId);
  if (!m) return { ok: false, error: "That person is gone." };
  if (!mayGrantAccessControl(ctx, targetOf(m))) return { ok: false, error: "Only the Uni-Dimensional Omni-Lord can change that." };
  const { error } = await supabaseAdmin.from("crm_members").update({ can_set_access: !!on }).eq("id", m.id);
  if (noColumn(error)) return { ok: false, error: MIGRATION };
  if (error) return { ok: false, error: "Couldn't save that." };
  refresh();
  return { ok: true, message: on ? "They can set their team's access." : "They can't set their team's access anymore." };
}
