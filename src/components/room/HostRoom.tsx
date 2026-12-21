"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Track, type Room } from "livekit-client";
import { Check, Circle, Copy, Download, FileText, Loader2, MousePointer2, Sparkles, Square, Trash2, Upload, X } from "lucide-react";
import { currentDoc, DOC_ATTRIBUTE, FILE_ACCEPT, fileProblem, isHostIdentity, isRecording, parseDoc, type DocState, type RoomFile, type WaitingGuest } from "@/lib/room/core";
import { ask } from "@/components/crm/Dialogs";
import { CallStage, useCall, useRoomChanges, type Ended, type Pass } from "@/components/room/CallStage";
import { DocView, type Point } from "@/components/room/DocView";
import { Preview, type Devices } from "@/components/room/Prejoin";
import { RoomNotice, RoundButton, roomApi } from "@/components/room/ui";
import { useRemotePointer } from "@/components/room/GuestRoom";
import { roomEars } from "@/components/room/audio";
import { useCoach, type Brief } from "@/components/room/coach";
import { CoachBar, CoachLog } from "@/components/room/CoachPanel";
import { CallRecorder, canRecord } from "@/components/room/recorder";
import { downloadBlob, fileName, folderAllowed, forget, getFolder, saveRecording, useAutoRecord, wholeFile, type LocalRecording } from "@/components/room/recordings-store";
import { cn } from "@/lib/utils";

// Our side of the call: let people in, show documents, end it. The guest's page never loads this file.

const pill = "rounded-full px-4 py-2 text-[13px] font-medium transition-colors disabled:opacity-50";
const OVER: Record<Ended, { title: string; body: string; again: boolean }> = {
  left: { title: "You left the call.", body: "It stays open for anyone still in it. Go back in any time.", again: true },
  ended: { title: "The call has ended.", body: "Mark what happened on the meeting so the next step gets set.", again: true },
  removed: { title: "You were taken out of the call.", body: "You can go back in.", again: true },
  elsewhere: { title: "You opened the room in another window.", body: "The call is running there.", again: true },
  lost: { title: "The call dropped.", body: "Check your internet connection, then rejoin.", again: true },
};

export type Wants = { record: boolean; coach: boolean };
/** A finished recording on its way to our storage. */
type Saving = { rec: LocalRecording; part: number; state: "saving" | "saved" | "failed"; error?: string };

