import { randomBytes } from "node:crypto";
import { missingHtml, wrapHtml } from "@/lib/couple-wraps/core";
import { openWrap, wrapHome } from "@/lib/couple-wraps/server";

// A finished couple wrap. It's someone else's page on our domain, so the browser is told to run only our own
// player (by nonce) and to load photos and songs only from our storage.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const found = await openWrap((await params).id);
  const nonce = randomBytes(16).toString("base64");
  const files = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive, noimageindex",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": `default-src 'none'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: ${files}; media-src 'self' ${files}; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
  if (!found) return new Response(missingHtml(wrapHome()), { status: 404, headers });
  return new Response(wrapHtml({ ...found, nonce, home: wrapHome() }), { headers });
}
