import { supabaseAdmin } from "@/lib/supabase-admin";
import { validRenderSignature } from "@/lib/edit/dispatch";
import type { RenderStats } from "@/lib/edit/qc";

// The render worker reports a finished (or failed) Content tab video here, signed with the shared secret. The file
// is already in storage (the worker uploads it to a one-time link).
export async function POST(req: Request) {
  const raw = await req.text();
  if (!validRenderSignature(raw, req.headers.get("x-render-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  const body = JSON.parse(raw) as { jobId: string; ok: boolean; stats?: RenderStats; error?: string };
  if (!/^[0-9a-f-]{36}$/i.test(body.jobId)) return new Response("Bad job", { status: 400 });
  const good = body.ok && body.stats?.width === 1080 && body.stats.height === 1920 && (body.stats.seconds ?? 0) > 0.5;
  if (!good) console.error("content render", body.jobId, body.error ?? body.stats);
  const { error } = await supabaseAdmin
    .from("crm_content_videos")
    .update({ status: good ? "done" : "failed", error: good ? null : "The video couldn't be put together. Try again.", updated_at: new Date().toISOString() })
    .eq("id", body.jobId)
    .in("status", ["rendering", "failed"]); // a late finish still counts
  // The worker tries again when we don't answer OK
  if (error) return new Response("Try again", { status: 500 });
  return Response.json({ ok: true });
}
