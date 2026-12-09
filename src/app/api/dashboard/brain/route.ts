import { getCurrentAgent, isAnryhAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getBrainLive } from "@/lib/migz/brain";
import type { Agent } from "@/lib/booking/data";

// Polled by the Brain page and the Overview widget: run status plus events after ?after=<id>. The staff
// console asks for the account on screen with ?agent=<id> (staff only).
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const wanted = params.get("agent");
  let agent: Agent | null;
  if (wanted) {
    if (!(await isAnryhAdmin())) return new Response("Forbidden", { status: 403 });
    agent = ((await supabaseAdmin.from("agents").select("*").eq("id", wanted).maybeSingle()).data as Agent | null) ?? null;
  } else agent = await getCurrentAgent();
  if (!agent) return new Response("Unauthorized", { status: 401 });
  const after = Number(params.get("after")) || undefined;
  return Response.json(await getBrainLive(agent, after), { headers: { "Cache-Control": "no-store" } });
}
