"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Room } from "livekit-client";
import { Check, Copy, FileText, Loader2, MousePointer2, Trash2, Upload, X } from "lucide-react";
import { currentDoc, DOC_ATTRIBUTE, FILE_ACCEPT, fileProblem, parseDoc, type DocState, type RoomFile, type WaitingGuest } from "@/lib/room/core";
import { ask } from "@/components/crm/Dialogs";
import { CallStage, useCall, useRoomChanges, type Ended, type Pass } from "@/components/room/CallStage";
import { DocView, type Point } from "@/components/room/DocView";
import { Preview, type Devices } from "@/components/room/Prejoin";
import { RoomNotice, RoundButton, roomApi } from "@/components/room/ui";
import { useRemotePointer } from "@/components/room/GuestRoom";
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

export function HostRoom({ meetingId, title, client, clientId, guestLink }: { meetingId: string; title: string; client: string; clientId: string; guestLink: string }) {
  const api = `/api/room/host/${meetingId}`;
  const [devices, setDevices] = useState<Devices>({ mic: true, cam: true });
  const [pass, setPass] = useState<Pass | null>(null);
  const [files, setFiles] = useState<RoomFile[]>([]);
  const [over, setOver] = useState<Ended | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const room = useCall(pass, devices, (why) => {
    setPass(null);
    setOver(why);
  });

  const join = async () => {
    setBusy(true);
    setError(null);
    const r = await roomApi<Pass & { files: RoomFile[] }>(api, { op: "join" });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setFiles(r.files);
    setOver(null);
    setPass({ url: r.url, token: r.token });
  };

  if (room) return <HostCall room={room} api={api} meetingId={meetingId} title={title} client={client} guestLink={guestLink} files={files} setFiles={setFiles} />;
  if (over) {
    return (
      <RoomNotice title={OVER[over].title} body={OVER[over].body}>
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
        <CopyLink link={guestLink} />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button type="button" disabled={busy || !!pass} onClick={() => void join()} className="w-full rounded-full bg-white px-5 py-3 text-[15px] font-semibold text-neutral-900 hover:bg-neutral-200 disabled:opacity-50">
          {busy || pass ? "Joining…" : "Join the call"}
        </button>
      </div>
    </RoomNotice>
  );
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

export function HostCall({ room, api, meetingId, title, client, guestLink, files, setFiles }: { room: Room; api: string; meetingId: string; title: string; client: string; guestLink: string; files: RoomFile[]; setFiles: React.Dispatch<React.SetStateAction<RoomFile[]>> }) {
  useRoomChanges(room);
  const { doc, present } = usePresenting(room, meetingId);
  const [panel, setPanel] = useState(false);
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

  const run = async (body: object) => {
    setError(null);
    const r = await roomApi<{ url?: string }>(api, body);
    if (!r.ok) setError(r.error);
    return r;
  };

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
    void room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(p)), { reliable: false, topic: "pointer" }).catch(() => {});
  };

  return (
    <CallStage
      host
      room={room}
      title={title}
      onLeave={() => void leave()}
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
          {error && <p role="alert" className="mb-2 flex items-center justify-between rounded-lg bg-red-950 px-3 py-2 text-[13px] text-red-200">{error}<button type="button" aria-label="Dismiss" onClick={() => setError(null)}><X className="size-4" /></button></p>}
        </div>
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
      controls={<RoundButton label="Documents" aria-expanded={panel} on={panel} onClick={() => setPanel(!panel)}><FileText /></RoundButton>}
      side={
        panel && (
          <aside
            aria-label="Documents"
            className={cn("flex max-h-[45dvh] shrink-0 flex-col gap-3 overflow-y-auto border-white/10 bg-neutral-900 p-4 max-md:border-t md:max-h-none md:w-72 md:rounded-l-xl md:border", over && "outline-2 -outline-offset-4 outline-dashed outline-white/40")}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files[0]); }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Documents</h2>
              <button type="button" aria-label="Close documents" onClick={() => setPanel(false)} className="rounded-full p-1 hover:bg-white/10"><X className="size-4" /></button>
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
