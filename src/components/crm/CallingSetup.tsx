"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, ExternalLink, Loader2, Phone, ShieldCheck } from "lucide-react";
import { connectCalling, disconnectCalling, lookupCalling, saveCallingGreeting, saveCallingKeys, testCalling } from "@/app/crm/settings/actions";
import { ask } from "@/components/crm/Dialogs";
import type { CallingStatus, TwilioNumber } from "@/lib/crm/calling";
import { Badge, Button, inputClass, Label } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

/**
 * CRM Settings → Calling: an agency connects its own Twilio account (calls go out on its number and are billed to
 * it), then adds its own keys for transcripts (ElevenLabs) and call notes (Anthropic). Owners set it up; everyone
 * else sees where it stands.
 */

type Msg = { ok: boolean; text: string } | null;

function useRun() {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, after?: () => void) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg(r.message ? { ok: true, text: r.message } : null);
      after?.();
      router.refresh();
    });
  const note = msg && <p className={msg.ok ? "text-[13px] text-good" : "text-[13px] text-bad"}>{msg.text}</p>;
  return { run, pending, note, setMsg };
}

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a className="inline-flex items-center gap-0.5 text-brand underline-offset-2 hover:underline" href={href} target="_blank" rel="noopener noreferrer">
    {children}
    <ExternalLink className="size-3" />
  </a>
);

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative pl-10">
      <span className={cn("absolute left-0 top-0 flex size-7 items-center justify-center rounded-full border text-[12px] font-medium", done ? "border-good/40 bg-good/15 text-good" : "border-white/20 text-fg-muted")}>
        {done ? <CheckCircle2 className="size-4" /> : n}
      </span>
      <p className="pt-0.5 text-[14px] font-medium">{title}</p>
      <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-fg-muted">{children}</div>
    </li>
  );
}

const pretty = (n?: string) => (n && /^\+1\d{10}$/.test(n) ? `(${n.slice(2, 5)}) ${n.slice(5, 8)}-${n.slice(8)}` : (n ?? ""));

export function CallingSetup({ status, canManage, hasVoiceKey }: { status: CallingStatus; canManage: boolean; hasVoiceKey: boolean }) {
  if (!status.ready) return <p className="text-sm text-fg-muted">Ask Anryh Labs to run migration 20270103000000_crm_agency_calling.sql first.</p>;
  if (status.home)
    return (
      <div className="space-y-2 text-sm text-fg-muted">
        <p>
          Anryh Labs calls from its own Twilio account, set up in Vercel (<code>docs/crm-calling.md</code>).{" "}
          {status.homeReady ? <>Calls go out from {pretty(status.callerId)}.</> : "It isn't fully set up yet."}
        </p>
        <p className="text-[12px] text-fg-faint">
          Transcripts {status.transcripts ? "on" : "off"} · call notes {status.writeUps ? "on" : "off"}.
        </p>
      </div>
    );
  return <AgencyCalling status={status} canManage={canManage} hasVoiceKey={hasVoiceKey} />;
}

