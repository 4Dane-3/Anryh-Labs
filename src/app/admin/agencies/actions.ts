"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isAnryhAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { CRM_AGENCY_COOKIE, CRM_AGENCY_VIEW_COOKIE, getCrm } from "@/lib/crm/agency";
import { safeNext } from "@/lib/safe-next";
import { addMember } from "@/lib/crm/team";

// Anryh Labs staff: add an agency to the CRM (with its first owner), and open an agency's CRM to help them.

type Result = { ok: true; message: string } | { ok: false; error: string };

/** The column every new CRM starts with, the same one Anryh Labs' started with. */
const STARTER_COLUMN = { label: "Response", type: "select", options: [{ value: "Said yes", color: "good" }, { value: "Said maybe", color: "accent" }, { value: "Said no", color: "bad" }], position: 0 };

export async function createAgency(input: { name: string; ownerEmail: string; ownerName?: string }): Promise<Result> {
  if (!(await isAnryhAdmin())) return { ok: false, error: "Staff only." };
  const ctx = await getCrm();
  // No name: the owner names it as the first step of their setup
  const typed = input.name?.trim().replace(/\s+/g, " ").slice(0, 120);
  const name = typed || "New agency";
  const row = { name, setup_completed_at: null, name_set: !!typed };
  let { data: agency, error } = await supabaseAdmin.from("crm_agencies").insert(row).select("id").single();
  // Before migration 20270104000000: no setup columns yet, so a name is needed
  if (error && /setup_completed_at|name_set/.test(error.message)) {
    if (!typed) return { ok: false, error: "Name the agency (or run migration 20270104000000_crm_agency_setup.sql to let the owner name it)." };
    ({ data: agency, error } = await supabaseAdmin.from("crm_agencies").insert({ name }).select("id").single());
  }
  if (error || !agency) return { ok: false, error: "Couldn't add the agency." };
  // Its own settings (emails go out under its name, replies go to the owner) and the starter column
  await Promise.all([
    supabaseAdmin.from("crm_settings").insert({ agency_id: agency.id, from_name: typed || "Your agency", reply_to: input.ownerEmail?.trim().toLowerCase() || null }),
    supabaseAdmin.from("crm_columns").insert({ ...STARTER_COLUMN, agency_id: agency.id }),
  ]);
  const owner = await addMember({ agencyId: agency.id, email: input.ownerEmail, name: input.ownerName, role: "owner", invitedBy: ctx?.member.email ?? "staff", inviterName: ctx?.member.name, agencyName: typed || null });
  if (!owner.ok) {
    await supabaseAdmin.from("crm_agencies").delete().eq("id", agency.id);
    return owner;
  }
  revalidatePath("/admin/agencies");
  return { ok: true, message: `${typed || "The agency"} is added. ${owner.message} When they sign in, they finish setting up their CRM first.` };
}

/** Opens an agency's CRM (staff only), until they press "Back to my agency". */
export async function openAgency(agencyId: string) {
  if (!(await isAnryhAdmin()) || !/^[0-9a-f-]{36}$/i.test(agencyId)) return;
  (await cookies()).set(CRM_AGENCY_COOKIE, agencyId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 12 * 3600 });
  redirect("/crm/clients");
}

/** The "View as agency" switch (staff only): the CRM with the agency's own top bar, or back to the staff one. Stays on the page. */
export async function setAgencyView(on: boolean, path: string) {
  if (!(await isAnryhAdmin())) return;
  const jar = await cookies();
  if (on) jar.set(CRM_AGENCY_VIEW_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 12 * 3600 });
  else jar.delete(CRM_AGENCY_VIEW_COOKIE);
  const back = safeNext(path);
  redirect(back?.startsWith("/crm") ? back : "/crm/clients");
}

export async function leaveAgency() {
  (await cookies()).delete(CRM_AGENCY_COOKIE);
  redirect("/crm/clients");
}
