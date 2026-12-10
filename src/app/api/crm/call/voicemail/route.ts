import { supabaseAdmin } from "@/lib/supabase-admin";
import { normalizeUsPhone, validTwilioSignature } from "@/lib/migz/sms";
import { callingConfig, twilioForm, twimlResponse } from "@/lib/crm/calls";
import { samePhone, sayTwiml, voicemailTwiml } from "@/lib/crm/calls-core";
import { clientByPhone, homeAgencyId } from "@/lib/crm/voicemail";

// The Voice URL of our CRM caller ID (TWILIO_CRM_CALLER_ID): someone is calling the number our CRM calls come
// from. We note who (matched to a client by phone when we can) and answer with the greeting and a recording.
export async function POST(req: Request) {
  const cfg = callingConfig();
  if (!cfg) return new Response("Not set up", { status: 503 });
  const form = await twilioForm(req);
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/voicemail`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  if (form.AccountSid !== cfg.accountSid || !samePhone(form.To, cfg.callerId)) return new Response("Forbidden", { status: 403 });

  const from = normalizeUsPhone(form.From ?? "") ?? (form.From || "unknown");
  try {
    const agencyId = await homeAgencyId();
    if (agencyId) {
      const client = from.startsWith("+1") ? await clientByPhone(agencyId, from) : null;
      const { error } = await supabaseAdmin.from("crm_voicemails").insert({ agency_id: agencyId, client_id: client?.id ?? null, from_phone: from, call_sid: form.CallSid || null });
      if (error) console.error("crm voicemail log failed", error.message);
    }
  } catch (e) {
    // Still take the message: the recording callback can't find the row, but the caller isn't left hanging
    console.error("crm voicemail lookup failed", e);
  }
  return twimlResponse(form.CallSid ? voicemailTwiml(cfg.base) : sayTwiml("Sorry, something went wrong. Please try again."));
}
