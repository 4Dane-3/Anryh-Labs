import { after } from "next/server";
import { WrapError, deletePage, savePage, startUploads, sweepUnpaid } from "@/lib/couple-wraps/server";
import { allowWithin, clientIp, tooManyRequests } from "@/lib/rate-limit";

// The couple wraps builder's one endpoint: "uploads" hands out upload links, "save" stores the page and returns
// the payment link (or the live link once paid), "delete" takes the page down.
export async function POST(req: Request) {
  // Only our own page sends JSON here; a form on another site can't
  if (!req.headers.get("content-type")?.startsWith("application/json")) return Response.json({ error: "Send JSON." }, { status: 415 });
  if (!(await allowWithin(`couple-wraps:${clientIp(req)}`, 3600, 60))) return tooManyRequests("That's a lot of tries. Wait a few minutes and try again.");
  const raw = await req.text();
  if (raw.length > 400_000) return Response.json({ error: "That page is too big to save." }, { status: 413 });
  try {
    const body = JSON.parse(raw) as Record<string, unknown>;
    if (body?.action === "uploads") {
      const started = await startUploads(body);
      after(() => sweepUnpaid().catch((e) => console.error("couple wraps sweep failed", e)));
      return Response.json(started);
    }
    if (body?.action === "save") return Response.json(await savePage(body));
    if (body?.action === "delete") return Response.json(await deletePage(body));
    return Response.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    if (e instanceof WrapError) return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof SyntaxError) return Response.json({ error: "Send JSON." }, { status: 400 });
    console.error("couple wraps failed", e);
    return Response.json({ error: "Something went wrong on our side. Try again in a minute. Nothing was charged." }, { status: 500 });
  }
}
