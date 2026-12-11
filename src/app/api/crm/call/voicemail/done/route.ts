import { validTwilioSignature } from "@/lib/migz/sms";
import { twilioForm, twimlResponse } from "@/lib/crm/calls";
import { callingForAccount } from "@/lib/crm/calling";
import { VOICEMAIL_THANKS_TWIML } from "@/lib/crm/calls-core";

// Where Twilio goes after the caller leaves a message (the <Record> action): thank them and hang up.
export async function POST(req: Request) {
  const form = await twilioForm(req);
  const cfg = await callingForAccount(form.AccountSid);
  if (!cfg) return new Response("Not set up", { status: 503 });
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/voicemail/done`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  return twimlResponse(VOICEMAIL_THANKS_TWIML);
}
