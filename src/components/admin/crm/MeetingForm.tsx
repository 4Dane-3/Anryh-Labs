"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { Ban, Copy, Phone, Send, Trash2, Video } from "lucide-react";
import { cancelMeeting, deleteMeeting, saveMeeting } from "@/app/admin/crm/actions";
import { ask } from "@/components/crm/Dialogs";
import { meetingPhone } from "@/lib/crm/phone-meeting";
import { clientLabel, type ClientRef, type CrmMeeting, type CrmSettings } from "@/lib/crm/types";
import { Button, inputClass, Label } from "@/components/dashboard/ui";
import { MeetingBadge, Modal, TIMEZONES } from "@/components/admin/crm/shared";
import { OutcomeDialog } from "@/components/admin/crm/OutcomeDialog";
import { usesRoom } from "@/lib/room/core";
import { cn } from "@/lib/utils";

export type ClientOption = ClientRef;
/** Where it happens: a link we paste, our own video room, a Zoom made for it, or we call them. */
type How = "link" | "room" | "zoom" | "phone";

type Props = {
  open: boolean;
  onClose: () => void;
  settings: CrmSettings;
  zoom: boolean; // Zoom is connected
  room: boolean; // our own video room is connected
  clients?: ClientOption[]; // the picker; omit with `client` to fix the client
  client?: ClientOption;
  meeting?: CrmMeeting | null;
  defaultRoom?: boolean; // a new meeting starts with the video room ticked
  defaultStart?: string; // ISO, for a slot clicked on the calendar
  appUrl: string;
};

export function MeetingForm(props: Props) {
  const title = props.meeting ? "Meeting" : `New meeting${props.client ? ` with ${clientLabel(props.client)}` : ""}`;
  return (
    <Modal open={props.open} onClose={props.onClose} title={title} wide>
      {props.open && <Form key={props.meeting?.id ?? props.defaultStart ?? "new"} {...props} />}
    </Modal>
  );
}

