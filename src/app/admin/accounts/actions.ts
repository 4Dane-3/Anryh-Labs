"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { runAsAgent } from "@/lib/accounts/acting";
import { staffTarget } from "@/lib/accounts/staff";
import { setStatus } from "@/lib/meta/ads";
import { MetaApiError } from "@/lib/meta/graph";
import { metaStep } from "@/lib/migz/events";
import { applyPayload } from "@/lib/migz/executor";
import { approveVideos, requestVideoChanges } from "@/lib/migz/video-review";
import { CONTROL_ACTIONS, type ControlAction, type ControlArgs, type ControlResult } from "./registry";

type Result = { ok: true } | { ok: false; error: string };

const refresh = (slug: string) => revalidatePath(`/admin/accounts/${slug}`, "layout");
const reason = (e: unknown) => (e instanceof MetaApiError || e instanceof Error ? e.message : "Something went wrong.");

/** Runs one of the dashboard's actions as the client, for staff. */
export async function staffAct<N extends ControlAction>(agentId: string, name: N, ...args: ControlArgs<N>): Promise<ControlResult<N>> {
  const target = await staffTarget(agentId);
  if (!target.ok) return target as ControlResult<N>;
  const action = CONTROL_ACTIONS[name] as (...a: ControlArgs<N>) => Promise<ControlResult<N>>;
  const result = await runAsAgent(target.agent, () => action(...args));
  refresh(target.agent.slug);
  return result;
}

const LEVELS = {
  campaign: { table: "ad_campaigns", column: "meta_campaign_id", noun: "campaign" },
  adset: { table: "ad_sets", column: "meta_adset_id", noun: "ad set" },
  ad: { table: "ads", column: "meta_ad_id", noun: "ad" },
} as const;

/** Turns a campaign, ad set or ad on or off in Meta, and logs it in the account's activity. */
export async function setObjectStatus(agentId: string, level: keyof typeof LEVELS, metaId: string, on: boolean): Promise<Result> {
  const target = await staffTarget(agentId);
  if (!target.ok) return target;
  const { agent } = target;
  const l = LEVELS[level];
  const { data: row } = await supabaseAdmin.from(l.table).select("name").eq("agent_id", agent.id).eq(l.column, metaId).maybeSingle();
  if (!row) return { ok: false, error: `That ${l.noun} isn't on this account.` };
  const status = on ? "ACTIVE" : "PAUSED";
  try {
    if (level === "ad") {
      const r = await applyPayload(agent, { tool: on ? "resume_ad" : "pause_ad", ad_id: metaId }, null, { title: `${on ? "Turning on" : "Pausing"} ${row.name}` });
      if (!r.ok) return { ok: false, error: r.error };
    } else {
      await metaStep({ agentId: agent.id, runId: null, summary: `${on ? "Turning on" : "Pausing"} the ${l.noun} ${row.name}` }, () => setStatus(metaId, status));
      await supabaseAdmin.from(l.table).update({ status, updated_at: new Date().toISOString() }).eq(l.column, metaId);
    }
  } catch (e) {
    return { ok: false, error: reason(e) };
  }
  await supabaseAdmin.from("ad_actions").insert({
    agent_id: agent.id,
    kind: on ? "launch" : "pause",
    title: `${on ? "Turned on" : "Paused"} the ${l.noun} ${row.name}`.slice(0, 120),
    detail: "Changed by Anryh Labs from the console.",
    status: "applied",
    tool: "staff_status",
    payload: { level, meta_id: metaId, status },
  });
  refresh(agent.slug);
  return { ok: true };
}

/** Sets an ad set's daily budget in Meta (the same path Migz uses), and logs it. */
export async function setAdSetBudget(agentId: string, metaAdsetId: string, dollars: number): Promise<Result> {
  const target = await staffTarget(agentId);
  if (!target.ok) return target;
  const { agent } = target;
  const cents = Math.round(dollars * 100);
  if (!Number.isFinite(cents) || cents < 500 || cents > 1_000_000) return { ok: false, error: "Use a daily budget between $5 and $10,000." };
  const { data: set } = await supabaseAdmin.from("ad_sets").select("name, daily_budget_cents").eq("agent_id", agent.id).eq("meta_adset_id", metaAdsetId).maybeSingle();
  if (!set) return { ok: false, error: "That ad set isn't on this account." };
  if (set.daily_budget_cents === cents) return { ok: true };
  try {
    const r = await applyPayload(agent, { tool: "adjust_daily_budget", adset_id: metaAdsetId, cents }, null, { title: `Setting ${set.name} to $${dollars}/day` });
    if (!r.ok) return { ok: false, error: r.error };
  } catch (e) {
    return { ok: false, error: reason(e) };
  }
  await supabaseAdmin.from("ad_actions").insert({
    agent_id: agent.id,
    kind: "budget",
    title: `${set.name}: $${(set.daily_budget_cents / 100).toFixed(0)} → $${dollars}/day`.slice(0, 120),
    detail: "Changed by Anryh Labs from the console.",
    status: "applied",
    tool: "staff_budget",
    payload: { adset_id: metaAdsetId, cents },
  });
  refresh(agent.slug);
  return { ok: true };
}

/** Approves videos Migz made that are waiting for a yes, so they go to their ad sets. */
export async function approveVideosForAccount(agentId: string, jobIds: string[]): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const target = await staffTarget(agentId);
  if (!target.ok) return target;
  const n = await approveVideos(target.agent.id, jobIds);
  refresh(target.agent.slug);
  return n ? { ok: true, message: `Approved ${n} video${n === 1 ? "" : "s"}. On the way to their ads.` } : { ok: false, error: "Already handled." };
}

/** Sends a video back with what to change: Migz remakes it, or it's held for staff. */
export async function requestVideoChangesForAccount(agentId: string, jobId: string, note: string): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const target = await staffTarget(agentId);
  if (!target.ok) return target;
  if (note.trim().length < 3) return { ok: false, error: "Say what to change." };
  const done = await requestVideoChanges(target.agent, jobId, note);
  refresh(target.agent.slug);
  if (!done) return { ok: false, error: "Already handled." };
  return { ok: true, message: done === "remaking" ? "Migz is remaking it." : "Held: it won't run." };
}
