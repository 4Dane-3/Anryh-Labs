"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { AudioLines, Grid3x3, Loader2, Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import type { Call, Device } from "@twilio/voice-sdk";
import { Button, EmptyState, Panel, PanelHeader } from "@/components/dashboard/ui";
import { callStatusLabel, clock, type CrmCall } from "@/lib/crm/calls-core";
import { cn } from "@/lib/utils";
import { createNoiseGate, gateSaved, saveGate, type NoiseGate } from "@/lib/crm/noise-gate";
import { CallCoach } from "@/components/admin/crm/CallCoach";
import { CallRecording } from "@/components/admin/crm/CallRecording";
import { CallReviewCard, CoachThisCall } from "@/components/admin/crm/CallReviewCard";

// Calling a client from the browser (Twilio Voice) and replaying past calls. The browser asks /api/crm/call/token
// for a token, connects with only the client's id, and the server dials their number from our caller ID,
// recording both sides. The recording shows up in the list a few seconds after hanging up.

type Phase = "idle" | "connecting" | "ringing" | "live" | "ended";

/** setup: calling isn't connected for this agency and the viewer is an owner, so point them at Settings → Calling */
export type CallingView = { enabled: boolean; ready: boolean; calls: CrmCall[]; setup?: boolean; /** Both keys are there, so the objection coach can listen */ coach?: boolean };