function AgencyCalling({ status, canManage, hasVoiceKey }: { status: CallingStatus; canManage: boolean; hasVoiceKey: boolean }) {
  const [changing, setChanging] = useState(false);
  const connected = status.connected && !changing;
  return (
    <div className="space-y-5">
      {!status.publicUrl && (
        <p className="flex gap-2 rounded-xl border border-bad/30 bg-bad/10 px-3 py-2 text-[13px] text-bad">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> This CRM isn&apos;t on a public https address, so Twilio can&apos;t reach it. Calling only works on the live CRM.
        </p>
      )}
      {status.connected && !changing ? (
        <Connected status={status} canManage={canManage} onChange={() => setChanging(true)} />
      ) : !canManage ? (
        <p className="text-sm text-fg-muted">{status.broken ? "The Twilio connection needs to be set up again by an owner." : "Not set up yet. An owner can connect your agency's Twilio account here so everyone can call from the CRM."}</p>
      ) : null}

      {canManage && (
        <ol className="space-y-6">
          {!connected && (
            <>
              <Step n={1} title="Make a Twilio account">
                <p>
                  Calls go out on your own phone number through <A href="https://www.twilio.com/try-twilio">Twilio</A>, and Twilio bills you directly: a monthly fee for the number plus per-minute charges for calls and recordings (see <A href="https://www.twilio.com/en-us/voice/pricing/us">Twilio&apos;s voice pricing</A>).
                </p>
                <p>
                  <b className="text-fg">Upgrade the account</b> (Console → Admin → Account billing → Upgrade) and add funds. A trial account can only call numbers you&apos;ve verified, and every call starts with Twilio&apos;s trial message.
                </p>
              </Step>
              <Step n={2} title="Buy a phone number">
                <p>
                  In the Twilio Console: <b className="text-fg">Phone Numbers → Manage → Buy a number</b>. Pick a local US number with <b className="text-fg">Voice</b>, ideally in your area code. This is the caller ID clients see, and where they call you back.
                </p>
                <p className="flex gap-1.5">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-fg-faint" />
                  <span>
                    Recommended, so you don&apos;t show as &ldquo;Spam Likely&rdquo;: in <A href="https://console.twilio.com/us1/account/trust-hub/overview">Trust Hub</A>, create a Business Profile, then a SHAKEN/STIR Trust Product, and add the number to it. A CNAM registration shows your business name on caller ID. Approval takes a few days; calls work meanwhile.
                  </span>
                </p>
              </Step>
            </>
          )}
          {!connected && <ConnectStep status={status} onDone={() => setChanging(false)} onCancel={status.connected ? () => setChanging(false) : undefined} />}
          {status.connected && !changing && (
            <>
              <KeysStep status={status} hasVoiceKey={hasVoiceKey} />
              <GreetingStep status={status} />
            </>
          )}
        </ol>
      )}

      <p className="text-[12px] text-fg-faint">
        Calls are recorded from the moment they&apos;re answered. Some states require everyone on the call to agree to recording, so tell people at the start (&ldquo;this call is recorded&rdquo;). Recordings stay in your Twilio account.
      </p>
    </div>
  );
}

