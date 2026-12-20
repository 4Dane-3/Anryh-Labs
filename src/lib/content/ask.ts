import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaContentBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { callModel, jsonOf, textOf, type CreateMessage, type Task } from "@/lib/migz/router";

/**
 * Asks Claude (Opus) for an answer in the given shape; null when there isn't a usable one. If the API turns the request
 * down (a shape can be too complex for it), asks once more with the shape written out instead of enforced. Callers check
 * every value either way.
 */
export async function askShaped<T>(input: { task: Task; createMessage: CreateMessage; maxTokens: number; system: string; content: BetaContentBlockParam[]; schema: Record<string, unknown> }): Promise<T | null> {
  const call = (enforced: boolean) =>
    callModel({
      task: input.task,
      tier: "opus",
      agentId: null,
      runId: null,
      createMessage: input.createMessage,
      params: {
        max_tokens: input.maxTokens,
        output_config: { effort: "medium", ...(enforced ? { format: { type: "json_schema" as const, schema: input.schema } } : {}) },
        system: enforced ? input.system : `${input.system}\n\nAnswer with one JSON object and nothing else. It must match this JSON schema:\n${JSON.stringify(input.schema)}`,
        messages: [{ role: "user", content: input.content }],
      },
    });
  try {
    return jsonOf<T>((await call(true)).message);
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    console.error("content ask", input.task, e.message);
    const { message } = await call(false);
    return message.stop_reason === "refusal" ? null : looseJson<T>(textOf(message));
  }
}

/** The JSON object in a plain answer, even with a code fence or a sentence around it. */
export function looseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as T;
  } catch {
    return null;
  }
}
