"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { CalendarPlus, Check, Copy, Download, Folder, Play, Trash2, Video } from "lucide-react";
import { saveCoachPlan } from "@/app/crm/meeting-room/actions";
import { saveMeeting } from "@/app/admin/crm/actions";
import { ask } from "@/components/crm/Dialogs";
import { MeetingForm } from "@/components/admin/crm/MeetingForm";
import { MeetingBadge, Modal } from "@/components/admin/crm/shared";
import { Button, EmptyState, inputClass, Label, Panel, PanelHeader, Switch } from "@/components/dashboard/ui";
import { canUseFolder, chooseFolder, downloadBlob, fileName, findInFolder, forget, forgetFolder, getFolder, leftovers, saveRecording, useAutoRecord, wholeFile, type LocalRecording } from "@/components/room/recordings-store";
import { ScriptUpload, type ScriptView } from "@/components/crm/ScriptUpload";
import { roomApi } from "@/components/room/ui";
import { clientLabel, type CalendarMeeting, type ClientRef, type CrmSettings } from "@/lib/crm/types";
import { clock, COACH_PLAN_MIGRATION, DEFAULT_PLAN, MAX_PLAN, type Recording } from "@/lib/room/core";

const link = "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-fg-muted hover:bg-white/10 hover:text-fg disabled:opacity-50";

export function MeetingRoomView({ ready, meetings, clients, settings, recordings, plan, script, appUrl, now }: { ready: boolean; meetings: CalendarMeeting[]; clients: ClientRef[]; settings: CrmSettings; recordings: Recording[]; plan: { plan: string; custom: boolean; ready: boolean }; script: ScriptView; appUrl: string; now: number }) {
  const [dialog, setDialog] = useState<"now" | "later" | null>(null);
  const close = useCallback(() => setDialog(null), []);
  if (!ready) {
    return (
      <Panel>
        <EmptyState title="The video room isn't connected yet">Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET in Vercel, then redeploy.</EmptyState>
      </Panel>
    );
  }
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" onClick={() => setDialog("now")}><Video className="size-4" /> Start a call now</Button>
        <Button variant="secondary" onClick={() => setDialog("later")}><CalendarPlus className="size-4" /> Schedule a call</Button>
      </div>
      <Leftovers />
      <Panel>
        <PanelHeader title="Coming up" />
        {meetings.length ? (
          <ul className="divide-y divide-line">
            {meetings.map((m) => <Upcoming key={m.id} m={m} tz={settings.timezone} now={now} />)}
          </ul>
        ) : (
          <EmptyState title="No calls coming up">Start one now, or schedule one and the client gets the link in their invite.</EmptyState>
        )}
      </Panel>
      <Panel>
        <PanelHeader title="Your script" description="Upload it and the coach follows its plan during the call, with a stronger version of each line, built on what the client just said." />
        <div className="p-5">
          <ScriptUpload use="video" saved={script} home canEdit />
          <p className="mt-3 text-[13px] text-fg-muted">This one is for video calls. The script for phone calls is in <Link href="/crm/settings#call-script" className="underline underline-offset-2 hover:text-fg">Settings</Link>.</p>
        </div>
      </Panel>
      <CoachPlan saved={plan} />
      <Panel>
        <PanelHeader title="Recordings" />
        <AutoRecord />
        <WhereSaved />
        {recordings.length ? (
          <ul className="divide-y divide-line">
            {recordings.map((r) => <Saved key={r.id} r={r} tz={settings.timezone} />)}
          </ul>
        ) : (
          <EmptyState title="No recordings yet">When a call is recorded, it shows up here once the call ends.</EmptyState>
        )}
      </Panel>
      <Modal open={dialog === "now"} onClose={close} title="Start a call now">
        <StartNow clients={clients} settings={settings} onClose={close} />
      </Modal>
      <MeetingForm open={dialog === "later"} onClose={close} settings={settings} zoom={false} room defaultRoom clients={clients} appUrl={appUrl} />
    </>
  );
}

