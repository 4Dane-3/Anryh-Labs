import { NextResponse } from "next/server";
import { getCrm, need } from "@/lib/crm/agency";
import { callingForAgency } from "@/lib/crm/calling";
import { identityFor, voiceAccessToken } from "@/lib/crm/calls-core";
import { allowWithin, tooManyRequests } from "@/lib/rate-limit";

// A signed-in CRM member asks for a Twilio access token to place a call from the browser, on their agency's own
// Twilio account (Anryh Labs: ours). The token can only place outgoing calls through that account's TwiML App,
// and the App only dials numbers of the member's own clients.
export async function POST() {
  const ctx = await getCrm();
  if (!ctx) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const denied = need(ctx, "calls");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  if (ctx.visiting) return NextResponse.json({ error: "Calls go out on the agency's own number. Staff can't call while visiting." }, { status: 403 });
  const cfg = await callingForAgency(ctx.agency.id);
  if (!cfg) return NextResponse.json({ error: "Calling isn't set up for your agency. An owner can connect Twilio in Settings → Calling." }, { status: 503 });
  if (!(await allowWithin(`crm-call-token:${ctx.member.id}`, 60, 20))) return tooManyRequests();
  const identity = identityFor(ctx.member.id);
  const token = voiceAccessToken({ accountSid: cfg.accountSid, apiKey: cfg.apiKey, apiSecret: cfg.apiSecret, appSid: cfg.appSid, identity, ttlSeconds: 3600 });
  return NextResponse.json({ token, identity }, { headers: { "Cache-Control": "no-store" } });
}
