import { after } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { validTwilioSignature } from "@/lib/migz/sms";
import { twilioForm, twimlResponse } from "@/lib/crm/calls";
import { callingForAccount } from "@/lib/crm/calling";
import { EMPTY_TWIML } from "@/lib/crm/calls-core";
import { processVoicemail } from "@/lib/crm/voicemail";

// Transcribing and pinging Slack run after we answer Twilio
export const maxDuration = 120;

// Twilio finished a voicemail's recording. We keep its id and URL (the audio stays in Twilio and plays through
// /api/crm/voicemails/[id]/audio), then transcribe it, note it on the client and DM the team.
export async function POST(req: Request) {
  const form = await twilioForm(req);
  const cfg = await callingForAccount(form.AccountSid);
  if (!cfg) return new Response("Not set up", { status: 503 });
  if (!validTwilioSignature(cfg.authToken, `${cfg.base}/api/crm/call/voicemail/recording`, form, req.headers.get("x-twilio-signature") ?? "")) return new Response("Forbidden", { status: 403 });
  if (form.AccountSid !== cfg.accountSid) return new Response("Forbidden", { status: 403 });
  const url = form.RecordingUrl ?? "";
  const seconds = Number.parseInt(form.RecordingDuration ?? "", 10);
  if (form.RecordingStatus === "completed" && form.CallSid && /^https:\/\/api\.twilio\.com\//.test(url)) {
    const { data: vm } = await supabaseAdmin
      .from("crm_voicemails")
      .update({ recording_sid: form.RecordingSid || null, recording_url: url, recording_seconds: Number.isFinite(seconds) ? seconds : null, status: "recorded" })
      .eq("call_sid", form.CallSid)
      .eq("agency_id", cfg.agencyId)
      .eq("status", "ringing")
      .select("id")
      .maybeSingle();
    if (vm) after(() => processVoicemail(vm.id).catch((e) => console.error("crm voicemail failed", vm.id, e)));
  }
  return twimlResponse(EMPTY_TWIML);
}
