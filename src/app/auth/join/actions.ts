"use server";

import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase-server";
import { safeNext } from "@/lib/safe-next";
import { JOIN_TYPES, type JoinType } from "@/lib/crm/team-invite-email";

// The "Sign in" button on /auth/join. The one-time link is used here, on the press, not when the page opens,
// so a mail scanner that opens links first (Outlook, Gmail) can't use it up.
export async function joinWithLink(form: FormData) {
  const tokenHash = String(form.get("token_hash") ?? "");
  const type = String(form.get("type") ?? "") as JoinType;
  const next = safeNext(String(form.get("next") ?? "")) ?? "/crm";
  if (!tokenHash || !JOIN_TYPES.includes(type)) redirect(`/login?next=${encodeURIComponent(next)}`);

  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) {
    console.warn("invite link didn't work:", error.code ?? error.message);
    redirect(`/login?error=link&next=${encodeURIComponent(next)}`);
  }
  redirect(next);
}
