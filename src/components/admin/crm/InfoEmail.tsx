"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Eye, Pencil, Undo2, WandSparkles } from "lucide-react";
import { lastCallNotes, previewInfoEmail, rewriteInfoEmail, saveInfoEmailSettings, sendInfoEmailToClient } from "@/app/admin/crm/info-actions";
import { clientFirstName, clientLabel } from "@/lib/crm/types";
import { INFO_PLACEHOLDERS, usesReference, type InfoVersion } from "@/lib/crm/info-email";
import type { BookingSettings } from "@/lib/crm/booking";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { Modal } from "@/components/admin/crm/shared";
import { cn } from "@/lib/utils";

// The info email ("just send me an email") in the admin: the template and booking hours (from Clients),
// and sending it to one client with a preview (from their page). It goes from a real address clients can reply to.

export type InfoEmailCopy = { ready: boolean; /** The agency saved its own (the built-in copy is Anryh Labs') */ custom?: boolean; subject: string; body: string; referral: { ready: boolean; custom?: boolean; subject: string; body: string }; booking: BookingSettings; /** Anryh Labs (Slack pings, its own inbox in the footer) */ home?: boolean; /** Where the footer sends questions */ contact?: string };

/** Another agency looking at Anryh Labs' built-in copy for this version: it can't be sent until they write their own. */
const isSample = (copy: InfoEmailCopy, v: InfoVersion) => !copy.home && !(v === "referral" ? copy.referral.custom : copy.custom);

function SampleNote({ editing }: { editing: boolean }) {
  return (
    <p className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px]">
      {editing ? "This is Anryh Labs' sample, not yours. Rewrite the subject and message for your agency and save, then you can send it." : "This version is still Anryh Labs' sample, so it can't be sent. Write your own first: Clients → Info email."}
    </p>
  );
}

const VERSIONS: [InfoVersion, string, string][] = [
  ["direct", "I spoke with them", "For the person you talked to on the phone."],
  ["referral", "Someone referred me", "Opens with who sent you to them, e.g. “Sarah at the front desk suggested I reach out”."],
];

/** Which version of the info email: to the person you spoke with, or to someone they referred you to. */
function VersionPicker({ value, onChange }: { value: InfoVersion; onChange: (v: InfoVersion) => void }) {
  return (
    <div role="radiogroup" aria-label="Email version" className="grid gap-2 sm:grid-cols-2">
      {VERSIONS.map(([v, label, hint]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn("rounded-xl border px-3.5 py-2.5 text-left transition-colors", value === v ? "border-brand/50 bg-brand/10" : "border-line hover:border-fg-faint")}
        >
          <span className="block text-[13px] font-medium text-fg">{label}</span>
          <span className="mt-0.5 block text-[12px] text-fg-faint">{hint}</span>
        </button>
      ))}
    </div>
  );
}

const DAYS: [number, string][] = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
];

function Placeholders() {
  return (
    <p className="mt-1 text-[12px] text-fg-faint">
      Fills in: {INFO_PLACEHOLDERS.map((p) => <code key={p} className="mr-1.5 rounded bg-white/[0.06] px-1">{p}</code>)}. A line with just {"{booking_button}"} is the &ldquo;Book a 15-minute call&rdquo; link (it goes at the end if left out). Lines starting with &ldquo;- &rdquo; become bullet points.
    </p>
  );
}

function Preview({ html, onClose }: { html: string; onClose: () => void }) {
  return (
    <div className="space-y-2">
      <iframe title="Email preview" srcDoc={html} className="h-[60vh] w-full rounded-xl border border-line bg-white" sandbox="" />
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={onClose}>
          <Pencil /> Back to editing
        </Button>
      </div>
    </div>
  );
}

/** The template and booking hours, from the Clients toolbar. */
export function InfoEmailSettingsForm({ open, onClose, copy }: { open: boolean; onClose: () => void; copy: InfoEmailCopy }) {
  return (
    <Modal open={open} onClose={onClose} title="Info email and booking page" wide>
      {open && <SettingsForm copy={copy} onClose={onClose} />}
    </Modal>
  );
}

