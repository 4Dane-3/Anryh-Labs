import { supabaseAdmin } from "@/lib/supabase-admin";
import { validTwilioSignature, normalizeUsPhone } from "@/lib/migz/sms";
import { callingConfig, twilioForm, twimlResponse } from "@/lib/crm/calls";
import { dialTwiml, memberFromIdentity, sayTwiml } from "@/lib/crm/calls-core";

// Our TwiML App's Voice URL. The browser connected with { clientId }; we look up that client's number (the
// browser never names a number), check the caller is on the same agency's team, log the call and dial it.
export async function POST(req: Request) {
  const cfg = callingConfig();
  if (!cfg) return new Response("Not set up", { status: 503 });
  const form = await twilioForm(req);
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/twiml`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  if (form.AccountSid !== cfg.accountSid || form.ApplicationSid !== cfg.appSid) return new Response("Forbidden", { status: 403 });

  const memberId = memberFromIdentity(form.From);
  const clientId = form.clientId ?? "";
  if (!memberId || !/^[0-9a-f-]{36}$/i.test(clientId)) return twimlResponse(sayTwiml("This call couldn't be placed."));

  const [{ data: member }, { data: client }] = await Promise.all([
    supabaseAdmin.from("crm_members").select("id, agency_id, name, email").eq("id", memberId).maybeSingle(),
    supabaseAdmin.from("crm_clients").select("id, agency_id, phone").eq("id", clientId).maybeSingle(),
  ]);
  if (!member || !client || member.agency_id !== client.agency_id) return twimlResponse(sayTwiml("This call couldn't be placed."));
  const to = normalizeUsPhone(client.phone ?? "");
  if (!to) return twimlResponse(sayTwiml("This client doesn't have a US phone number we can dial."));

  const { error } = await supabaseAdmin.from("crm_calls").insert({
    agency_id: client.agency_id,
    client_id: client.id,
    member_id: member.id,
    caller: member.name?.trim() || member.email,
    to_phone: to,
    from_phone: cfg.callerId,
    call_sid: form.CallSid || null,
  });
  // Still place the call if the log fails (the migration not run yet, say): losing the row beats losing the call
  if (error) console.error("crm call log failed", error.message);
  return twimlResponse(dialTwiml({ to, callerId: cfg.callerId, base: cfg.base }));
}
