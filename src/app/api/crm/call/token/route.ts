import { NextResponse } from "next/server";
import { getCrm } from "@/lib/crm/agency";
import { callingConfig } from "@/lib/crm/calls";
import { identityFor, voiceAccessToken } from "@/lib/crm/calls-core";
import { allowWithin, tooManyRequests } from "@/lib/rate-limit";

// A signed-in CRM member asks for a Twilio access token to place a call from the browser. The token can only
// place outgoing calls through our TwiML App, and the App only dials numbers of the member's own clients.
export async function POST() {
  const ctx = await getCrm();
  if (!ctx) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const cfg = callingConfig();
  if (!cfg) return NextResponse.json({ error: "Calling isn't set up yet." }, { status: 503 });
  if (!ctx.agency.is_home || ctx.visiting) return NextResponse.json({ error: "Calling is only on for Anryh Labs for now." }, { status: 403 });
  if (!(await allowWithin(`crm-call-token:${ctx.member.id}`, 60, 20))) return tooManyRequests();
  const identity = identityFor(ctx.member.id);
  const token = voiceAccessToken({ accountSid: cfg.accountSid, apiKey: cfg.apiKey, apiSecret: cfg.apiSecret, appSid: cfg.appSid, identity, ttlSeconds: 3600 });
  return NextResponse.json({ token, identity }, { headers: { "Cache-Control": "no-store" } });
}
