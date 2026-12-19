import Anthropic from "@anthropic-ai/sdk";
import type { MessageCreateParamsStreaming } from "@anthropic-ai/sdk/resources/messages/messages";
import { after } from "next/server";
import { costUsd, MODELS } from "@/lib/migz/models";
import { COACH_SYSTEM, MAX_ABOUT } from "@/lib/room/coach";
import { isStage, MAX_PLAN } from "@/lib/room/core";
import { coachPassOk, coachReady } from "@/lib/room/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

// The coach's answer, streamed word by word so the host can start reading before it's finished. Checks the signed
// pass from joining instead of the database, because a tip that comes late is no use.

export const maxDuration = 30;

let client: Anthropic | null = null;
const claude = () => {
  const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
  return (client ??= new Anthropic({ timeout: 20_000, maxRetries: 1, ...(workspace ? { defaultHeaders: { "anthropic-workspace-id": workspace } } : {}) }));
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!coachReady()) return Response.json({ error: "The coach isn't connected." }, { status: 503 });
  if (!coachPassOk(id, body.pass)) return Response.json({ error: "Rejoin the call to use the coach." }, { status: 401 });

  const lines = (Array.isArray(body.lines) ? body.lines.slice(-400) : []) as { who?: unknown; text?: unknown }[];
  const talk = lines.map((l) => `${l.who === "us" ? "US" : "THEM"}: ${str(l.text, 2000)}`);
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.slice(-n) : []).map((g) => `- ${str(g, 300)}`).join("\n");
  const why = body.why === "start" || body.why === "help" ? body.why : "heard";
  if (!talk.length && why === "heard") return new Response("NONE");
  // Everything up to here stays the same for the next few questions, so it's read once and then comes from the cache
  const old = Math.floor(Math.max(0, talk.length - 5) / 20) * 20;
  const cached = { cache_control: { type: "ephemeral" as const } };
  const task = {
    start: "The call is just starting. Give the salesperson their opening line. Don't answer NONE.",
    help: "The salesperson asked for help right now. Give them the best thing to say next. Don't answer NONE.",
    heard: "THEM just said something. Give the salesperson the best thing to say next, or NONE.",
  }[why];

  const model = MODELS.sonnet;
  const started = Date.now();
  const stream = claude().messages.stream(
    {
      model,
      max_tokens: 300,
      // Speed over depth: no thinking before the first word
      thinking: { type: "between_tools" },
      output_config: { effort: "low" },
      system: [
        { type: "text", text: COACH_SYSTEM, ...cached },
        { type: "text", text: `<salesperson_plan>\n${str(body.plan, MAX_PLAN)}\n</salesperson_plan>\n\n<client>\n${str(body.about, MAX_ABOUT)}\n</client>`, ...cached },
      ],
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: `<conversation>\n${talk.slice(0, old).join("\n")}`, ...(old ? cached : {}) },
            {
              type: "text",
              text: `\n${talk.slice(old).join("\n") || "(nobody has said anything yet)"}\n</conversation>\n\n<suggested_before>\n${list(body.given, 6) || "nothing"}\n</suggested_before>\n\n<on_their_screen_now>\n${str(body.now, 300) || "nothing"}\n</on_their_screen_now>\n\n<typed_by_the_salesperson_during_this_call>\n${list(body.notes, 6) || "nothing"}\n</typed_by_the_salesperson_during_this_call>\n\n${isStage(body.stage) ? `The salesperson picked the stage: ${body.stage.toUpperCase()}. Stay in it.\n` : ""}${task}`,
            },
          ],
        },
      ],
    } as unknown as MessageCreateParamsStreaming,
    { signal: req.signal },
  );

  after(async () => {
    const msg = await stream.finalMessage().catch(() => null); // they moved on and stopped it
    if (!msg) return;
    const u = { input: msg.usage.input_tokens, output: msg.usage.output_tokens, cacheRead: msg.usage.cache_read_input_tokens ?? 0, cacheWrite: msg.usage.cache_creation_input_tokens ?? 0 };
    await supabaseAdmin.from("model_calls").insert({ agent_id: null, run_id: null, task: "room_coach", tier: "sonnet", model, input_tokens: u.input, output_tokens: u.output, cache_read_tokens: u.cacheRead, cache_write_tokens: u.cacheWrite, cost_usd: costUsd(model, u, "sonnet"), latency_ms: Date.now() - started, degraded: false });
  });

  // Wait for the first words, so a bad key or an outage is an error the page can show instead of an empty tip
  const events = stream[Symbol.asyncIterator]();
  const nextText = async (): Promise<string | null> => {
    for (;;) {
      const { done, value } = await events.next();
      if (done) return null;
      if (value.type === "content_block_delta" && value.delta.type === "text_delta") return value.delta.text;
    }
  };
  let first: string | null;
  try {
    first = await nextText();
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    console.error("room: coach failed", e);
    return Response.json({ error: e instanceof Anthropic.AuthenticationError ? "The coach's Claude key isn't working. Check ANTHROPIC_API_KEY." : "The coach didn't answer. It'll try again on the next thing they say." }, { status: 502 });
  }
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        if (first === null) c.close();
        else c.enqueue(enc.encode(first));
      },
      async pull(c) {
        try {
          const t = await nextText();
          if (t === null) c.close();
          else c.enqueue(enc.encode(t));
        } catch {
          c.close();
        }
      },
      cancel: () => stream.abort(),
    }),
    { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } },
  );
}