function SettingsForm({ copy, onClose }: { copy: InfoEmailCopy; onClose: () => void }) {
  const router = useRouter();
  const b = copy.booking;
  const [version, setVersion] = useState<InfoVersion>("direct");
  const [f, setF] = useState({ subject: copy.subject, body: copy.body, refSubject: copy.referral.subject, refBody: copy.referral.body, minutes: b.minutes, days: b.days, start: b.start, end: b.end, noticeHours: b.noticeHours, daysAhead: b.daysAhead });
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [previewing, startPreview] = useTransition();
  if (preview) return <Preview html={preview} onClose={() => setPreview(null)} />;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await saveInfoEmailSettings(f);
          if (!r.ok) return setError(r.error);
          onClose();
          router.refresh();
        });
      }}
    >
      {!copy.ready && <p className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px]">Run migration 20261224000000_crm_info_email_booking.sql to save this and open the booking page.</p>}
      <VersionPicker value={version} onChange={setVersion} />
      {isSample(copy, version) && <SampleNote editing />}
      {version === "referral" && !copy.referral.ready && <p className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px]">Run migration 20261225000000_crm_reference.sql to save changes to this version.</p>}
      <div>
        <Label htmlFor="ie-subject">Subject</Label>
        {version === "direct" ? (
          <input id="ie-subject" className={inputClass} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
        ) : (
          <input id="ie-subject" className={inputClass} value={f.refSubject} onChange={(e) => setF({ ...f, refSubject: e.target.value })} />
        )}
      </div>
      <div>
        <Label htmlFor="ie-body">Message</Label>
        {version === "direct" ? (
          <textarea id="ie-body" rows={14} className={cn(inputClass, "font-sans leading-relaxed")} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        ) : (
          <textarea id="ie-body" rows={14} className={cn(inputClass, "font-sans leading-relaxed")} value={f.refBody} onChange={(e) => setF({ ...f, refBody: e.target.value })} />
        )}
        <Placeholders />
      </div>
      <div className="rounded-xl border border-line p-4">
        <p className="text-[13px] font-medium">Booking page</p>
        <p className="mt-0.5 text-[12px] text-fg-faint">Open times skip your meetings and callbacks. Times are in your CRM timezone ({b.timezone.replace(/_/g, " ")}); visitors see them in theirs.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {DAYS.map(([d, l]) => (
            <button
              key={d}
              type="button"
              onClick={() => setF({ ...f, days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d].sort() })}
              className={cn("rounded-full border px-3 py-1 text-[12px]", f.days.includes(d) ? "border-brand/50 bg-brand/10 text-fg" : "border-line text-fg-muted hover:text-fg")}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div>
            <Label htmlFor="ie-start">From</Label>
            <input id="ie-start" type="time" className={inputClass} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="ie-end">Until</Label>
            <input id="ie-end" type="time" className={inputClass} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="ie-min">Call length (min)</Label>
            <input id="ie-min" type="number" min={10} max={120} className={inputClass} value={f.minutes} onChange={(e) => setF({ ...f, minutes: Number(e.target.value) })} />
          </div>
          <div>
            <Label htmlFor="ie-notice">Notice (hours)</Label>
            <input id="ie-notice" type="number" min={0} max={168} className={inputClass} value={f.noticeHours} onChange={(e) => setF({ ...f, noticeHours: Number(e.target.value) })} />
          </div>
          <div>
            <Label htmlFor="ie-ahead">Days shown</Label>
            <input id="ie-ahead" type="number" min={1} max={60} className={inputClass} value={f.daysAhead} onChange={(e) => setF({ ...f, daysAhead: Number(e.target.value) })} />
          </div>
        </div>
      </div>
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={previewing}
          onClick={() =>
            startPreview(async () => {
              const r = await previewInfoEmail(version === "direct" ? { version, subject: f.subject, body: f.body } : { version, subject: f.refSubject, body: f.refBody });
              if (!r.ok) return setError(r.error);
              setPreview(r.html);
            })
          }
        >
          <Eye /> {previewing ? "Loading…" : "Preview"}
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** What happened with a send: who it went to (null in dev, where it's only logged) and what the follow-ups do next */
type InfoSent = { to: string | null; detail: string; followUps: string };

type SendClient = { id: string; name: string | null; company: string | null; email: string | null; reference?: string | null; unsubscribed_at?: string | null; info_email_sent_at?: string | null };

/** Send the info email to one client, from their page. Subject and message start from the template and can be changed for this send. */
export function SendInfoEmailForm({ open, onClose, client, copy }: { open: boolean; onClose: () => void; client: SendClient; copy: InfoEmailCopy }) {
  // The form closes once the email is out, so what happened shows here, in its place
  const [done, setDone] = useState<InfoSent | null>(null);
  return (
    <>
      <Modal open={open} onClose={onClose} title={`Info email to ${clientLabel(client)}`} wide>
        {open && <SendForm client={client} copy={copy} onClose={onClose} onSent={setDone} />}
      </Modal>
      <Modal open={!!done && !open} onClose={() => setDone(null)} title={done?.to ? "Info email sent" : "Info email not sent (test mode)"}>
        {done && (
          <div className="space-y-4">
            <div className="flex gap-3">
              {done.to && <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-good" aria-hidden />}
              <div className="min-w-0 space-y-1 text-[13px] leading-relaxed">
                <p className="break-words text-fg">{done.to ? <>Sent to <b className="font-medium">{done.to}</b>.</> : done.detail}</p>
                <p className="text-fg-muted">{done.followUps}</p>
              </div>
            </div>
            <div className="flex justify-end">
              <Button variant="primary" autoFocus onClick={() => setDone(null)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function SendForm({ client, copy, onClose, onSent }: { client: SendClient; copy: InfoEmailCopy; onClose: () => void; onSent: (r: InfoSent) => void }) {
  const router = useRouter();
  // A client with a reference was referred to us, so start on that version
  const [version, setVersion] = useState<InfoVersion>(client.reference?.trim() ? "referral" : "direct");
  const template = (v: InfoVersion) => (v === "referral" ? copy.referral : copy);
  const [f, setF] = useState({ to: client.email ?? "", reference: client.reference ?? "", subject: template(version).subject, body: template(version).body });
  const needsReference = usesReference(f.subject, f.body);
  // Both versions send the reference (saved on the client): the referral version names them, and the direct
  // version greets them only when the client has no contact name
  const contact = clientFirstName(client);
  const sendRef = f.reference;
  const pick = (v: InfoVersion) => {
    setVersion(v);
    setF({ ...f, subject: template(v).subject, body: template(v).body });
    setBefore(null);
  };
  // What happened on the call, and the email as it was before Claude reworded it for that (to undo)
  const [context, setContext] = useState("");
  const [lastCall, setLastCall] = useState<string | null>(null);
  const [before, setBefore] = useState<{ subject: string; body: string } | null>(null);
  const [rewriting, startRewrite] = useTransition();
  useEffect(() => {
    let live = true;
    lastCallNotes(client.id).then((r) => live && r.ok && setLastCall(r.notes));
    return () => {
      live = false;
    };
  }, [client.id]);
  const rewrite = () =>
    startRewrite(async () => {
      setError(null);
      const base = before ?? { subject: f.subject, body: f.body };
      const r = await rewriteInfoEmail({ clientId: client.id, version, reference: f.reference, context, subject: base.subject, body: base.body });
      if (!r.ok) return setError(r.error);
      setBefore(base);
      setF((cur) => ({ ...cur, subject: r.subject, body: r.body }));
    });
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [previewing, startPreview] = useTransition();
  if (preview) return <Preview html={preview} onClose={() => setPreview(null)} />;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          if ((needsReference || version === "referral") && !f.reference.trim()) return setError("Add who referred you.");
          const r = await sendInfoEmailToClient({ clientId: client.id, to: f.to, version, reference: sendRef, subject: f.subject, body: f.body, context: before ? context : undefined });
          if (!r.ok) return setError(r.error);
          router.refresh();
          onClose();
          onSent(r.sent);
        })
      }}
    >
      {client.unsubscribed_at && <p className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px]">They unsubscribed, so this can&apos;t be sent.</p>}
      {client.info_email_sent_at && <p className="text-[12px] text-fg-faint">Last sent {new Date(client.info_email_sent_at).toLocaleString()}.</p>}
      <VersionPicker value={version} onChange={pick} />
      {isSample(copy, version) && <SampleNote editing={false} />}
      {version === "referral" || needsReference ? (
        <div>
          <Label htmlFor="se-ref">Referred by</Label>
          <input id="se-ref" className={inputClass} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Sarah at the front desk" />
          <p className="mt-1 text-[12px] text-fg-faint">Fills {"{reference}"}, so write it the way it reads: &ldquo;{f.reference.trim() || "Sarah at the front desk"} suggested I reach out&rdquo;. Saved on the client.</p>
        </div>
      ) : (
        <div>
          <Label htmlFor="se-ref">Who you spoke with (optional)</Label>
          <input id="se-ref" className={inputClass} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Sarah at the front desk" />
          <p className="mt-1 text-[12px] text-fg-faint">{contact ? (
              <>The email greets {contact}. If you spoke with someone else, pick &ldquo;Someone referred me&rdquo; so it doesn&apos;t thank {contact} for the call.</>
            ) : (
              <>There&apos;s no contact name on this client, so the email greets this person (&ldquo;Hi {clientFirstName({ name: f.reference }) ?? "Sarah"}&rdquo;).</>
            )} Saved on the client as Referred by.</p>
        </div>
      )}
      <div className="rounded-xl border border-line p-3">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor="se-context">What happened on the call (optional)</Label>
          {lastCall && (
            <button type="button" className="text-[12px] text-brand hover:underline" onClick={() => setContext(lastCall.replace(/^- /gm, "").trim())}>
              Use my last call&apos;s notes
            </button>
          )}
        </div>
        <textarea
          id="se-context"
          rows={3}
          className={inputClass}
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder="Not ready to talk yet. Said I'd call back in about a week."
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={rewriting || !context.trim()} onClick={rewrite}>
            <WandSparkles /> {rewriting ? "Rewriting…" : before ? "Rewrite again" : "Rewrite the email for this"}
          </Button>
          {before && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setF({ ...f, subject: before.subject, body: before.body });
                setBefore(null);
              }}
            >
              <Undo2 /> Back to the template
            </Button>
          )}
          <span className="text-[12px] text-fg-faint">{before ? "Reworded below by Claude. Check it before sending." : "Claude rewords the subject and message to fit. Nothing sends until you press Send."}</span>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="se-to">To</Label>
          <input id="se-to" type="email" required className={inputClass} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="front@theirclinic.com" />
        </div>
        <div>
          <Label htmlFor="se-subject">Subject</Label>
          <input id="se-subject" className={inputClass} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
        </div>
      </div>
      <div>
        <Label htmlFor="se-body">Message (just for this send)</Label>
        <textarea id="se-body" rows={12} className={cn(inputClass, "font-sans leading-relaxed")} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <Placeholders />
      </div>
      <p className="text-[12px] text-fg-faint">
        {copy.home ? `Sent from ${copy.contact ?? "dane@anryhlabs.com"}, so replies come straight to you` : "Sent from your agency's email"}; it ends with {copy.contact ?? "dane@anryhlabs.com"} and an unsubscribe link. The booking link opens their own booking page; a booked call lands on your calendar and Migz pings your team in Slack. Follow-ups then start on their own (every 48 hours, up to 6) unless they&apos;re already running.
      </p>
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={previewing}
          onClick={() =>
            startPreview(async () => {
              const r = await previewInfoEmail({ clientId: client.id, version, reference: sendRef, subject: f.subject, body: f.body });
              if (!r.ok) return setError(r.error);
              setPreview(r.html);
            })
          }
        >
          <Eye /> {previewing ? "Loading…" : "Preview"}
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !!client.unsubscribed_at || !copy.ready}>
            {pending ? "Sending…" : "Send email"}
          </Button>
        </div>
      </div>
    </form>
  );
}
