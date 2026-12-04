"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isAnryhAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { CRM_AGENCY_COOKIE, getCrm } from "@/lib/crm/agency";
import { addMember } from "@/lib/crm/team";

// Anryh Labs staff: add an agency to the CRM (with its first owner), and open an agency's CRM to help them.

type Result = { ok: true; message: string } | { ok: false; error: string };

/** The column every new CRM starts with, the same one Anryh Labs' started with. */
const STARTER_COLUMN = { label: "Response", type: "select", options: [{ value: "Said yes", color: "good" }, { value: "Said maybe", color: "accent" }, { value: "Said no", color: "bad" }], position: 0 };

export async function createAgency(input: { name: string; ownerEmail: string; ownerName?: string }): Promise<Result> {
  if (!(await isAnryhAdmin())) return { ok: false, error: "Staff only." };
  const ctx = await getCrm();
  const name = input.name?.trim().slice(0, 120);
  if (!name) return { ok: false, error: "Name the agency." };
  const { data: agency, error } = await supabaseAdmin.from("crm_agencies").insert({ name }).select("id").single();
  if (error || !agency) return { ok: false, error: "Couldn't add the agency." };
  // Its own settings (emails go out under its name, replies go to the owner) and the starter column
  await Promise.all([
    supabaseAdmin.from("crm_settings").insert({ agency_id: agency.id, from_name: name, reply_to: input.ownerEmail?.trim().toLowerCase() || null }),
    supabaseAdmin.from("crm_columns").insert({ ...STARTER_COLUMN, agency_id: agency.id }),
  ]);
  const owner = await addMember({ agencyId: agency.id, email: input.ownerEmail, name: input.ownerName, role: "owner", invitedBy: ctx?.member.email ?? "staff" });
  if (!owner.ok) {
    await supabaseAdmin.from("crm_agencies").delete().eq("id", agency.id);
    return owner;
  }
  revalidatePath("/admin/agencies");
  return { ok: true, message: `${name} is set up. ${owner.message}` };
}

/** Opens an agency's CRM (staff only), until they press "Back to my agency". */
export async function openAgency(agencyId: string) {
  if (!(await isAnryhAdmin()) || !/^[0-9a-f-]{36}$/i.test(agencyId)) return;
  (await cookies()).set(CRM_AGENCY_COOKIE, agencyId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 12 * 3600 });
  redirect("/crm/clients");
}

export async function leaveAgency() {
  (await cookies()).delete(CRM_AGENCY_COOKIE);
  redirect("/crm/clients");
}
