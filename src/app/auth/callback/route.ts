import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase-server";
import { safeNext } from "@/lib/safe-next";

// Lands here from the emailed sign-in link; trades the one-time code for a session cookie, then goes to
// `next` (a path on this site, e.g. /crm from a CRM invite) or the agent dashboard.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));

  if (code) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next ?? "/dashboard", url.origin));
  }

  return NextResponse.redirect(new URL(`/login?error=link${next ? `&next=${encodeURIComponent(next)}` : ""}`, url.origin));
}
