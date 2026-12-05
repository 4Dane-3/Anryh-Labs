import { supabaseAdmin } from "@/lib/supabase-admin";
import { validTwilioSignature } from "@/lib/migz/sms";
import { callingConfig, twilioForm, twimlResponse } from "@/lib/crm/calls";
import { EMPTY_TWIML } from "@/lib/crm/calls-core";

// Twilio finished a CRM call's recording (both sides, from the moment they answered). We keep its id and URL;
// the audio stays in Twilio and members play it through /api/crm/calls/[id]/audio.
export async function POST(req: Request) {
  const cfg = callingConfig();
  if (!cfg) return new Response("Not set up", { status: 503 });
  const form = await twilioForm(req);
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/recording`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  if (form.AccountSid !== cfg.accountSid) return new Response("Forbidden", { status: 403 });
  const url = form.RecordingUrl ?? "";
  if (form.RecordingStatus === "completed" && /^https:\/\/api\.twilio\.com\//.test(url)) {
    const seconds = Number.parseInt(form.RecordingDuration ?? "", 10);
    const update = { recording_sid: form.RecordingSid || null, recording_url: url, recording_seconds: Number.isFinite(seconds) ? seconds : null };
    // A <Dial> recording names the browser leg; ParentCallSid covers the case where it names the child
    const sids = [form.CallSid, form.ParentCallSid].filter(Boolean);
    if (sids.length) await supabaseAdmin.from("crm_calls").update(update).in("call_sid", sids);
  }
  return twimlResponse(EMPTY_TWIML);
}
