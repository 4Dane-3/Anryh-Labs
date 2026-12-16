import "server-only";
import { callModel, type CreateMessage } from "@/lib/migz/router";
import { INFO_PLACEHOLDERS } from "@/lib/crm/info-email";

// The info email, reworded for what happened on the call: staff write a line of context ("not ready to talk,
// said I'd call back in about a week") and Claude adjusts the subject and message to fit, keeping the
// template's voice, its placeholders and everything the context doesn't touch. Staff see the result in the
// send form and can edit it or go back before sending.

const SYSTEM = `You adjust a sales email template so it fits what just happened on a call. Staff send it right after the call.

You get the template (subject and body, with placeholders in curly braces) and the staff member's note on the call. Rewrite only what the note calls for, and keep everything else as it is: the voice, the length (it may get shorter, rarely longer), the facts, the formatting (blank lines between paragraphs, "- " bullet lists).

Rules:
- Keep placeholders exactly as written, e.g. {first_name}, {company}, {city}, {sender}, {booking_button}. Never fill them in and never invent new ones. Keep {booking_button} on its own line unless the note says they don't want to book; then you may leave it out.
- Keep the promise to partner with only one clinic per city, when the template has it, unless the note says to drop it.
- Follow the note: if they aren't ready to talk now and we said we'd call again later, say so plainly ("I'll give you a call next week") and turn the booking ask into an easy option, not a push. If they asked for something specific (pricing, examples, a time), address it with what the template already says; never invent prices, results, guarantees or facts that aren't in the template or the note.
- "greets" is who {first_name} fills in: the person who will read the email. "spoke_with_or_referred_by" is someone else at the business, when there is one. Check the note for who was actually on the call. If it wasn't the reader, never thank them for the call or write as if they were on it; say who you spoke with instead ("I spoke with Abby at your front desk today").
- Name that other person at most once in the body (the subject may name them too). After that write "they" or leave them out ("I'll call next Tuesday, which I hear is a good day to reach you").
- Refer to the call naturally ("Thanks for the quick chat today"). If the note says they were busy, driving or rushed, keep it shorter and lighter.
- Plain words, no hype, no exclamation marks unless the template has them.
- The subject stays short and in the template's style; change it only if the note makes it wrong.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "body"],
  properties: { subject: { type: "string" }, body: { type: "string" } },
} as const;

/** Placeholders in a text that aren't real ones (Claude made them up). */
export const unknownPlaceholders = (text: string) => (text.match(/\{[a-z_]+\}/g) ?? []).filter((p) => !(INFO_PLACEHOLDERS as readonly string[]).includes(p));

export async function rewriteForContext(input: { subject: string; body: string; context: string; agency: string; /** Who the email greets; null when we have no name */ greets: string | null; /** The other person: who we spoke with, or who referred us */ reference: string | null; createMessage: CreateMessage }): Promise<{ subject: string; body: string }> {
  const res = await callModel({
    task: "info_rewrite",
    tier: "sonnet",
    agentId: null,
    runId: null,
    createMessage: input.createMessage,
    params: {
      max_tokens: 3000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: JSON.stringify({ sender_agency: input.agency, greets: input.greets, spoke_with_or_referred_by: input.reference, note_on_the_call: input.context, template: { subject: input.subject, body: input.body } }) }],
    },
  });
  const msg = res.message;
  if (msg.stop_reason === "refusal") throw new Error("Claude declined to rewrite this email.");
  const out = JSON.parse(msg.content.map((b) => (b.type === "text" ? b.text : "")).join("")) as { subject: string; body: string };
  const subject = out.subject?.replace(/\s+/g, " ").trim().slice(0, 200);
  const body = out.body?.trim().slice(0, 8000);
  if (!subject || !body) throw new Error("The rewrite came back empty.");
  // Placeholders it made up would go out as literal {text}: take them out
  let clean = body;
  for (const p of unknownPlaceholders(body)) clean = clean.split(p).join("");
  return { subject: subject.replace(/\{(?!first_name|company|city|reference|sender)[a-z_]+\}/g, "").trim(), body: clean };
}