export function useCrmCall(clientId: string) {
  const router = useRouter();
  const device = useRef<Device | null>(null);
  const call = useRef<Call | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [muted, setMuted] = useState(false);
  const gate = useRef<NoiseGate | null>(null);
  // The noise gate on your mic (on unless you turned it off in this browser); null = couldn't start it
  const [gateOn, setGateOn] = useState<boolean | null>(true);
  const [since, setSince] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Counts calls, so each one gets a fresh coach
  const [nth, setNth] = useState(0);
  const current = useCallback(() => call.current, []);

  const cleanup = () => {
    call.current = null;
    gate.current = null;
    device.current?.destroy();
    device.current = null;
    setMuted(false);
    setSince(null);
  };

  const finish = (message?: string) => {
    cleanup();
    if (message) setError(message);
    setPhase("ended");
    // The call row updates right away; the recording lands a few seconds later
    setTimeout(() => router.refresh(), 2500);
    setTimeout(() => router.refresh(), 12000);
    setTimeout(() => setPhase((p) => (p === "ended" ? "idle" : p)), 4000);
  };

  const start = async () => {
    if (phase !== "idle" && phase !== "ended") return;
    setError(null);
    setPhase("connecting");
    setNth((n) => n + 1);
    try {
      const res = await fetch("/api/crm/call/token", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok || !body.token) throw new Error(body.error || "Couldn't start the call.");
      const { Device } = await import("@twilio/voice-sdk");
      const d = new Device(body.token, { closeProtection: "You're on a call. Leave and hang up?" });
      device.current = d;
      // Keep other voices in the room off the call: noise suppression on, then the gate (if this browser can)
      try {
        const on = gateSaved();
        await d.audio?.setAudioConstraints({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
        gate.current = createNoiseGate(on);
        await d.audio?.addProcessor(gate.current);
        setGateOn(on);
      } catch (e) {
        console.warn("noise gate unavailable", e);
        gate.current = null;
        setGateOn(null);
      }
      const c = await d.connect({ params: { clientId } });
      call.current = c;
      c.on("ringing", () => setPhase("ringing"));
      c.on("accept", () => {
        setPhase("live");
        setSince(Date.now());
      });
      c.on("disconnect", () => finish());
      c.on("cancel", () => finish());
      c.on("reject", () => finish("The call was rejected."));
      c.on("error", (e: { message?: string }) => finish(e?.message?.includes("Permission") ? "Allow the microphone to call from the browser." : "The call dropped."));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Couldn't start the call.";
      cleanup();
      setPhase("idle");
      setError(/permission|NotAllowed/i.test(msg) ? "Allow the microphone to call from the browser." : msg);
    }
  };

  const hangUp = () => {
    if (call.current) call.current.disconnect();
    else finish();
  };
  const toggleMute = () => {
    if (!call.current) return;
    call.current.mute(!muted);
    setMuted(!muted);
  };
  const digit = (d: string) => call.current?.sendDigits(d);
  const toggleGate = () => {
    if (!gate.current || gateOn === null) return;
    gate.current.setOn(!gateOn);
    saveGate(!gateOn);
    setGateOn(!gateOn);
  };

  useEffect(() => () => device.current?.destroy(), []);

  return { clientId, nth, current, phase, muted, since, error, gateOn, toggleGate, start, hangUp, toggleMute, digit, clearError: () => setError(null) };
}

export type CrmCallControls = ReturnType<typeof useCrmCall>;

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

/** The bar at the bottom of the screen while a call is on. */
export function CallBar({ ctl, label, phone, coach = false }: { ctl: CrmCallControls; label: string; phone: string | null; coach?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  const [keypad, setKeypad] = useState(false);
  useEffect(() => {
    if (ctl.phase !== "live") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ctl.phase]);
  if (ctl.phase === "idle" && !ctl.error) return null;
  const words = { idle: "", connecting: "Connecting…", ringing: "Ringing…", live: ctl.since ? clock((now - ctl.since) / 1000) : "0:00", ended: "Call ended" }[ctl.phase];
  const onCall = ctl.phase === "connecting" || ctl.phase === "ringing" || ctl.phase === "live";
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4 [&>*]:pointer-events-auto">
      {coach && onCall && <CallCoach key={ctl.nth} clientId={ctl.clientId} live={ctl.phase === "live"} call={ctl.current} />}
      <div role="status" className="w-full max-w-md rounded-2xl border border-line bg-ink p-4 shadow-2xl">
        <div className="flex items-center gap-3">
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", ctl.phase === "live" ? "bg-good/20 text-good" : "bg-white/[0.06] text-fg-muted")}>
            <Phone className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-medium text-fg">{label}</p>
            <p className="font-mono text-[12px] text-fg-muted">
              {ctl.error ? <span className="text-bad">{ctl.error}</span> : words}
              {phone && !ctl.error && <span className="text-fg-faint"> · {phone}</span>}
            </p>
          </div>
          {onCall ? (
            <div className="flex items-center gap-2">
              <button aria-label="Keypad" onClick={() => setKeypad((k) => !k)} className={cn("grid size-10 place-items-center rounded-full border border-line hover:bg-white/[0.06]", keypad && "bg-white/[0.08]")}>
                <Grid3x3 className="size-4" />
              </button>
              {ctl.gateOn !== null && (
                <button
                  aria-label={ctl.gateOn ? "Turn the noise gate off" : "Turn the noise gate on"}
                  title={ctl.gateOn ? "Noise gate on: only your voice, close to the mic, gets through" : "Noise gate off: your mic picks up the room"}
                  onClick={ctl.toggleGate}
                  className={cn("grid size-10 place-items-center rounded-full border border-line hover:bg-white/[0.06]", ctl.gateOn ? "bg-good/15 text-good" : "text-fg-faint")}
                >
                  <AudioLines className="size-4" />
                </button>
              )}
              <button aria-label={ctl.muted ? "Unmute" : "Mute"} disabled={ctl.phase !== "live"} onClick={ctl.toggleMute} className={cn("grid size-10 place-items-center rounded-full border border-line hover:bg-white/[0.06] disabled:opacity-40", ctl.muted && "bg-bad/20 text-bad")}>
                {ctl.muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              </button>
              <button aria-label="Hang up" onClick={ctl.hangUp} className="grid size-10 place-items-center rounded-full bg-bad text-white hover:bg-bad/80">
                <PhoneOff className="size-4" />
              </button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={ctl.clearError}>
              Close
            </Button>
          )}
        </div>
        {onCall && keypad && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {KEYS.map((k) => (
              <button key={k} onClick={() => ctl.digit(k)} className="h-11 rounded-lg border border-line font-mono text-[16px] hover:bg-white/[0.06]">
                {k}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Past calls with the recordings to replay. */
/** Notes are still coming for this call: recorded, and not written up (or given up on) yet. */
const notesPending = (c: CrmCall) => !!c.recording_sid && "notes_status" in c && (c.notes_status === "working" || c.notes_status == null);

export function CallsPanel({ calls, ready, timezone, canCall, canReview, onCall, client }: { calls: CrmCall[]; ready: boolean; timezone: string; canCall: boolean; canReview: boolean; onCall?: () => void; client: string }) {
  const router = useRouter();
  const [now] = useState(() => Date.now());
  const newestReview = calls.find((c) => c.coaching?.talked)?.id;
  // While a recent call is being transcribed and written up, look again every 10 seconds (for up to 5 minutes)
  const waiting = calls.some((c) => notesPending(c) && Date.parse(c.started_at) > now - 2 * 60 * 60_000);
  useEffect(() => {
    if (!waiting) return;
    const stop = Date.now() + 5 * 60_000;
    const t = setInterval(() => (Date.now() > stop ? clearInterval(t) : router.refresh()), 10_000);
    return () => clearInterval(t);
  }, [waiting, router]);
  return (
    <Panel className="self-start">
      <PanelHeader
        title="Calls"
        description="Recorded both sides. Many states need everyone's OK to record, so say so at the start."
        action={canCall && onCall ? <button onClick={onCall} className="text-[12px] text-fg-muted hover:text-fg">+ Call</button> : undefined}
      />
      {!ready ? (
        <EmptyState title="Run the calls migration">Run supabase/migrations/20261228000000_crm_calls.sql to keep a history of calls and recordings.</EmptyState>
      ) : calls.length === 0 ? (
        <EmptyState title="No calls yet">{canCall ? "Press Call to ring them from your browser. The recording shows up here." : "Calls placed from the CRM show up here."}</EmptyState>
      ) : (
        <ol className="divide-y divide-line">
          {calls.map((c) => {
            const at = DateTime.fromISO(c.started_at).setZone(timezone);
            const answered = c.status === "completed";
            return (
              <li key={c.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-fg-faint">
                  <span title={at.toFormat("ccc, LLL d yyyy, h:mm a ZZZZ")}>{at.toFormat("LLL d, yyyy · h:mm a")}</span>
                  {c.caller && <span className="truncate">· {c.caller}</span>}
                  <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[11px]", answered ? "bg-good/15 text-good" : "bg-white/[0.06] text-fg-muted")}>
                    {callStatusLabel(c.status)}
                    {answered && c.duration_seconds != null ? ` · ${clock(c.duration_seconds)}` : ""}
                  </span>
                </div>
                {c.recording_sid ? (
                  <CallRecording id={c.id} caller={c.caller || "Caller"} client={client} lines={c.transcript} label={`Recording of the call on ${at.toFormat("LLL d")}`} />
                ) : answered ? (
                  <p className="mt-1 text-[12px] text-fg-muted">The recording is on its way. Refresh in a moment.</p>
                ) : null}
                {c.summary ? (
                  <div className="mt-2.5 rounded-lg border border-line bg-white/[0.02] px-3 py-2">
                    <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-fg-faint">Summary</p>
                    <p className="whitespace-pre-line text-[13px] leading-relaxed text-fg">{c.summary}</p>
                  </div>
                ) : notesPending(c) ? (
                  <p className="mt-2 flex items-center gap-1.5 text-[12px] text-fg-muted">
                    <Loader2 className="size-3 animate-spin" /> Transcribing and writing up the call. The summary goes in Notes, next steps in Tasks, and the coach&rsquo;s tips show here.
                  </p>
                ) : c.notes_status === "failed" ? (
                  <p className="mt-2 text-[12px] text-fg-muted">
                    {(c.notes_attempts ?? 0) < 3 && Date.parse(c.started_at) > now - 3 * 24 * 60 * 60_000
                      ? "Couldn't write up this call yet. It tries again every 15 minutes."
                      : "Couldn't write up this call."}
                  </p>
                ) : null}
                {c.coaching ? (
                  <CallReviewCard review={c.coaching} open={c.id === newestReview} caller={c.caller || "Caller"} client={client} />
                ) : canReview && c.coaching === null && c.summary && c.transcript?.length ? (
                  <CoachThisCall callId={c.id} />
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
