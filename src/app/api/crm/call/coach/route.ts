import { getCrm, need } from "@/lib/crm/agency";
import { CALL_COACH_SYSTEM, callAbout, callPass, coachKeys, MAX_CALL_ABOUT, readCallPass } from "@/lib/crm/call-coach";
import { MAX_PLAYBOOK } from "@/lib/crm/call-coach-core";
import { PICK_UP } from "@/lib/crm/history";
import { getPlaybook } from "@/lib/crm/playbook";
import { MAX_SCRIPT, openingLine, SCRIPT_ASKS, scriptBrief } from "@/lib/room/script";
import { getScript } from "@/lib/room/script-data";
import { listenToken } from "@/lib/room/server";
import { streamTip } from "@/lib/room/stream";
import { allowWithin, tooManyRequests } from "@/lib/rate-limit";

// The objection coach on a CRM call. "open" as the call starts: who's being called and the agency's playbook, with a
// pass. "listen": a one-use key to transcribe one side. Anything else: what to say next, streamed.

export const maxDuration = 30;

const no = (error: string, status: number) => Response.json({ error }, { status });
const yes = (body: object) => Response.json({ ok: true, ...body }, { headers: { "Cache-Control": "no-store" } });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (body.op === "open") {
    const ctx = await getCrm().catch(() => null);
    if (!ctx) return no("Sign in to the CRM again.", 401);
    const denied = need(ctx, "calls");
    if (denied) return no(denied, 403);
    if (ctx.visiting) return no("Staff can't call while visiting.", 403);
    if (typeof body.clientId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.clientId)) return no("That client is gone.", 404);
    if (!(await allowWithin(`crm-coach:${ctx.member.id}`, 60, 20))) return tooManyRequests();
    const { agency, member } = ctx;
    const [keys, about, playbook, { script }] = await Promise.all([coachKeys(agency.id, agency.is_home), callAbout(agency, body.clientId, member.name?.trim() || "the salesperson"), getPlaybook(agency.id, agency.is_home), getScript(agency.id, "phone")]);
    if (about === null) return no("That client is gone.", 404);
    if (!keys) return no("The coach needs your ElevenLabs and Claude keys.", 409);
    return yes({ brief: { pass: callPass({ agency: agency.id, home: agency.is_home, member: member.id }), ...about, plan: playbook.text, script: script?.text } });
  }

  const holder = readCallPass(body.pass);
  if (!holder) return no("The coach stopped. It's back on your next call.", 401);
  const keys = await coachKeys(holder.agency, holder.home).catch(() => null);
  if (!keys) return no("The coach needs your ElevenLabs and Claude keys.", 409);

  if (body.op === "listen") {
    // One for each side of the call, and again after a dropped connection
    if (!(await allowWithin(`crm-coach-listen:${holder.member}`, 3600, 240))) return tooManyRequests();
    const token = await listenToken(keys.eleven).catch(() => null);
    return token ? yes({ token }) : no("Couldn't start listening. Check the ElevenLabs key.", 502);
  }

  const script = str(body.script, MAX_SCRIPT).trim();
  // The opening is theirs, word for word and the same on every call, so nobody gets to rewrite it. It stays up until
  // they've started talking. Not when we've spoken before: then the coach picks up from that.
  const opening = script && body.spoken !== true ? openingLine(script) : null;
  if (opening) {
    const talked = Array.isArray(body.lines) && body.lines.some((l: { who?: unknown } | null) => l?.who === "us");
    if (body.why === "start" || (body.why === "heard" && !talked)) return new Response(body.now === opening ? "NONE" : `SCRIPT: Opening\n${opening}\nSay it, then stop talking and let them answer.`, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return streamTip({
    claude: keys.claude,
    task: "call_coach",
    rules: CALL_COACH_SYSTEM,
    brief: `<playbook>\n${str(body.plan, MAX_PLAYBOOK)}\n</playbook>\n\n<crm>\n${str(body.about, MAX_CALL_ABOUT)}\n</crm>${script ? `\n\n${scriptBrief(script)}` : ""}`,
    asks: {
      ...SCRIPT_ASKS,
      ...(script ? {} : { start: body.spoken === true ? PICK_UP : "NONE is the answer: nobody has spoken yet." }),
      help: "The salesperson asked for help right now. Give them the best thing to say next. If a line is on their screen, they want a different one for the same moment, so don't repeat it. Don't answer NONE or CLEAR.",
      heard: "THEM just said something. Answer with a tip, NONE or CLEAR.",
    },
    body,
    signal: req.signal,
  });
}
