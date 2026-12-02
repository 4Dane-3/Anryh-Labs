"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, Pencil } from "lucide-react";
import { previewInfoEmail, saveInfoEmailSettings, sendInfoEmailToClient } from "@/app/admin/crm/info-actions";
import { clientLabel } from "@/lib/crm/types";
import { INFO_PLACEHOLDERS } from "@/lib/crm/info-email";
import type { BookingSettings } from "@/lib/crm/booking";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { Modal } from "@/components/admin/crm/shared";
import { cn } from "@/lib/utils";

// The info email ("just send me an email") in the admin: the template and booking hours (from Clients),
// and sending it to one client with a preview (from their page). It goes from the no-reply address.

export type InfoEmailCopy = { ready: boolean; subject: string; body: string; booking: BookingSettings };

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
      Fills in: {INFO_PLACEHOLDERS.map((p) => <code key={p} className="mr-1.5 rounded bg-white/[0.06] px-1">{p}</code>)}. A line with just {"{booking_button}"} is the &ldquo;Book a 15-minute call&rdquo; button (it goes at the end if left out).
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
  const [f, setF] = useState({ subject: copy.subject, body: copy.body, minutes: b.minutes, days: b.days, start: b.start, end: b.end, noticeHours: b.noticeHours, daysAhead: b.daysAhead });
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
      <div>
        <Label htmlFor="ie-subject">Subject</Label>
        <input id="ie-subject" className={inputClass} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />
      </div>
      <div>
        <Label htmlFor="ie-body">Message</Label>
        <textarea id="ie-body" rows={14} className={cn(inputClass, "font-sans leading-relaxed")} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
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
              const r = await previewInfoEmail({ subject: f.subject, body: f.body });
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

type SendClient = { id: string; name: string | null; company: string | null; email: string | null; unsubscribed_at?: string | null; info_email_sent_at?: string | null };

/** Send the info email to one client, from their page. Subject and message start from the template and can be changed for this send. */
export function SendInfoEmailForm({ open, onClose, client, copy }: { open: boolean; onClose: () => void; client: SendClient; copy: InfoEmailCopy }) {
  return (
    <Modal open={open} onClose={onClose} title={`Info email to ${clientLabel(client)}`} wide>
      {open && <SendForm client={client} copy={copy} onClose={onClose} />}
    </Modal>
  );
}

function SendForm({ client, copy, onClose }: { client: SendClient; copy: InfoEmailCopy; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ to: client.email ?? "", subject: copy.subject, body: copy.body });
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
          const r = await sendInfoEmailToClient({ clientId: client.id, ...f });
          if (!r.ok) return setError(r.error);
          router.refresh();
          onClose();
          if (r.message) alert(r.message);
        })
      }}
    >
      {client.unsubscribed_at && <p className="rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-[13px]">They unsubscribed, so this can&apos;t be sent.</p>}
      {client.info_email_sent_at && <p className="text-[12px] text-fg-faint">Last sent {new Date(client.info_email_sent_at).toLocaleString()}.</p>}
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
      <p className="text-[12px] text-fg-faint">Sent from a no-reply address. Its button opens their own booking page; a booked call lands on your calendar and pings you in Slack.</p>
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={previewing}
          onClick={() =>
            startPreview(async () => {
              const r = await previewInfoEmail({ clientId: client.id, subject: f.subject, body: f.body });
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
