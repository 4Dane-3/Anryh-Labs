"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { ArrowLeft, AudioLines, CalendarPlus, Link2, Mail, Pencil, Phone, Send, Trash2, Video } from "lucide-react";
import { addNote, deleteClient, deleteNote, setClientField } from "@/app/admin/crm/actions";
import { ask, tell } from "@/components/crm/Dialogs";
import { meetingPhone } from "@/lib/crm/phone-meeting";
import { CLIENT_STATUSES, clientLabel, meetingPhase, STATUS_LABEL, type ClientStatus, type CrmClient, type CrmColumn, type CrmMeeting, type CrmNote, type CrmSettings, type CrmTask } from "@/lib/crm/types";
import { Button, EmptyState, inputClass, Panel, PanelHeader } from "@/components/dashboard/ui";
import { CustomCell } from "@/components/admin/crm/CustomCell";
import { AvailabilitySelect } from "@/components/admin/crm/AvailabilitySelect";
import { ClientForm } from "@/components/admin/crm/ClientForm";
import { CallbackForm } from "@/components/admin/crm/CallbackForm";
import { SendInfoEmailForm, type InfoEmailCopy } from "@/components/admin/crm/InfoEmail";
import { ColumnEditor } from "@/components/admin/crm/ColumnEditor";
import { MeetingForm } from "@/components/admin/crm/MeetingForm";
import { OutcomeDialog } from "@/components/admin/crm/OutcomeDialog";
import { DemoCallDialog, type DemoVoice } from "@/components/admin/crm/DemoCallDialog";
import { ClientTasks } from "@/components/admin/crm/Tasks";
import { FollowUpPanel, type FollowUpCopyView } from "@/components/admin/crm/FollowUps";
import { CallBar, CallsPanel, useCrmCall, type CallingView } from "@/components/admin/crm/Calls";
import type { CrmFollowUp, CrmFollowUpEmail } from "@/lib/crm/followups";
import { MeetingBadge, selectClass, STATUS_TONE } from "@/components/admin/crm/shared";
import { cn } from "@/lib/utils";

const TONE_TEXT = { neutral: "text-fg", accent: "text-brand", good: "text-good", bad: "text-bad" } as const;