export function HostRoom({ meetingId, title, client, clientId, guestLink }: { meetingId: string; title: string; client: string; clientId: string; guestLink: string }) {
  const api = `/api/room/host/${meetingId}`;
  const [devices, setDevices] = useState<Devices>({ mic: true, cam: true });
  const [pass, setPass] = useState<Pass | null>(null);
  const [files, setFiles] = useState<RoomFile[]>([]);
  const [over, setOver] = useState<Ended | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [record, setRecord] = useAutoRecord();
  const [useAi, setUseAi] = useState(true);
  const [stopped, setStopped] = useState(false); // turned off during this call, so rejoining doesn't start it again
  const wants: Wants = { record: record && !stopped, coach: useAi };
  const [saving, setSaving] = useState<Saving[]>([]);
  // Kept here rather than in the call, because the call's screen is gone the moment it ends and the recording isn't
  const recorder = useRef<CallRecorder | null>(null);

  const [folder, setFolder] = useState<Awaited<ReturnType<typeof getFolder>>>(undefined);
  useEffect(() => {
    getFolder().then(setFolder, () => {});
  }, []);

  const save = useCallback(async (rec: LocalRecording) => {
    const set = (s: Partial<Saving>) => setSaving((all) => all.map((x) => (x.rec.id === rec.id ? { ...x, ...s } : x)));
    setSaving((all) => [{ rec, part: 0, state: "saving" }, ...all.filter((x) => x.rec.id !== rec.id)]);
    const r = await saveRecording(rec, (part) => set({ part }));
    set(r.ok ? { state: "saved", part: 1 } : { state: "failed", error: r.error });
  }, []);
  const stopRecording = useCallback(async (keep = true) => {
    const r = recorder.current;
    if (!r) return;
    recorder.current = null;
    const rec = await r.stop();
    if (keep) return save(rec);
    await forget(rec.id).catch((e) => console.error("recording not cleared", e));
    await roomApi("/api/room/recordings", { op: "delete", id: rec.id });
  }, [save]);

  const room = useCall(
    pass,
    devices,
    (why) => {
      setPass(null);
      setOver(why);
      void stopRecording();
    },
    true,
  );

  useEffect(() => () => void recorder.current?.stop(), []);
  const unsaved = saving.some((s) => s.state === "saving");
  useEffect(() => {
    const on = (e: BeforeUnloadEvent) => {
      if (recorder.current || unsaved) e.preventDefault();
    };
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, [unsaved]);

  const join = async () => {
    setBusy(true);
    setError(null);
    // Asked now because the browser only allows it after a click, and the call may end without one
    if (wants.record && folder) await folderAllowed(folder);
    const r = await roomApi<Pass & { files: RoomFile[]; coach: Brief | null }>(api, { op: "join" });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setFiles(r.files);
    setBrief(r.coach);
    setOver(null);
    setPass({ url: r.url, token: r.token });
  };

  if (room) return <HostCall room={room} api={api} meetingId={meetingId} title={title} client={client} guestLink={guestLink} files={files} setFiles={setFiles} brief={brief} wants={wants} recorderRef={recorder} onStopRecording={(keep) => { setStopped(true); return stopRecording(keep); }} notices={saving.length > 0} saving={<SavingList items={saving} onRetry={save} />} />;
  if (over) {
    return (
      <RoomNotice title={OVER[over].title} body={OVER[over].body}>
        <div className="mt-4"><SavingList items={saving} onRetry={save} /></div>
        {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
        <div className="mt-6 flex gap-2">
          <a href={`/crm/clients/${clientId}`} className={`${pill} bg-white text-neutral-900 hover:bg-neutral-200`}>Back to {client}</a>
          <button type="button" disabled={busy} onClick={() => void join()} className={`${pill} bg-neutral-800 text-white hover:bg-neutral-700`}>Rejoin</button>
        </div>
      </RoomNotice>
    );
  }
  return (
    <RoomNotice title={title} body={`Video room for your call with ${client}. They wait until you let them in.`}>
      <div className="mt-5 space-y-4">
        <Preview value={devices} onChange={setDevices} />
        <div className="space-y-2.5 text-sm text-neutral-200">
          <Want checked={record} onChange={(on) => { setStopped(false); setRecord(on); }} title="Record this call" body={`Starts when they join. Everyone sees a Recording sign. Your choice is kept for next time.${folder ? ` Saves to “${folder.name}” on this computer.` : ""}`} />
          <Want checked={wants.coach} onChange={setUseAi} title="AI coach" body="Listens and suggests what to say. Only you see it." />
        </div>
        <CopyLink link={guestLink} />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button type="button" disabled={busy || !!pass} onClick={() => void join()} className="w-full rounded-full bg-white px-5 py-3 text-[15px] font-semibold text-neutral-900 hover:bg-neutral-200 disabled:opacity-50">
          {busy || pass ? "Joining…" : "Join the call"}
        </button>
      </div>
    </RoomNotice>
  );
}

function Want({ checked, onChange, title, body }: { checked: boolean; onChange: (on: boolean) => void; title: string; body: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-white" />
      <span><span className="font-medium text-white">{title}</span><span className="block text-[13px] text-neutral-400">{body}</span></span>
    </label>
  );
}

function SavingList({ items, onRetry }: { items: Saving[]; onRetry: (r: LocalRecording) => void }) {
  return items.map((s) => (
    <div key={s.rec.id} role="status" className="mb-2 rounded-xl bg-neutral-800 px-4 py-3 text-[13px] text-neutral-200">
      {s.state === "saving" && (
        <>
          <p>Saving the recording… {Math.round(s.part * 100)}%. Keep this page open.</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-700"><div className="h-full rounded-full bg-emerald-400 transition-[width]" style={{ width: `${s.part * 100}%` }} /></div>
        </>
      )}
      {s.state === "saved" && <p>Recording saved. <a href="/crm/meeting-room" target="_blank" rel="noopener" className="font-medium text-white underline underline-offset-2">Find it in Meeting Room</a></p>}
      {s.state === "failed" && (
        <>
          <p role="alert" className="text-red-300">{s.error}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => onRetry(s.rec)} className={`${pill} bg-white text-neutral-900 hover:bg-neutral-200`}>Try again</button>
            <button type="button" onClick={() => void wholeFile(s.rec).then((f) => downloadBlob(f, fileName(s.rec)))} className={`${pill} inline-flex items-center gap-1.5 bg-neutral-700 text-white hover:bg-neutral-600`}><Download className="size-3.5" /> Download it</button>
          </div>
        </>
      )}
    </div>
  ));
}

function CopyLink({ link }: { link: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={`${pill} inline-flex items-center gap-2 bg-neutral-800 text-white hover:bg-neutral-700`} onClick={() => void navigator.clipboard.writeText(link).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); })}>
      {done ? <Check className="size-4" /> : <Copy className="size-4" />} {done ? "Copied" : "Copy the client's link"}
    </button>
  );
}