function AutoRecord() {
  const [on, set] = useAutoRecord();
  return (
    <div className="flex items-center gap-4 border-b border-line px-5 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">Record calls automatically</p>
        <p className="text-[13px] text-fg-muted">{on ? "Starts when the client joins. You can turn it off during a call." : "Off. Press Record during a call when you want one."} Applies to this browser.</p>
      </div>
      <Switch label="Record calls automatically" checked={on} onChange={set} />
    </div>
  );
}

/** How the coach should run the call: the order, the questions to ask, what to bring up when. */
function CoachPlan({ saved }: { saved: { plan: string; custom: boolean; ready: boolean } }) {
  const [text, setText] = useState(saved.plan);
  const [kept, setKept] = useState(saved.plan);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await saveCoachPlan(text);
      if (!r.ok) return setNote({ ok: false, text: r.error });
      const now = text.trim() || DEFAULT_PLAN;
      setText(now);
      setKept(now);
      setNote({ ok: true, text: "Saved. The coach follows it from the next call you join." });
    });
  return (
    <Panel>
      <PanelHeader title="How the coach runs your calls" description="The coach follows this from top to bottom: what to ask first, and when to bring up what you do. Write it the way you'd explain it to a colleague." />
      <div className="space-y-3 p-5">
        {!saved.ready && <p className="text-[13px] text-bad">Run migration {COACH_PLAN_MIGRATION} to save changes. Until then the coach uses the plan below.</p>}
        <Label htmlFor="coach-plan">The plan</Label>
        <textarea id="coach-plan" rows={16} maxLength={MAX_PLAN} value={text} onChange={(e) => { setText(e.target.value); setNote(null); }} className={`${inputClass} h-auto py-3 leading-relaxed`} />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={pending || !saved.ready || text.trim() === kept.trim()} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
          {text.trim() !== DEFAULT_PLAN && <Button variant="ghost" disabled={pending} onClick={() => { setText(DEFAULT_PLAN); setNote(null); }}>Go back to the built-in plan</Button>}
          {note && <p role={note.ok ? "status" : "alert"} className={`text-[13px] ${note.ok ? "text-good" : "text-bad"}`}>{note.text}</p>}
        </div>
      </div>
    </Panel>
  );
}

/** Where this browser puts its recordings: uploaded to the CRM, or a folder on this computer. */
function WhereSaved() {
  const [state, setState] = useState<{ can: boolean; folder: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getFolder().then((f) => setState({ can: canUseFolder(), folder: f?.name ?? null }), () => {});
  }, []);
  if (!state) return null;
  const choose = async () => {
    setError(null);
    try {
      const f = await chooseFolder();
      if (f) setState({ can: true, folder: f.name });
    } catch (e) {
      console.error("folder not chosen", e);
      setError("That folder can't be used. Choose another one.");
    }
  };
  const upload = async () => {
    await forgetFolder();
    setState({ ...state, folder: null });
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-3.5">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium">{state.folder ? `New recordings save to “${state.folder}” on this computer` : "New recordings upload to the CRM"}</p>
        <p className="text-[13px] text-fg-muted">
          {state.folder ? "Only this computer can play them. Back the folder up, or use one that syncs." : state.can ? "Or keep the videos in a folder on this computer and upload nothing." : "To keep them on this computer instead, open this page in Chrome or Edge."}
        </p>
        {error && <p role="alert" className="mt-1 text-[13px] text-bad">{error}</p>}
      </div>
      {state.can && <Button size="sm" onClick={() => void choose()}><Folder className="size-4" /> {state.folder ? "Change folder" : "Save to this computer"}</Button>}
      {state.folder && <Button size="sm" variant="ghost" onClick={() => void upload()}>Upload instead</Button>}
    </div>
  );
}

function CopyButton({ text, children }: { text: string; children: React.ReactNode }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={link} onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); })}>
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {done ? "Copied" : children}
    </button>
  );
}

