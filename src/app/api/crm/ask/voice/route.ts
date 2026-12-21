import { aiKeys } from "@/lib/content/data";
import { getCrm, need } from "@/lib/crm/agency";
import { MAX_QUESTION, MAX_VOICE_BYTES } from "@/lib/crm/ask/core";
import { allowWithin, tooManyRequests } from "@/lib/rate-limit";

export const maxDuration = 60;

const no = (error: string, status: number) => Response.json({ error }, { status });

/** What someone said into the Ask Migz microphone, as text. The recording is passed to ElevenLabs and not kept here. */
export async function POST(req: Request) {
  const ctx = await getCrm().catch(() => null);
  if (!ctx) return no("Sign in to the CRM again.", 401);
  const denied = need(ctx, "clients");
  if (denied) return no(denied, 403);
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!/^audio\/(webm|mp4|ogg|mpeg|wav)$/.test(type)) return no("Couldn't read that recording. Try again, or type it.", 415);
  if (Number(req.headers.get("content-length")) > MAX_VOICE_BYTES) return no("That recording is too long. Keep it under two minutes.", 413);
  if (!(await allowWithin(`crm-ask-voice:${ctx.member.id}`, 3600, 120))) return tooManyRequests("That's a lot of recordings in an hour. Type it, or try again in a little while.");
  const { eleven } = await aiKeys(ctx.agency.id, ctx.agency.is_home);
  if (!eleven) return no("Connect your ElevenLabs key to use the microphone.", 409);
  const audio = await req.arrayBuffer();
  if (audio.byteLength > MAX_VOICE_BYTES) return no("That recording is too long. Keep it under two minutes.", 413);
  if (!audio.byteLength) return no("I didn't hear anything. Try again.", 422);
  const form = new FormData();
  form.set("model_id", process.env.CRM_TRANSCRIBE_MODEL?.trim() || "scribe_v2");
  form.set("file", new Blob([audio], { type }), `question.${type.split("/")[1]}`);
  form.set("tag_audio_events", "false");
  try {
    const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": eleven }, body: form, signal: AbortSignal.timeout(50_000) });
    if (!res.ok) {
      console.error("ask migz voice", res.status, (await res.text()).slice(0, 200));
      return no(res.status === 401 ? "ElevenLabs didn't accept the key. Check it, or type your question." : "Couldn't make out that recording. Try again, or type it.", 502);
    }
    const text = (((await res.json()) as { text?: string }).text ?? "").trim().slice(0, MAX_QUESTION);
    return text ? Response.json({ text }) : no("I didn't hear anything. Try again.", 422);
  } catch (e) {
    console.error("ask migz voice", e);
    return no("Couldn't make out that recording. Try again, or type it.", 504);
  }
}
