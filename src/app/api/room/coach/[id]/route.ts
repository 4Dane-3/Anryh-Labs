import { COACH_SYSTEM, MAX_ABOUT } from "@/lib/room/coach";
import { MAX_PLAN } from "@/lib/room/core";
import { MAX_SCRIPT, SCRIPT_ASKS, scriptBrief } from "@/lib/room/script";
import { coachPassOk, coachReady } from "@/lib/room/server";
import { ourClaude, streamTip } from "@/lib/room/stream";

// The video room coach's answer. Checks the signed pass from joining instead of the database, because a tip that
// comes late is no use.

export const maxDuration = 30;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!coachReady()) return Response.json({ error: "The coach isn't connected." }, { status: 503 });
  if (!coachPassOk(id, body.pass)) return Response.json({ error: "Rejoin the call to use the coach." }, { status: 401 });
  const script = str(body.script, MAX_SCRIPT).trim();
  return streamTip({
    claude: ourClaude(),
    task: "room_coach",
    rules: COACH_SYSTEM,
    brief: `<salesperson_plan>\n${str(body.plan, MAX_PLAN)}\n</salesperson_plan>\n\n<client>\n${str(body.about, MAX_ABOUT)}\n</client>${script ? `\n\n${scriptBrief(script)}` : ""}`,
    asks: {
      ...SCRIPT_ASKS,
      ...(script ? {} : { start: "The call is just starting. Give the salesperson their opening line. Don't answer NONE." }),
      help: "The salesperson asked for help right now. Give them the best thing to say next. Don't answer NONE.",
      heard: "THEM just said something. Give the salesperson the best thing to say next, or NONE.",
    },
    body,
    signal: req.signal,
  });
}
