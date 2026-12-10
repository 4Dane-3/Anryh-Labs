import { validTwilioSignature } from "@/lib/migz/sms";
import { callingConfig, twilioForm, twimlResponse } from "@/lib/crm/calls";
import { VOICEMAIL_THANKS_TWIML } from "@/lib/crm/calls-core";

// Where Twilio goes after the caller leaves a message (the <Record> action): thank them and hang up.
export async function POST(req: Request) {
  const cfg = callingConfig();
  if (!cfg) return new Response("Not set up", { status: 503 });
  const form = await twilioForm(req);
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/voicemail/done`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  return twimlResponse(VOICEMAIL_THANKS_TWIML);
}