export function ClientDetail({ client, notes, meetings, tasks, columns, settings, zoom, room, appUrl, followUp, followUpEmails, followUpCopy, infoCopy, voice, calling, can = { delete: true, emails: true, calls: true } }: { client: CrmClient; notes: CrmNote[]; meetings: CrmMeeting[]; tasks: CrmTask[]; columns: CrmColumn[]; settings: CrmSettings; zoom: boolean; room: boolean; appUrl: string; followUp: CrmFollowUp | null; followUpEmails: CrmFollowUpEmail[]; followUpCopy: FollowUpCopyView & { ready: boolean }; infoCopy: InfoEmailCopy; voice: DemoVoice; calling: CallingView; can?: { delete: boolean; emails: boolean; calls: boolean } }) {
  const router = useRouter();
  const phoneCall = useCrmCall(client.id);
  const canCall = calling.enabled && !!client.phone;
  const onCall = phoneCall.phase === "connecting" || phoneCall.phase === "ringing" || phoneCall.phase === "live";
  const [modal, setModal] = useState<null | "edit" | "meeting" | "column" | "callback" | "info" | "demo">(null);
  const [openMeeting, setOpenMeeting] = useState<CrmMeeting | null>(null);
  const [status, setStatus] = useState<ClientStatus>(client.status);
  const [pending, start] = useTransition();
  const [now] = useState(() => Date.now());
  const [outcomeFor, setOutcomeFor] = useState<CrmMeeting | null>(null);
  const callToday = meetings.find((m) => meetingPhase(m, now, settings.timezone) === "call");
  const upcoming = meetings.filter((m) => Date.parse(m.ends_at) >= now).reverse();
  const past = meetings.filter((m) => Date.parse(m.ends_at) < now);
  const fmt = (iso: string, zone: string) => DateTime.fromISO(iso).setZone(zone);
  const opt = { id: client.id, name: client.name, company: client.company, email: client.email, phone: client.phone };
  const label = clientLabel(client);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/crm/clients" className="inline-flex items-center gap-1 text-[13px] text-fg-muted hover:text-fg">
          <ArrowLeft className="size-3.5" /> Clients
        </Link>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{label}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-fg-muted">
              {client.name && client.company && <span>{client.company}</span>}
              {client.industry && <span className="rounded-full border border-line px-2 py-0.5 text-[12px]">{client.industry}</span>}
              {client.reference && <span className="text-fg-faint">Referred by {client.reference}</span>}
              {status === "callback" && client.callback_at && (
                <button onClick={() => setModal("callback")} className="rounded-full bg-brand/15 px-2 py-0.5 text-[12px] font-medium text-brand hover:bg-brand/25">
                  Call back {fmt(client.callback_at, settings.timezone).toFormat("ccc LLL d, h:mm a")}
                </button>
              )}
              {!client.name && <span className="text-fg-faint">No contact yet</span>}
              {client.email && (
                <a href={`mailto:${client.email}`} className="inline-flex items-center gap-1 hover:text-fg">
                  <Mail className="size-3.5" /> {client.email}
                </a>
              )}
              {client.unsubscribed_at && <span className="rounded-full bg-bad/15 px-2 py-0.5 text-[12px] font-medium text-bad">Unsubscribed</span>}
              {client.phone && (
                <a href={`tel:${client.phone}`} className="inline-flex items-center gap-1 font-mono text-[12px] hover:text-fg">
                  <Phone className="size-3.5" /> {client.phone}
                </a>
              )}
              {callToday && (
                <button onClick={() => setOpenMeeting(callToday)} className="rounded-full bg-bad/15 px-2 py-0.5 text-[12px] font-medium text-bad hover:bg-bad/25">
                  Call to confirm today&apos;s meeting
                </button>
              )}
              <span className="font-mono text-[11px] text-fg-faint">added {fmt(client.created_at, settings.timezone).toFormat("LLL d, yyyy")}{client.source === "csv" ? " from a CSV" : ""}</span>
            </p>
          </div>
          {/* Main actions first, then the quieter ones; Delete sits apart at the end */}
          <div className="flex flex-wrap items-center gap-1.5">
            {canCall && (
              <Button size="sm" variant="primary" disabled={onCall} onClick={phoneCall.start} title={`Call ${client.phone} from your browser (recorded)`}>
                <Phone /> {onCall ? "On a call" : "Call"}
              </Button>
            )}
            {!calling.enabled && calling.setup && client.phone && (
              <Link
                href="/crm/settings#calling"
                title="Connect your agency's Twilio number to call clients from the CRM"
                className="inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-dashed border-line px-3 text-[13px] font-medium text-fg-muted transition-colors hover:border-line-strong hover:text-fg [&_svg]:size-4"
              >
                <Phone /> Set up calling
              </Link>
            )}
            <Button size="sm" variant={canCall ? "secondary" : "primary"} onClick={() => setModal("meeting")}>
              <CalendarPlus /> Schedule meeting
            </Button>
            {can.emails && (
              <Button size="sm" variant="secondary" onClick={() => setModal("info")}>
                <Send /> Send info email
              </Button>
            )}
            {can.calls && (
              <Button size="sm" variant="secondary" onClick={() => setModal("demo")} title={voice.home ? "Emma calls them now, as a hair clinic" : "Your agent calls them now"}>
                <AudioLines /> Demo call
              </Button>
            )}
            {client.email_token && (
              <Button
                size="sm"
                variant="ghost"
                title="Copy their booking page link"
                onClick={() => navigator.clipboard?.writeText(`${appUrl}/book/${client.email_token}`).then(() => tell("Booking link copied", "Paste it anywhere to let them pick a time."), () => tell("Couldn't copy the link", "Your browser blocked the clipboard."))}
              >
                <Link2 /> Booking link
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setModal("edit")}>
              <Pencil /> Edit
            </Button>
            {can.delete && <span aria-hidden className="mx-1 h-5 w-px bg-line" />}
            {can.delete && (
              <Button
                size="sm"
                variant="danger"
                title={`Delete ${label}`}
                disabled={pending}
                onClick={async () => {
                  if (!(await ask({ title: `Delete ${label}?`, body: "Their notes and meetings go too. You can undo it for 10 minutes.", confirm: "Delete client", danger: true }))) return;
                  start(async () => {
                    const r = await deleteClient(client.id);
                    if (!r.ok) return tell("Couldn't delete the client", r.error);
                    router.push(r.trashId ? `/crm/clients?undo=${r.trashId}&n=1` : "/crm/clients");
                  });
                }}
              >
                <Trash2 /> Delete
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        <div className="space-y-6">
          <Panel>
            <PanelHeader title="Details" action={<button onClick={() => setModal("column")} className="text-[12px] text-fg-muted hover:text-fg">+ Add column</button>} />
            <dl className="divide-y divide-line text-[13px]">
              <div className="grid grid-cols-[130px_1fr] items-center gap-3 px-5 py-2">
                <dt className="text-fg-muted">Status</dt>
                <dd>
                  <select
                    aria-label="Status"
                    value={status}
                    onChange={(e) => {
                      const v = e.target.value as ClientStatus;
                      if (v === "callback") return setModal("callback");
                      setStatus(v);
                      start(async () => {
                        const r = await setClientField(client.id, "status", v);
                        if (!r.ok) setStatus(client.status);
                      });
                    }}
                    className={cn(selectClass, "w-full", TONE_TEXT[STATUS_TONE[status]])}
                  >
                    {CLIENT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </dd>
              </div>
              {status === "callback" && (
                <div className="grid grid-cols-[130px_1fr] items-center gap-3 px-5 py-2">
                  <dt className="text-fg-muted">Call back</dt>
                  <dd className="flex items-center justify-between gap-2">
                    <span className={cn("font-mono text-[12px]", client.callback_at && Date.parse(client.callback_at) < now ? "text-bad" : "text-fg")}>
                      {client.callback_at ? fmt(client.callback_at, settings.timezone).toFormat("ccc, LLL d 'at' h:mm a") : "No time set"}
                    </span>
                    <button onClick={() => setModal("callback")} className="text-[12px] text-fg-muted hover:text-fg">
                      Change
                    </button>
                  </dd>
                </div>
              )}
              <div className="grid grid-cols-[130px_1fr] items-center gap-3 px-5 py-2">
                <dt className="text-fg-muted">Availability</dt>
                <dd>
                  <AvailabilitySelect clientId={client.id} value={client.availability} label="Availability" className="w-full" />
                </dd>
              </div>
              {columns.map((col) => (
                <div key={col.id} className="grid grid-cols-[130px_1fr] items-center gap-3 px-5 py-2">
                  <dt className="truncate text-fg-muted">{col.label}</dt>
                  <dd>
                    <CustomCell clientId={client.id} column={col} value={client.custom[col.id]} />
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel>
            <PanelHeader title="Meetings" action={<button onClick={() => setModal("meeting")} className="text-[12px] text-fg-muted hover:text-fg">+ Schedule</button>} />
            {meetings.length === 0 ? (
              <EmptyState title="No meetings yet">Schedule one and they get an email with a Confirm button and a calendar invite.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {[...upcoming, ...past].map((m) => {
                  const s = fmt(m.starts_at, settings.timezone);
                  const isPast = Date.parse(m.ends_at) < now;
                  const needsOutcome = meetingPhase(m, now, settings.timezone) === "needs_outcome";
                  return (
                    <li key={m.id} className="relative">
                      <button onClick={() => setOpenMeeting(m)} className={cn("flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-white/[0.02]", isPast && !needsOutcome && "opacity-60")}>
                        <div className="w-12 shrink-0 text-center">
                          <p className="font-mono text-[10px] uppercase text-fg-faint">{s.toFormat("LLL")}</p>
                          <p className="text-lg font-semibold leading-tight">{s.toFormat("d")}</p>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-fg">{m.title}</p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-fg-muted">
                            {s.toFormat("ccc h:mm a ZZZZ")}
                            {meetingPhone(m.meeting_url) ? <><Phone aria-label="Phone call" className="size-3" /> {meetingPhone(m.meeting_url)}</> : m.meeting_url && <Video aria-label="Video call" className="size-3" />}
                          </p>
                        </div>
                        <MeetingBadge meeting={m} timezone={settings.timezone} now={now} />
                      </button>
                      {needsOutcome && (
                        <div className="-mt-1 px-5 pb-3 pl-[80px]">
                          <Button size="sm" variant="ghost" onClick={() => setOutcomeFor(m)}>
                            Mark what happened
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <FollowUpPanel client={client} followUp={followUp} emails={followUpEmails} hasUpcomingMeeting={upcoming.some((m) => m.status !== "cancelled")} copy={followUpCopy} timezone={settings.timezone} />
          {(calling.enabled || calling.calls.length > 0) && <CallsPanel calls={calling.calls} ready={calling.ready} timezone={settings.timezone} canCall={canCall && !onCall} canReview={calling.enabled} onCall={phoneCall.start} client={client.name || client.company || "Client"} />}
          <ClientTasks clientId={client.id} tasks={tasks} timezone={settings.timezone} />
          <Notes clientId={client.id} notes={notes} timezone={settings.timezone} />
        </div>
      </div>

      <CallBar ctl={phoneCall} label={label} phone={client.phone} coach={calling.coach} />
      {outcomeFor && <OutcomeDialog open meetingId={outcomeFor.id} label={clientLabel(client)} onClose={() => setOutcomeFor(null)} />}
      <ClientForm open={modal === "edit"} onClose={() => setModal(null)} client={client} timezone={settings.timezone} />
      <DemoCallDialog open={modal === "demo"} onClose={() => setModal(null)} client={client} voice={voice} />
      <SendInfoEmailForm open={modal === "info"} onClose={() => setModal(null)} client={client} copy={infoCopy} />
      <CallbackForm client={modal === "callback" ? client : null} timezone={settings.timezone} onClose={() => setModal(null)} onSaved={() => setStatus("callback")} />
      <ColumnEditor open={modal === "column"} onClose={() => { setModal(null); router.refresh(); }} />
      <MeetingForm open={modal === "meeting" || !!openMeeting} onClose={() => { setModal(null); setOpenMeeting(null); }} settings={settings} zoom={zoom} room={room} client={opt} meeting={openMeeting} appUrl={appUrl} />
    </div>
  );
}

function Notes({ clientId, notes, timezone }: { clientId: string; notes: CrmNote[]; timezone: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = () =>
    start(async () => {
      setError(null);
      const r = await addNote(clientId, body);
      if (!r.ok) return setError(r.error);
      setBody("");
      router.refresh();
    });
  return (
    <Panel className="self-start">
      <PanelHeader title="Notes" description="Calls, what they said, what to do next. Newest first." />
      <div className="border-b border-line px-5 py-4">
        <textarea
          aria-label="New note"
          rows={3}
          className={inputClass}
          placeholder="Add a note… (⌘↵ to save)"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && body.trim()) submit();
          }}
        />
        <div className="mt-2 flex items-center justify-between">
          {error ? <p className="text-[13px] text-bad">{error}</p> : <span />}
          <Button size="sm" variant="primary" disabled={pending || !body.trim()} onClick={submit}>
            {pending ? "Saving…" : "Add note"}
          </Button>
        </div>
      </div>
      {notes.length === 0 ? (
        <EmptyState title="No notes yet" />
      ) : (
        <ol className="divide-y divide-line">
          {notes.map((n) => {
            const at = DateTime.fromISO(n.created_at).setZone(timezone);
            return (
              <li key={n.id} className="group px-5 py-3.5">
                <div className="flex items-center gap-2 font-mono text-[11px] text-fg-faint">
                  <span className="truncate">{n.author}</span>
                  <span title={at.toFormat("ccc, LLL d yyyy, h:mm a ZZZZ")}>· {at.toFormat("LLL d, yyyy · h:mm a")}</span>
                  <button
                    aria-label="Delete note"
                    className="ml-auto rounded p-1 opacity-0 hover:bg-white/[0.06] hover:text-bad group-hover:opacity-100"
                    onClick={async () => {
                      if (!(await ask({ title: "Delete this note?", confirm: "Delete note", danger: true }))) return;
                      start(async () => {
                        await deleteNote(n.id, clientId);
                        router.refresh();
                      });
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-fg">{n.body}</p>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
