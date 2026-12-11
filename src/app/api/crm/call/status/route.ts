import { supabaseAdmin } from "@/lib/supabase-admin";
import { validTwilioSignature } from "@/lib/migz/sms";
import { twilioForm, twimlResponse } from "@/lib/crm/calls";
import { callingForAccount } from "@/lib/crm/calling";
import { EMPTY_TWIML } from "@/lib/crm/calls-core";

// Twilio reports how the client's leg of a CRM call ended (answered, busy, no answer, …) and how long it ran.
// ParentCallSid is the browser leg, which is what the call row was saved under.
export async function POST(req: Request) {
  const form = await twilioForm(req);
  const cfg = await callingForAccount(form.AccountSid);
  if (!cfg) return new Response("Not set up", { status: 503 });
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/status`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  const sid = form.ParentCallSid || form.CallSid;
  if (sid) {
    const duration = Number.parseInt(form.CallDuration ?? "", 10);
    await supabaseAdmin
      .from("crm_calls")
      .update({ status: (form.CallStatus || "completed").slice(0, 20), duration_seconds: Number.isFinite(duration) ? duration : null, ended_at: new Date().toISOString() })
      .eq("call_sid", sid)
      .eq("agency_id", cfg.agencyId);
  }
  return twimlResponse(EMPTY_TWIML);
}