function Upcoming({ m, tz, now }: { m: CalendarMeeting; tz: string; now: number }) {
  const at = DateTime.fromISO(m.starts_at).setZone(tz);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-sm font-medium">{m.title}</p>
        <p className="text-[13px] text-fg-muted">{clientLabel(m.client)} · {at.toFormat("ccc, LLL d 'at' h:mm a ZZZZ")}</p>
      </div>
      <MeetingBadge meeting={m} timezone={tz} now={now} />
      <CopyButton text={m.meeting_url!}>Copy client&apos;s link</CopyButton>
      <a href={`/room/${m.id}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[13px] font-semibold text-brand-fg hover:opacity-90"><Video className="size-3.5" /> Open room</a>
    </li>
  );
}

/** A meeting that starts this minute. The client isn't emailed: we send them the link ourselves. */
function StartNow({ clients, settings, onClose }: { clients: ClientRef[]; settings: CrmSettings; onClose: () => void }) {
  const router = useRouter();
  const [clientId, setClientId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ id: string } | null>(null);
  const [pending, start] = useTransition();
  const client = clients.find((c) => c.id === clientId);
  if (made) {
    return (
      <div className="space-y-4 p-5">
        <p className="text-sm">The room for <strong>{client && clientLabel(client)}</strong> is ready. Open it, then copy the client&apos;s link from there and send it to them.</p>
        <a href={`/room/${made.id}`} target="_blank" rel="noopener" onClick={onClose} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-fg hover:opacity-90"><Video className="size-4" /> Open the room</a>
      </div>
    );
  }
  return (
    <form
      className="space-y-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const at = DateTime.now().setZone(settings.timezone);
          const r = await saveMeeting({ clientId, title: `Call with ${client ? clientLabel(client) : "client"}`, date: at.toFormat("yyyy-MM-dd"), time: at.toFormat("HH:mm"), minutes: settings.default_minutes, timezone: settings.timezone, room: true, send: false });
          if (!r.ok) return setError(r.error);
          setMade({ id: r.id });
          router.refresh();
        });
      }}
    >
      <div>
        <Label htmlFor="now-client">Who&apos;s it with?</Label>
        <select id="now-client" required className={inputClass} value={clientId} onChange={(e) => setClientId(e.target.value)}>
          <option value="">Pick a client</option>
          {clients.map((c) => <option key={c.id} value={c.id}>{clientLabel(c)}</option>)}
        </select>
        <p className="mt-2 text-[13px] text-fg-muted">Not on the list? Add them in Clients first. They won&apos;t be emailed; you send them the link.</p>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <Button variant="primary" type="submit" disabled={pending || !clientId}>{pending ? "Getting the room ready…" : "Create the room"}</Button>
    </form>
  );
}

function Saved({ r, tz }: { r: Recording; tz: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ watch: string; download: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const at = DateTime.fromISO(r.created_at).setZone(tz);
  const load = async () => {
    setBusy(true);
    setError(null);
    if (r.local) {
      const found = await findInFolder(r.id).catch(() => ({ ok: false as const, error: "Couldn't open the folder on this computer." }));
      setBusy(false);
      if (found.ok) return { watch: URL.createObjectURL(found.file), download: "" };
      return setError(found.error);
    }
    const got = await roomApi<{ watch: string; download: string }>("/api/room/recordings", { op: "open", id: r.id, name: `${r.title} ${at.toISODate()}` });
    setBusy(false);
    if (got.ok) return got;
    setError(got.error);
  };
  const remove = async () => {
    if (!(await ask({ title: "Delete this recording?", body: `${r.title}, ${at.toFormat("LLL d")}. ${r.local ? "This takes it off the list. The video file stays in your folder." : "It can't be brought back."}`, confirm: "Delete", danger: true }))) return;
    setBusy(true);
    const gone = await roomApi("/api/room/recordings", { op: "delete", id: r.id });
    setBusy(false);
    if (!gone.ok) return setError(gone.error);
    router.refresh();
  };
  return (
    <li className="px-5 py-3.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <p className="truncate text-sm font-medium">{r.title}</p>
          <p className="text-[13px] text-fg-muted">{r.client} · {at.toFormat("LLL d, h:mm a")} · {clock(r.seconds)} · {Math.max(1, Math.round(r.size_bytes / 1e6))} MB{r.local && " · On the computer that recorded it"}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${r.share === "yes" ? "bg-good/15 text-good" : "bg-white/10 text-fg-muted"}`} title={r.share === "yes" ? "Everyone on the call ticked the box to let you share it" : "Not everyone on the call ticked the box to let you share it. Ask them before posting it."}>
          {r.share === "yes" ? "OK to share" : "Ask before sharing"}
        </span>
        <button type="button" className={link} disabled={busy} onClick={async () => setOpen(open ? null : ((await load()) ?? null))}><Play className="size-3.5" /> {open ? "Close" : "Watch"}</button>
        {!r.local && <button type="button" className={link} disabled={busy} onClick={async () => { const got = open ?? (await load()); if (got) location.assign(got.download); }}><Download className="size-3.5" /> Download</button>}
        <button type="button" className={link} disabled={busy} aria-label="Delete this recording" onClick={() => void remove()}><Trash2 className="size-3.5" /></button>
      </div>
      {error && <p role="alert" className="mt-2 text-[13px] text-bad">{error}</p>}
      {open && <video src={open.watch} crossOrigin="anonymous" controls autoPlay playsInline className="mt-3 aspect-video w-full max-w-3xl rounded-xl bg-black" />}
    </li>
  );
}

