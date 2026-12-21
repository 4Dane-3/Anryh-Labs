import Anthropic from "@anthropic-ai/sdk";
import { aiKeys } from "@/lib/content/data";
import { getCrm, need } from "@/lib/crm/agency";
import { cleanTurns, MAX_QUESTION } from "@/lib/crm/ask/core";
import { askMigz } from "@/lib/crm/ask/run";
import { allowWithin, tooManyRequests } from "@/lib/rate-limit";

export const maxDuration = 300;

const no = (error: string, status: number) => Response.json({ error }, { status });

/** A question to Ask Migz, about the signed-in person's own agency. Reads only: changes come back as cards. */
export async function POST(req: Request) {
  const ctx = await getCrm().catch(() => null);
  if (!ctx) return no("Sign in to the CRM again.", 401);
  const denied = need(ctx, "clients");
  if (denied) return no(denied, 403);
  const body = (await req.json().catch(() => null)) as { question?: unknown; spoken?: unknown; turns?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim().slice(0, MAX_QUESTION) : "";
  if (!question) return no("Ask something first.", 400);
  if (!(await allowWithin(`crm-ask:${ctx.member.id}`, 3600, 120))) return tooManyRequests("That's a lot of questions in an hour. Try again in a little while.");
  const { createMessage } = await aiKeys(ctx.agency.id, ctx.agency.is_home);
  if (!createMessage) return no("Connect your Claude key first.", 409);
  try {
    return Response.json(await askMigz({ ctx, question, spoken: body?.spoken === true, turns: cleanTurns(body?.turns), createMessage }));
  } catch (e) {
    console.error("ask migz", e);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return no("Claude didn't accept the key. Check it, then ask again.", 502);
    if (e instanceof Anthropic.RateLimitError) return no("Claude is busy right now. Try again in a minute.", 503);
    if (e instanceof Anthropic.APIConnectionTimeoutError) return no("That took too long. Try a smaller question.", 504);
    return no("Migz couldn't answer just now. Try again.", 500);
  }
}