/**
 * The document on screen, as any host last set it. Our own changes show at once here and go out at most five times
 * a second, always ending on the latest. A refresh mid-call puts our document back up.
 */
function usePresenting(room: Room, meetingId: string) {
  const key = `room-doc:${meetingId}`;
  const [draft, setDraft] = useState<DocState | null>(() => (typeof window === "undefined" ? null : parseDoc(sessionStorage.getItem(key) ?? undefined)));
  const shared = currentDoc([...room.remoteParticipants.values()]);
  const newest = draft && (!shared || draft.at >= shared.at) ? draft : shared;
  const doc = newest?.file ? newest : null;
  const queue = useRef<{ next: DocState | null; timer: ReturnType<typeof setTimeout> | null }>({ next: null, timer: null });

  const send = useCallback(
    (d: DocState) => {
      const q = queue.current;
      q.next = d;
      if (q.timer) return;
      const flush = () => {
        const now = q.next;
        q.next = null;
        q.timer = now ? setTimeout(flush, 200) : null;
        if (now) void room.localParticipant.setAttributes({ [DOC_ATTRIBUTE]: JSON.stringify(now) }).catch((e) => console.error("document didn't sync", e));
      };
      flush();
    },
    [room],
  );

  const first = useRef(draft);
  useEffect(() => {
    if (first.current?.file) send(first.current);
    const q = queue.current;
    return () => {
      if (q.timer) clearTimeout(q.timer);
      q.timer = null;
    };
  }, [send]);

  const present = (change: Partial<DocState>) => {
    const base: DocState = newest ?? { at: 0, file: null, page: 1, zoom: 1, x: 0.5, y: 0.5, free: false };
    // Later than what's showing even if this computer's clock runs behind a colleague's
    const next = { ...base, ...change, at: Math.max(Date.now(), base.at + 1) };
    setDraft(next);
    sessionStorage.setItem(key, JSON.stringify(next));
    send(next);
  };
  return { doc, present };
}

/** Two soft notes, for when someone arrives while we're in another tab. */
function chime() {
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((hz, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const at = ctx.currentTime + i * 0.18;
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.08, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.3);
    });
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    // No sound, then
  }
}