/** Recordings still in this browser because the page closed or the upload failed. */
function Leftovers() {
  const router = useRouter();
  const [items, setItems] = useState<LocalRecording[]>([]);
  const [part, setPart] = useState<Record<string, number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    leftovers().then(setItems, () => {});
  }, []);
  if (!items.length) return null;
  const drop = (id: string) => setItems((all) => all.filter((x) => x.id !== id));
  const save = async (r: LocalRecording) => {
    setErrors((e) => ({ ...e, [r.id]: "" }));
    setPart((p) => ({ ...p, [r.id]: 0 }));
    const done = await saveRecording(r, (n) => setPart((p) => ({ ...p, [r.id]: n })));
    setPart((p) => Object.fromEntries(Object.entries(p).filter(([id]) => id !== r.id)));
    if (!done.ok) return setErrors((e) => ({ ...e, [r.id]: done.error }));
    drop(r.id);
    router.refresh();
  };
  return (
    <Panel>
      <PanelHeader title="Not saved yet" description="These recordings are only in this browser. Save them, or they're lost if its data is cleared." />
      <ul className="divide-y divide-line">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5">
            <div className="min-w-0 flex-1 basis-56">
              <p className="truncate text-sm font-medium">{r.title}</p>
              <p className="text-[13px] text-fg-muted">{DateTime.fromMillis(r.startedAt).toFormat("LLL d, h:mm a")} · {clock(r.seconds)}</p>
              {errors[r.id] && <p role="alert" className="mt-1 text-[13px] text-bad">{errors[r.id]}</p>}
            </div>
            {r.id in part ? (
              <span role="status" className="text-[13px] text-fg-muted">Saving… {Math.round(part[r.id] * 100)}%</span>
            ) : (
              <>
                <Button variant="primary" onClick={() => void save(r)}>Save it</Button>
                <button type="button" className={link} onClick={() => void wholeFile(r).then((f) => downloadBlob(f, fileName(r)))}><Download className="size-3.5" /> Download</button>
                <button type="button" aria-label="Discard this recording" className={link} onClick={async () => { if (await ask({ title: "Discard this recording?", body: "It can't be brought back.", confirm: "Discard", danger: true })) { await forget(r.id); drop(r.id); } }}><Trash2 className="size-3.5" /></button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