function Connected({ status, canManage, onChange }: { status: CallingStatus; canManage: boolean; onChange: () => void }) {
  const { run, pending, note } = useRun();
  const [check, setCheck] = useState<{ healthy: boolean; items: { label: string; ok: boolean; detail: string }[] } | null>(null);
  const [checking, startCheck] = useTransition();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-4 py-3">
        <Phone className="size-4 text-fg-muted" />
        <div className="min-w-0 flex-1">
          <p className="text-sm">Calls go out from {pretty(status.callerId)}</p>
          <p className="truncate font-mono text-[11px] text-fg-faint">
            {status.accountSid?.slice(0, 6)}…{status.accountSid?.slice(-4)}
            {status.connectedBy ? ` · connected by ${status.connectedBy}` : ""}
          </p>
        </div>
        {status.trial && <Badge tone="bad">Trial account</Badge>}
        <Badge tone={status.transcripts ? "good" : "neutral"}>Transcripts {status.transcripts ? "on" : "off"}</Badge>
        <Badge tone={status.writeUps ? "good" : "neutral"}>Call notes {status.writeUps ? "on" : "off"}</Badge>
      </div>
      {status.trial && <p className="text-[13px] text-bad">Your Twilio account is still a trial: it can only call numbers you&apos;ve verified in Twilio, and calls start with Twilio&apos;s trial message. Upgrade it in Twilio, then press Check setup.</p>}
      {check && (
        <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
          {check.items.map((i) => (
            <li key={i.label} className="flex gap-2.5 px-4 py-2.5 text-[13px]">
              {i.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-bad" />}
              <span>
                <b className="font-medium text-fg">{i.label}.</b> <span className="text-fg-muted">{i.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {note}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          disabled={checking}
          onClick={() =>
            startCheck(async () => {
              const r = await testCalling();
              setCheck(r.ok ? { healthy: r.healthy, items: r.items } : { healthy: false, items: [{ label: "Check", ok: false, detail: r.error }] });
            })
          }
        >
          {checking ? <Loader2 className="size-3.5 animate-spin" /> : null} Check setup
        </Button>
        {canManage && (
          <>
            <Button onClick={onChange}>Change number</Button>
            <Button variant="danger" disabled={pending} onClick={async () => (await ask({ title: "Disconnect Twilio?", body: "Calling stops, callbacks stop going to voicemail, and we remove the API key and calling app from your Twilio account. Past recordings stay in Twilio.", confirm: "Disconnect", danger: true })) && run(() => disconnectCalling())}>
              Disconnect
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function ConnectStep({ status, onDone, onCancel }: { status: CallingStatus; onDone: () => void; onCancel?: () => void }) {
  const [sid, setSid] = useState(status.connected ? (status.accountSid ?? "") : "");
  const [token, setToken] = useState("");
  const [found, setFound] = useState<{ trial: boolean; name: string; numbers: TwilioNumber[] } | null>(null);
  const [pick, setPick] = useState("");
  const [agree, setAgree] = useState(false);
  const [looking, startLook] = useTransition();
  const { run, pending, note, setMsg } = useRun();
  const chosen = found?.numbers.find((n) => n.sid === pick);

  const find = () =>
    startLook(async () => {
      setMsg(null);
      setFound(null);
      setPick("");
      const r = await lookupCalling({ accountSid: sid, authToken: token });
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setFound(r);
      const first = r.numbers.find((n) => n.ours) ?? r.numbers[0];
      if (first) setPick(first.sid);
    });

  return (
    <Step n={status.connected ? 1 : 3} title={status.connected ? "Pick a different number" : "Connect it to the CRM"}>
      <p>
        From the <A href="https://console.twilio.com">Twilio Console</A> home page, copy the <b className="text-fg">Account SID</b> and the <b className="text-fg">Auth Token</b> (press Show). We use them to set up calling in your account: an API key and a calling app, both named &ldquo;Anryh Labs CRM calling&rdquo;. They&apos;re stored encrypted and never shown again.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="tw-sid">Account SID</Label>
          <input id="tw-sid" className={`${inputClass} font-mono`} value={sid} onChange={(e) => setSid(e.target.value)} placeholder="AC…" autoComplete="off" />
        </div>
        <div>
          <Label htmlFor="tw-token">Auth Token</Label>
          <input id="tw-token" type="password" className={`${inputClass} font-mono`} value={token} onChange={(e) => setToken(e.target.value)} placeholder="32 characters" autoComplete="off" />
        </div>
      </div>
      {!found && (
        <div className="flex justify-end gap-2">
          {onCancel && <Button onClick={onCancel}>Cancel</Button>}
          <Button variant="primary" disabled={looking || !sid.trim() || !token.trim()} onClick={find}>
            {looking ? "Checking with Twilio…" : "Find my numbers"}
          </Button>
        </div>
      )}
      {found && (
        <div className="space-y-3">
          {found.trial && <p className="text-[13px] text-bad">This is a trial account. You can connect it to try things out, but upgrade it in Twilio before calling clients.</p>}
          {found.numbers.length ? (
            <fieldset className="space-y-1.5">
              <legend className="mb-1 text-[12px] text-fg-faint">Which number should calls come from?</legend>
              {found.numbers.map((n) => (
                <label key={n.sid} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5", pick === n.sid ? "border-brand/50 bg-brand/[0.06]" : "border-white/10 hover:border-white/20")}>
                  <input type="radio" name="tw-number" className="mt-1 accent-[var(--color-brand)]" checked={pick === n.sid} onChange={() => setPick(n.sid)} />
                  <span className="min-w-0">
                    <span className="block text-sm text-fg">{pretty(n.number)}</span>
                    <span className="block truncate text-[12px] text-fg-faint">{n.ours ? "Already set up for the CRM" : n.voiceUrl ? `Incoming calls now go to ${n.voiceUrl}` : "No incoming call setup yet"}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="text-[13px] text-bad">
              No US voice numbers in this account yet. Buy one in Twilio (step 2), then press <b>Find my numbers</b> again.
            </p>
          )}
          {chosen && !chosen.ours && (
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>
                Send calls to {pretty(chosen.number)} to my CRM voicemail.{chosen.voiceUrl ? " This replaces where they go now." : ""}
              </span>
            </label>
          )}
          <div className="flex justify-end gap-2">
            <Button
              onClick={() => {
                setFound(null);
                setPick("");
              }}
            >
              Back
            </Button>
            {!found.numbers.length ? (
              <Button variant="primary" disabled={looking} onClick={find}>
                Find my numbers
              </Button>
            ) : (
              <Button variant="primary" disabled={pending || !chosen || (!chosen.ours && !agree)} onClick={() => run(() => connectCalling({ accountSid: sid, authToken: token, phoneSid: pick }), onDone)}>
                {pending ? "Setting up Twilio…" : "Connect"}
              </Button>
            )}
          </div>
        </div>
      )}
      {note}
    </Step>
  );
}

function KeysStep({ status, hasVoiceKey }: { status: CallingStatus; hasVoiceKey: boolean }) {
  const [eleven, setEleven] = useState("");
  const [anthropic, setAnthropic] = useState("");
  const { run, pending, note } = useRun();
  return (
    <Step n={1} title="Transcripts and call notes" done={status.transcripts && status.writeUps}>
      <p>After each call, the recording is transcribed and written up: a short summary goes in the client&apos;s Notes and the next steps become Tasks with Slack reminders. Voicemails get transcribed too. Both run on your own accounts and bill you directly, usually a few cents a call.</p>
      <div>
        <Label htmlFor="cn-eleven">
          ElevenLabs API key <span className="text-fg-faint">· transcripts</span> {status.transcripts && <Badge tone="good">Saved</Badge>}
        </Label>
        <input id="cn-eleven" type="password" autoComplete="off" className={`${inputClass} font-mono`} value={eleven} onChange={(e) => setEleven(e.target.value)} placeholder={status.transcripts ? "Saved. Paste a new one to replace it" : "sk_…"} />
        <p className="mt-1 text-[12px] text-fg-faint">
          <A href="https://elevenlabs.io/app/settings/api-keys">ElevenLabs → Developers → API Keys</A>: create a key with <b>Speech to Text</b> access.
          {hasVoiceKey && !status.transcripts && (
            <>
              {" "}
              <button type="button" className="text-brand underline-offset-2 hover:underline" disabled={pending} onClick={() => run(() => saveCallingKeys({ elevenlabs: "", anthropic: "", useVoiceKey: true }))}>
                Use the key from Voice demo calls
              </button>
            </>
          )}
        </p>
      </div>
      <div>
        <Label htmlFor="cn-anthropic">
          Anthropic API key <span className="text-fg-faint">· summaries and tasks</span> {status.writeUps && <Badge tone="good">Saved</Badge>}
        </Label>
        <input id="cn-anthropic" type="password" autoComplete="off" className={`${inputClass} font-mono`} value={anthropic} onChange={(e) => setAnthropic(e.target.value)} placeholder={status.writeUps ? "Saved. Paste a new one to replace it" : "sk-ant-…"} />
        <p className="mt-1 text-[12px] text-fg-faint">
          <A href="https://console.anthropic.com/settings/keys">Anthropic Console → API Keys</A>: create a key and add credit under Billing. Without it you still get transcripts, just no summary or tasks.
        </p>
      </div>
      {note}
      <div className="flex flex-wrap justify-end gap-2">
        {(status.transcripts || status.writeUps) && (
          <Button variant="ghost" disabled={pending} onClick={async () => (await ask({ title: "Remove your transcription keys?", body: "Calls stop being transcribed.", confirm: "Remove keys", danger: true })) && run(() => saveCallingKeys({ elevenlabs: status.transcripts ? "-" : "", anthropic: status.writeUps ? "-" : "" }))}>
            Remove keys
          </Button>
        )}
        <Button variant="primary" disabled={pending || (!eleven.trim() && !anthropic.trim())} onClick={() => run(() => saveCallingKeys({ elevenlabs: eleven, anthropic }), () => (setEleven(""), setAnthropic("")))}>
          {pending ? "Checking the keys…" : "Save keys"}
        </Button>
      </div>
    </Step>
  );
}

function GreetingStep({ status }: { status: CallingStatus }) {
  const [text, setText] = useState(status.customGreeting ? status.greeting : "");
  const { run, pending, note } = useRun();
  return (
    <Step n={2} title="Voicemail greeting" done>
      <p>When a client calls your number back, they hear this and can leave a message. It&apos;s transcribed, added to their page when we know their number, and sent to your team in Slack.</p>
      <textarea className={cn(inputClass, "min-h-20 py-2")} value={text} onChange={(e) => setText(e.target.value)} placeholder={status.customGreeting ? "" : status.greeting} maxLength={500} />
      {note}
      <div className="flex justify-end gap-2">
        {status.customGreeting && (
          <Button variant="ghost" disabled={pending} onClick={() => run(() => saveCallingGreeting(""), () => setText(""))}>
            Use the standard one
          </Button>
        )}
        <Button variant="primary" disabled={pending || !text.trim() || text.trim() === (status.customGreeting ? status.greeting : "")} onClick={() => run(() => saveCallingGreeting(text))}>
          Save greeting
        </Button>
      </div>
    </Step>
  );
}