export function HostCall({ room, api, meetingId, title, client, guestLink, files, setFiles, brief, wants, recorderRef, onStopRecording, notices, saving }: { room: Room; api: string; meetingId: string; title: string; client: string; guestLink: string; files: RoomFile[]; setFiles: React.Dispatch<React.SetStateAction<RoomFile[]>>; brief: Brief | null; wants: Wants; recorderRef: React.RefObject<CallRecorder | null>; onStopRecording: (keep: boolean) => Promise<void>; notices: boolean; saving: React.ReactNode }) {
  useRoomChanges(room);
  const { doc, present } = usePresenting(room, meetingId);
  const [panel, setPanel] = useState<"docs" | "log" | null>(null);
  const [bar, setBar] = useState(false);
  const [pointing, setPointing] = useState(false);
  const [waiting, setWaiting] = useState<WaitingGuest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const remotePointer = useRemotePointer(room);
  const picker = useRef<HTMLInputElement>(null);
  const urls = useRef(new Map<string, string>()); // links that came with "show", so opening doesn't ask twice
  const known = useRef(new Set<string>());

  const run = async <T = { url?: string }>(body: object) => {
    setError(null);
    const r = await roomApi<T>(api, body);
    if (!r.ok) setError(r.error);
    return r;
  };

  // Recording and the coach both begin by themselves once the client is in, and only once
  const others = [...room.remoteParticipants.values()];
  const guestHere = others.some((p) => !isHostIdentity(p.identity));
  const [recording, setRecording] = useState<"off" | "starting" | "on" | "stopping">("off");
  const [listening, setListening] = useState(false);
  const ears = useMemo(() => roomEars(room, api), [room, api]);
  const coach = useCoach({ id: meetingId, url: `/api/room/coach/${meetingId}`, ears, brief, on: listening, opens: true });

  const startRecording = async () => {
    if (recorderRef.current || recording !== "off") return;
    if (!canRecord()) return setError("This browser can't record. Use Chrome or Edge.");
    setRecording("starting");
    const r = await run<{ id: string }>({ op: "record" });
    if (!r.ok) return setRecording("off");
    try {
      const made = new CallRecorder(room, { id: r.id, meetingId, title });
      made.onProblem = setError;
      recorderRef.current = made;
      await made.start();
      setRecording("on");
    } catch (e) {
      console.error("recording didn't start", e);
      recorderRef.current = null;
      setRecording("off");
      setError("The recording didn't start. Press Record to try again.");
    }
  };
  const stop = async () => {
    const a = await ask({ title: "Turn off recording?", body: "The call goes on. Save what's recorded so far, or delete it.", confirm: "Stop and save", alt: "Stop and delete", dismiss: "Keep recording" });
    if (!a) return;
    setRecording("stopping");
    const saved = onStopRecording(a === "confirm");
    setRecording("off");
    await saved;
  };
  const began = useRef(false);
  const begin = useRef(() => {});
  useEffect(() => {
    begin.current = () => {
      if (wants.coach && brief) {
        setListening(true);
        setBar(true);
      }
      if (wants.record && !isRecording(others)) void startRecording();
    };
  });
  useEffect(() => {
    if (!guestHere || began.current) return;
    began.current = true;
    begin.current();
  }, [guestHere]);

  // Sharing a window or the whole screen could show the coach to the client; sharing another tab can't
  const [picking, setPicking] = useState(false);
  const [reveal, setReveal] = useState(false);
  const shared = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack.getSettings().displaySurface;
  const sharing = room.localParticipant.isScreenShareEnabled;
  const covered = picking || (sharing && shared !== "browser" && !reveal);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const r = await roomApi<{ waiting: WaitingGuest[] }>(api, { op: "waiting" });
      if (gone) return;
      if (r.ok) {
        if (r.waiting.some((g) => !known.current.has(g.id))) chime();
        r.waiting.forEach((g) => known.current.add(g.id));
        setWaiting(r.waiting);
      }
      timer = setTimeout(check, 3000);
    };
    void check();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [api]);

  const count = waiting.length;
  useEffect(() => {
    const before = document.title;
    if (count) document.title = `(${count}) waiting · ${title}`;
    return () => {
      document.title = before;
    };
  }, [count, title]);

  const show = async (f: Pick<RoomFile, "id" | "name" | "mime">) => {
    setOpening(f.id);
    const r = await run({ op: "show", file: f.id });
    setOpening(null);
    if (!r.ok || !r.url) return;
    urls.current.set(f.id, r.url);
    present({ file: { id: f.id, name: f.name, mime: f.mime }, page: 1, zoom: 1, x: 0.5, y: 0.5, free: false });
    // After, not before: the document already covers a shared screen, so nobody waits for the share to stop
    if (room.localParticipant.isScreenShareEnabled) void room.localParticipant.setScreenShareEnabled(false).catch(() => {});
  };

  const upload = async (file: File | undefined) => {
    if (!file || uploading) return;
    const problem = fileProblem(file);
    if (problem) return setError(problem);
    setUploading(true);
    setError(null);
    try {
      const start = await roomApi<{ path: string; signedUrl: string }>(api, { op: "upload", type: file.type, size: file.size });
      if (!start.ok) return setError(start.error);
      const put = await fetch(start.signedUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) return setError("The upload didn't finish. Try again.");
      const done = await roomApi<{ file: RoomFile }>(api, { op: "uploaded", path: start.path, name: file.name });
      if (!done.ok) return setError(done.error);
      setFiles((all) => [done.file, ...all]);
    } catch {
      setError("The upload didn't finish. Check your internet and try again.");
    } finally {
      setUploading(false);
    }
  };

  const remove = async (f: RoomFile) => {
    if (!(await ask({ title: `Delete ${f.name}?`, body: `It comes off ${client}'s record and can't be brought back.`, confirm: "Delete", danger: true }))) return;
    if (doc?.file?.id === f.id) present({ file: null });
    if ((await run({ op: "delete", file: f.id })).ok) setFiles((all) => all.filter((x) => x.id !== f.id));
  };

  const leave = async () => {
    const a = await ask({ title: "Leave the call?", body: "End it for everyone, or leave it open for the others.", confirm: "End for everyone", alt: "Just leave", dismiss: "Stay", danger: true });
    if (!a) return;
    if (a === "alt") return void room.disconnect();
    sessionStorage.removeItem(`room-doc:${meetingId}`);
    await run({ op: "end" });
  };

  const lastPoint = useRef(0);
  const point = (p: Point) => {
    if (Date.now() - lastPoint.current < 50) return;
    lastPoint.current = Date.now();
    recorderRef.current?.pointAt(p);
    void room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(p)), { reliable: false, topic: "pointer" }).catch(() => {});
  };

  return (
    <CallStage
      host
      room={room}
      title={title}
      onLeave={() => void leave()}
      onPickScreen={(p) => { setPicking(p); if (p) setReveal(false); }}
      onRemove={async (identity, name) => {
        if (await ask({ title: `Remove ${name} from the call?`, body: "They can only come back if you let them in again.", confirm: "Remove", danger: true })) await run({ op: "remove", identity });
      }}
      alone={
        <div className="space-y-3">
          <p>Nobody else is here yet. {client} joins from the link in their invite.</p>
          <CopyLink link={guestLink} />
        </div>
      }
      top={
        <div aria-live="polite" className="space-y-2 px-3">
          {waiting.map((g) => (
            <div key={g.id} className="mb-2 flex flex-wrap items-center gap-3 rounded-xl bg-white px-4 py-2.5 text-sm text-neutral-900">
              <span className="min-w-0 flex-1 truncate"><strong>{g.name}</strong> is waiting to join</span>
              <button type="button" className={`${pill} text-neutral-600 hover:bg-neutral-100`} onClick={() => { setWaiting((w) => w.filter((x) => x.id !== g.id)); void run({ op: "deny", guest: g.id }); }}>Don&apos;t let in</button>
              <button type="button" className={`${pill} bg-neutral-900 text-white hover:bg-neutral-700`} onClick={() => { setWaiting((w) => w.filter((x) => x.id !== g.id)); void run({ op: "admit", guest: g.id }); }}>Let in</button>
            </div>
          ))}
          {saving}
          {error && <p role="alert" className="mb-2 flex items-center justify-between rounded-lg bg-red-950 px-3 py-2 text-[13px] text-red-200">{error}<button type="button" aria-label="Dismiss" onClick={() => setError(null)}><X className="size-4" /></button></p>}
        </div>
      }
      recordingControl={recording === "on" && <button type="button" onClick={() => void stop()} className="rounded-full bg-neutral-800 px-3 py-1.5 text-[13px] font-medium hover:bg-neutral-700">Turn off</button>}
      overlay={
        bar && brief && (
          // Over the title bar, as close to the camera as the page goes, unless a message needs that space
          <div className="pointer-events-none relative z-20 h-0">
            <div className={cn("absolute inset-x-3 flex", waiting.length || error || notices ? "top-0" : "top-0 lg:-top-11")}>
              <CoachBar coach={coach} client={client} on={listening} setOn={setListening} log={panel === "log"} setLog={(open) => setPanel(open ? "log" : null)} onClose={() => setBar(false)} covered={covered} onReveal={() => setReveal(true)} />
            </div>
          </div>
        )
      }
      showing={
        doc?.file && (
          <DocView
            key={doc.file.id}
            file={doc.file}
            view={doc}
            onView={(v) => present(v)}
            pointing={pointing}
            onPoint={point}
            pointer={remotePointer}
            getUrl={async (id) => {
              const had = urls.current.get(id);
              urls.current.delete(id);
              if (had) return had;
              const r = await roomApi<{ url: string }>(api, { op: "open", file: id });
              return r.ok ? r.url : null;
            }}
          >
            <button type="button" aria-pressed={pointing} onClick={() => setPointing(!pointing)} className={cn(pill, "ml-1 inline-flex items-center gap-1.5", pointing ? "bg-white text-neutral-900" : "text-white hover:bg-white/10")}><MousePointer2 className="size-3.5" /> Pointer</button>
            <button type="button" aria-pressed={doc.free} onClick={() => present({ free: !doc.free })} className={cn(pill, doc.free ? "bg-white text-neutral-900" : "text-white hover:bg-white/10")}>Let them browse</button>
            <button type="button" onClick={() => { setPointing(false); present({ file: null }); }} className={`${pill} text-white hover:bg-white/10`}>Stop showing</button>
          </DocView>
        )
      }
      controls={
        <>
          <RoundButton label="Documents" aria-expanded={panel === "docs"} on={panel === "docs"} onClick={() => setPanel(panel === "docs" ? null : "docs")}><FileText /></RoundButton>
          {brief && <RoundButton label={bar ? "Hide the coach" : "Show the coach"} aria-expanded={bar} on={bar} onClick={() => setBar(!bar)}><Sparkles /></RoundButton>}
          <RoundButton label={recording === "on" ? "Stop recording" : recording === "off" ? "Record" : "One moment…"} on={recording === "on"} disabled={recording === "starting" || recording === "stopping" || (recording === "off" && isRecording(others))} onClick={() => void (recording === "on" ? stop() : startRecording())}>{recording === "on" ? <Square className="fill-red-600 text-red-600" /> : <Circle className="fill-red-500 text-red-500" />}</RoundButton>
        </>
      }
      side={
        panel === "log" && brief && !covered ? (
          <CoachLog coach={coach} onClose={() => setPanel(null)} />
        ) : panel === "docs" && (
          <aside
            aria-label="Documents"
            className={cn("flex max-h-[45dvh] shrink-0 flex-col gap-3 overflow-y-auto border-white/10 bg-neutral-900 p-4 max-md:border-t md:max-h-none md:w-72 md:rounded-l-xl md:border", over && "outline-2 -outline-offset-4 outline-dashed outline-white/40")}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files[0]); }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Documents</h2>
              <button type="button" aria-label="Close documents" onClick={() => setPanel(null)} className="rounded-full p-1 hover:bg-white/10"><X className="size-4" /></button>
            </div>
            <input ref={picker} type="file" accept={FILE_ACCEPT} className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" disabled={uploading} onClick={() => picker.current?.click()} className={`${pill} inline-flex items-center justify-center gap-2 bg-white text-neutral-900 hover:bg-neutral-200`}>
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {uploading ? "Uploading…" : "Upload a document"}
            </button>
            <p className="text-[12px] leading-relaxed text-neutral-400">PDF or image, up to 40 MB. {client} sees nothing until you press Show.</p>
            <ul className="space-y-1">
              {files.map((f) => {
                const on = doc?.file?.id === f.id;
                return (
                  <li key={f.id} className="flex items-center gap-1 rounded-lg py-1.5 pl-2 pr-1 hover:bg-white/5">
                    <span className="min-w-0 flex-1 truncate text-[13px]" title={f.name}>{f.name}</span>
                    <button type="button" disabled={!!opening} onClick={() => (on ? present({ file: null }) : void show(f))} className={cn("rounded-full px-3 py-1 text-[12px] font-medium", on ? "bg-emerald-400 text-neutral-900" : "bg-neutral-700 hover:bg-neutral-600")}>{on ? "Showing" : opening === f.id ? "Opening…" : "Show"}</button>
                    <button type="button" aria-label={`Delete ${f.name}`} onClick={() => void remove(f)} className="rounded-full p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white"><Trash2 className="size-3.5" /></button>
                  </li>
                );
              })}
            </ul>
          </aside>
        )
      }
    />
  );
}
