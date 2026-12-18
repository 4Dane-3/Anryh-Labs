"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getCrm } from "@/lib/crm/agency";

// Your CRM profile picture: uploaded straight to storage with a signed URL (public agent-media bucket,
// under crm-members/<member id>/), then saved on your member row. The old picture is deleted.

type Result = { ok: true; message?: string } | { ok: false; error: string };
const BUCKET = "agent-media";
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MIGRATION = "Run migration 20270113000000_crm_member_profile.sql in Supabase first.";

const folder = (memberId: string) => `crm-members/${memberId}/`;

export async function startAvatarUpload(file: { type: string; size: number }): Promise<{ ok: true; path: string; signedUrl: string } | { ok: false; error: string }> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  if (!TYPES.includes(file.type)) return { ok: false, error: "Use a JPG, PNG or WebP image." };
  if (!(file.size > 0 && file.size <= 5 * 1024 * 1024)) return { ok: false, error: "Pictures must be under 5 MB." };
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${folder(ctx.member.id)}avatar-${Date.now()}.${ext}`;
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: "Couldn't start the upload." };
  return { ok: true, path, signedUrl: data.signedUrl };
}

/** Saves the uploaded picture (or removes yours, with null). */
export async function setAvatar(path: string | null): Promise<Result> {
  const ctx = await getCrm();
  if (!ctx) return { ok: false, error: "Sign in to the CRM again." };
  const mine = folder(ctx.member.id);
  if (path !== null && (typeof path !== "string" || !path.startsWith(mine) || path.includes(".."))) return { ok: false, error: "That isn't your picture." };
  const url = path ? supabaseAdmin.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null;
  const { error } = await supabaseAdmin.from("crm_members").update({ avatar_url: url }).eq("id", ctx.member.id);
  if (error && (error.code === "PGRST204" || error.code === "42703")) return { ok: false, error: MIGRATION };
  if (error) return { ok: false, error: "Couldn't save your picture." };
  // Tidy up the one it replaced
  const old = ctx.member.avatar_url?.split(`/${BUCKET}/`)[1];
  if (old && old.startsWith(mine) && old !== path) await supabaseAdmin.storage.from(BUCKET).remove([old]);
  revalidatePath("/crm", "layout");
  return { ok: true, message: path ? "Saved. Your team sees it now." : "Removed." };
}
