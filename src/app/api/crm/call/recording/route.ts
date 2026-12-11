import { after } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { validTwilioSignature } from "@/lib/migz/sms";
import { twilioForm, twimlResponse } from "@/lib/crm/calls";
import { callingForAccount } from "@/lib/crm/calling";
import { EMPTY_TWIML } from "@/lib/crm/calls-core";
import { processCallNotes } from "@/lib/crm/call-notes";

// Transcribing and writing up the call runs after we answer Twilio, so give it room
export const maxDuration = 300;

// Twilio finished a CRM call's recording (both sides, from the moment they answered). We keep its id and URL;
// the audio stays in Twilio and members play it through /api/crm/calls/[id]/audio. Then the call is transcribed
// and written up (a note, tasks for the next steps, Slack reminders); the crm-reminders cron retries a failure.
export async function POST(req: Request) {
  const form = await twilioForm(req);
  const cfg = await callingForAccount(form.AccountSid);
  if (!cfg) return new Response("Not set up", { status: 503 });
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/recording`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  if (form.AccountSid !== cfg.accountSid) return new Response("Forbidden", { status: 403 });
  const url = form.RecordingUrl ?? "";
  if (form.RecordingStatus === "completed" && /^https:\/\/api\.twilio\.com\//.test(url)) {
    const seconds = Number.parseInt(form.RecordingDuration ?? "", 10);
    const update = { recording_sid: form.RecordingSid || null, recording_url: url, recording_seconds: Number.isFinite(seconds) ? seconds : null };
    // A <Dial> recording names the browser leg; ParentCallSid covers the case where it names the child
    const sids = [form.CallSid, form.ParentCallSid].filter(Boolean);
    if (sids.length) {
      const { data: rows } = await supabaseAdmin.from("crm_calls").update(update).in("call_sid", sids).eq("agency_id", cfg.agencyId).select("id");
      for (const r of rows ?? [])
        after(() =>
          processCallNotes(r.id).catch((e) => {
            console.error("crm call notes failed", r.id, e);
          }),
        );
    }
  }
  return twimlResponse(EMPTY_TWIML);
}