function Form({ onClose, settings, zoom, room, clients, client, meeting, defaultRoom = false, defaultStart, appUrl }: Props) {
  const router = useRouter();
  const tz = meeting?.timezone ?? settings.timezone;
  const start = meeting ? DateTime.fromISO(meeting.starts_at).setZone(tz) : defaultStart ? DateTime.fromISO(defaultStart).setZone(tz) : DateTime.now().setZone(tz).plus({ days: 1 }).set({ hour: 10, minute: 0 });
  const inRoom = !!meeting && usesRoom(meeting);
  const onPhone = meetingPhone(meeting?.meeting_url);
  const [f, setF] = useState({
    clientId: meeting?.client_id ?? client?.id ?? "",
    title: meeting?.title ?? "",
    date: start.toISODate()!,
    time: start.toFormat("HH:mm"),
    minutes: meeting ? Math.round((Date.parse(meeting.ends_at) - Date.parse(meeting.starts_at)) / 60000) : settings.default_minutes,
    timezone: tz,
    meetingUrl: meeting && !inRoom && !onPhone ? (meeting.meeting_url ?? "") : (settings.meeting_url ?? ""),
    meetingDetails: meeting ? (meeting.meeting_details ?? "") : (settings.meeting_details ?? ""),
    description: meeting?.description ?? "",
    how: (onPhone ? "phone" : inRoom || (!meeting && room && defaultRoom) ? "room" : meeting?.zoom_meeting_id ? "zoom" : "link") as How,
    phone: onPhone, // null = the number on the client's record
  });
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start_] = useTransition();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const picked = client ?? clients?.find((c) => c.id === f.clientId);
  const phone = f.phone ?? picked?.phone ?? "";
  const hows = ([["link", "Meeting link"], ["room", "Our video room"], ["zoom", "Zoom"], ["phone", "Phone call"]] as [How, string][]).filter(([h]) => (h === "room" ? room || inRoom : h === "zoom" ? zoom || f.how === "zoom" : true));
  const zones = useMemo(() => (TIMEZONES.includes(f.timezone) ? TIMEZONES : [f.timezone, ...TIMEZONES]), [f.timezone]);
  const live = meeting && meeting.status !== "cancelled";
  const [now] = useState(() => Date.now());
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const canMark = !!meeting && meeting.status !== "cancelled" && meeting.status !== "draft" && Date.parse(meeting.starts_at) <= now;
  const confirmLink = meeting ? `${appUrl}/meet/${meeting.token}` : null;

  const submit = (send: boolean) =>
    start_(async () => {
      setError(null);
      setNote(null);
      const r = await saveMeeting({ id: meeting?.id, ...f, zoom: f.how === "zoom", room: f.how === "room", phone: f.how === "phone" ? phone : undefined, title: f.title || `${f.how === "phone" ? "Call" : "Meeting"} with ${(picked ? clientLabel(picked) : null) ?? "client"}`, minutes: Number(f.minutes), send });
      if (!r.ok) return setError(r.error);
      router.refresh();
      if (r.message && send) {
        setNote(r.message);
        setTimeout(onClose, 2200);
      } else onClose();
    });

  return (
    <div className="space-y-4">
      {meeting && canMark && <OutcomeDialog open={outcomeOpen} meetingId={meeting.id} label={picked ? clientLabel(picked) : "them"} onClose={() => setOutcomeOpen(false)} />}
      {meeting && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-white/[0.03] px-3 py-2 text-[12px] text-fg-muted">
          <MeetingBadge meeting={meeting} timezone={settings.timezone} now={now} />
          {meeting.invited_at && <span>invited {DateTime.fromISO(meeting.invited_at).toRelative()}</span>}
          {meeting.confirmed_at && <span className="text-good">confirmed {DateTime.fromISO(meeting.confirmed_at).toRelative()}</span>}
          {meeting.cancelled_at && <span className="text-bad">cancelled by {meeting.cancelled_by === "client" ? "the client" : "you"} {DateTime.fromISO(meeting.cancelled_at).toRelative()}</span>}
          {meeting.nudge_sent_at && <span>nudge sent</span>}
          {meeting.reminder_sent_at && <span>day-before reminder sent</span>}
          {meeting.hour_reminder_sent_at && <span>hour-before reminder sent</span>}
          {meeting.rebook_sent_at && <span>rebook email sent</span>}
          {meeting.reschedule_requested_at && <span className="text-brand">asked for a new time {DateTime.fromISO(meeting.reschedule_requested_at).toRelative()}</span>}
          {canMark && (
            <button type="button" onClick={() => setOutcomeOpen(true)} className="rounded-md border border-brand/40 px-2 py-0.5 text-fg hover:bg-brand/10">
              {meeting.outcome ? "Change what happened" : "Mark what happened"}
            </button>
          )}
          {inRoom && live && (
            <a href={`/room/${meeting.id}`} target="_blank" rel="noopener" className="flex items-center gap-1 rounded-md bg-brand px-2 py-0.5 font-medium text-brand-fg hover:bg-brand/90">
              <Video className="size-3" /> Open video room
            </a>
          )}
          {onPhone && live && (
            <a href={meeting.meeting_url!} className="flex items-center gap-1 rounded-md bg-brand px-2 py-0.5 font-medium text-brand-fg hover:bg-brand/90">
              <Phone className="size-3" /> Call {onPhone}
            </a>
          )}
          {confirmLink && (
            <button type="button" onClick={() => navigator.clipboard.writeText(confirmLink)} className="ml-auto flex items-center gap-1 hover:text-fg" title={confirmLink}>
              <Copy className="size-3" /> Copy confirm link
            </button>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="m-client">Client</Label>
          {clients && !client && !meeting ? (
            <select id="m-client" className={cn(inputClass, "[&>option]:bg-[#26282a]")} value={f.clientId} onChange={set("clientId")}>
              <option value="">Pick a client…</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {clientLabel(c)}
                  {c.email ? ` · ${c.email}` : " · no email"}
                </option>
              ))}
            </select>
          ) : (
            <p className="py-2 text-sm text-fg">
              {(picked ? clientLabel(picked) : null) ?? "—"} <span className="text-fg-faint">{picked?.email ?? "no email"}</span>
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="m-title">Title</Label>
          <input id="m-title" className={inputClass} value={f.title} onChange={set("title")} placeholder={`${f.how === "phone" ? "Call" : "Meeting"} with ${(picked ? clientLabel(picked) : null) ?? "client"}`} maxLength={200} />
        </div>
        <div className="grid grid-cols-[1fr_auto_auto] gap-2 sm:col-span-2">
          <div>
            <Label htmlFor="m-date">Date</Label>
            <input id="m-date" type="date" className={cn(inputClass, "[color-scheme:dark]")} value={f.date} onChange={set("date")} />
          </div>
          <div>
            <Label htmlFor="m-time">Time</Label>
            <input id="m-time" type="time" step={300} className={cn(inputClass, "[color-scheme:dark]")} value={f.time} onChange={set("time")} />
          </div>
          <div>
            <Label htmlFor="m-min">Length</Label>
            <select id="m-min" className={cn(inputClass, "[&>option]:bg-[#26282a]")} value={f.minutes} onChange={set("minutes")}>
              {[...new Set([15, 20, 30, 45, 60, 90, 120, Number(f.minutes)])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : `${m / 60} hr`}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="m-tz">Timezone (the email shows the time in this zone)</Label>
          <select id="m-tz" className={cn(inputClass, "[&>option]:bg-[#26282a]")} value={f.timezone} onChange={set("timezone")}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")} · {DateTime.now().setZone(z).toFormat("ZZZZ")}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-[13px] font-medium text-fg-muted">How you&apos;ll meet</legend>
          <div className="flex flex-wrap gap-2">
            {hows.map(([h, label]) => (
              <label key={h} className={cn("flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] has-focus-visible:outline-2 has-focus-visible:outline-brand", f.how === h ? "border-brand bg-brand/10 text-fg" : "border-line text-fg-muted hover:text-fg")}>
                <input type="radio" name="m-how" className="sr-only" checked={f.how === h} onChange={() => setF({ ...f, how: h })} />
                {h === "phone" ? <Phone className="size-3.5" /> : h !== "link" && <Video className="size-3.5" />}
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {f.how === "phone" ? (
          <div className="sm:col-span-2">
            <Label htmlFor="m-phone">Number to call</Label>
            <input id="m-phone" type="tel" className={inputClass} value={phone} onChange={set("phone")} placeholder="(206) 555-0100 ext. 12" />
            <p className="mt-1.5 text-[12px] text-fg-faint">{picked && !picked.email ? "They have no email, so this saves as booked and nothing is sent." : "The invite and reminders tell them you'll call this number."}</p>
          </div>
        ) : f.how === "link" ? (
          <>
            <div className="sm:col-span-2">
              <Label htmlFor="m-url">Meeting link</Label>
              <input id="m-url" className={inputClass} value={f.meetingUrl} onChange={set("meetingUrl")} placeholder="https://zoom.us/j/… or https://meet.google.com/…" />
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="m-details">Meeting ID, passcode, dial-in (optional)</Label>
              <textarea id="m-details" rows={2} className={inputClass} value={f.meetingDetails} onChange={set("meetingDetails")} placeholder={"Meeting ID: 123 456 7890\nPasscode: 123456"} />
            </div>
          </>
        ) : (
          <p className="text-[13px] text-fg-muted sm:col-span-2">{f.how === "room" && inRoom ? <span className="break-all">{meeting.meeting_url}</span> : f.how === "room" ? "The room's link is made when you save." : "Zoom makes the link when you save."}</p>
        )}
        <div className="sm:col-span-2">
          <Label htmlFor="m-desc">Message in the invite (optional)</Label>
          <textarea id="m-desc" rows={3} className={inputClass} value={f.description} onChange={set("description")} placeholder="What we'll cover, anything to bring…" maxLength={4000} />
        </div>
      </div>

      {error && <p className="text-[13px] text-bad">{error}</p>}
      {note && <p className="text-[13px] text-good">{note}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <div className="flex gap-1">
          {live && (
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={pending}
              onClick={async () => {
                const invited = !!meeting.invited_at;
                const a = await ask({
                  title: "Cancel this meeting?",
                  body: invited ? "The client was invited. Do you want to email them that it's cancelled?" : "The client was never invited, so nobody gets an email.",
                  confirm: invited ? "Cancel and email them" : "Cancel meeting",
                  alt: invited ? "Cancel without emailing" : undefined,
                  dismiss: "Keep the meeting",
                  danger: true,
                });
                if (!a) return;
                const notify = invited && a === "confirm";
                start_(async () => {
                  const r = await cancelMeeting(meeting.id, notify);
                  if (!r.ok) return setError(r.error);
                  setNote(r.message ?? "Cancelled.");
                  router.refresh();
                  setTimeout(onClose, 1500);
                });
              }}
            >
              <Ban /> Cancel meeting
            </Button>
          )}
          {meeting && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={async () => {
                if (!(await ask({ title: "Delete this meeting from the calendar?", body: "It won't email the client.", confirm: "Delete meeting", danger: true }))) return;
                start_(async () => {
                  await deleteMeeting(meeting.id);
                  router.refresh();
                  onClose();
                });
              }}
            >
              <Trash2 /> Delete
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" disabled={pending} onClick={() => submit(false)}>
            {meeting ? "Save" : f.how === "phone" && picked && !picked.email ? "Save appointment" : "Save as draft"}
          </Button>
          <Button type="button" variant="primary" disabled={pending || !picked?.email} title={!picked?.email ? "This client has no email" : undefined} onClick={() => submit(true)}>
            <Send /> {pending ? "Sending…" : meeting?.invited_at && meeting.status !== "cancelled" ? "Save & send update" : "Save & send invite"}
          </Button>
        </div>
      </div>
    </div>
  );
}
