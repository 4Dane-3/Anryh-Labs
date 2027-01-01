import { after } from "next/server";
import { isCronRequest } from "@/lib/cron-auth";
import { scanAll } from "@/lib/admin/health";
import { sweepUnpaid } from "@/lib/couple-wraps/server";

export const maxDuration = 300;

// Every 10 minutes (pg_cron): checks every agent's account for problems, keeps the admin dashboard's
// alerts current, and pings staff in Slack about new ones. Also clears couple wraps nobody paid for within a week.
export async function GET(req: Request) {
  if (!isCronRequest(req)) return new Response("Unauthorized", { status: 401 });
  after(() => sweepUnpaid().catch((e) => console.error("couple wraps sweep failed", e)));
  return Response.json(await scanAll(Date.now() + 240_000));
}
