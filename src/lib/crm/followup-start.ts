import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getFollowUpCopy } from "@/lib/crm/data";
import { blockedReason, CADENCES, nextSendAt, type Cadence } from "@/lib/crm/followups";
import type { CrmClient } from "@/lib/crm/types";

// After an info email goes out, follow-ups start on their own: the same defaults as the client page's
// Follow-ups panel (every 48 hours, up to 6), the first one a cadence after the info email, at 9:00 on a
// weekday. Nothing changes when follow-ups are already running or paused, or the client can't get them.

export const AUTO_CADENCE: Cadence = "every_2_days";
export const AUTO_MAX = 6;

export async function startFollowUpsAfterInfo(input: { agencyId: string; home: boolean; client: Pick<CrmClient, "id" | "email"> & { status: string; unsubscribed_at?: string | null }; by: string; zone: string; now?: number }): Promise<string> {
  const { agencyId, client } = input;
  const now = input.now ?? Date.now();
  const [{ data: existing, error }, { data: meetings }] = await Promise.all([
    supabaseAdmin.from("crm_followups").select("status").eq("agency_id", agencyId).eq("client_id", client.id).maybeSingle(),
    supabaseAdmin.from("crm_meetings").select("id").eq("agency_id", agencyId).eq("client_id", client.id).neq("status", "cancelled").gte("starts_at", new Date(now).toISOString()).limit(1),
  ]);
  if (error) return "Follow-ups didn't start (run migration 20261206000000_crm_follow_up_emails.sql).";
  if (existing && (existing.status === "active" || existing.status === "paused")) return `Follow-ups were already ${existing.status === "active" ? "on" : "paused"}, so nothing changed.`;
  if (!input.home && !(await getFollowUpCopy(agencyId)).custom) return "Follow-ups didn't start: write your follow-up emails first (Clients → Follow-up email).";
  const why = blockedReason(client, (meetings ?? []).length > 0, AUTO_CADENCE);
  if (why) return `Follow-ups didn't start: ${why.toLowerCase()}.`;
  const first = nextSendAt(now, AUTO_CADENCE, input.zone);
  const { error: upErr } = await supabaseAdmin.from("crm_followups").upsert({
    agency_id: agencyId,
    client_id: client.id,
    cadence: AUTO_CADENCE,
    status: "active",
    stop_reason: null,
    max_emails: AUTO_MAX,
    sent_count: 0,
    next_send_at: first.toISOString(),
    last_sent_at: null,
    sending_at: null,
    started_by: input.by,
    updated_at: new Date(now).toISOString(),
  });
  if (upErr) {
    console.error("crm auto follow-ups failed", client.id, upErr.message);
    return "Follow-ups didn't start. Start them from the client's page.";
  }
  return `Follow-ups are on: ${CADENCES[AUTO_CADENCE].label.toLowerCase()}, up to ${AUTO_MAX} emails, the first on ${first.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: input.zone })}.`;
}
