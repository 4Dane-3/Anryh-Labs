"use client";

import { useEffect, useRef, useState } from "react";
import { RoomEvent, type Room } from "livekit-client";
import { Loader2 } from "lucide-react";
import { CONSENT_TEXT, currentDoc, isHostIdentity, shareText } from "@/lib/room/core";
import { CallStage, useCall, useRoomChanges, type Ended, type Pass } from "@/components/room/CallStage";
import { DocView, type Point, type View } from "@/components/room/DocView";
import { Preview, type Devices } from "@/components/room/Prejoin";
import { RoomNotice, roomApi } from "@/components/room/ui";

// The client's side: name and notice, a wait until we let them in, then the call. White and slate until the call,
// like the other pages clients see.

const API = "/api/room/guest";
const button = "w-full rounded-full bg-slate-900 px-5 py-3.5 text-[15px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50";

const OVER: Record<Ended | "denied", { title: string; body: string; again: string | null }> = {
  left: { title: "You left the call.", body: "Left by accident? You can go straight back in.", again: "Rejoin" },
  ended: { title: "The call has ended.", body: "Thanks for your time. You can close this page.", again: null },
  removed: { title: "You're no longer in the call.", body: "If that's a mistake, reply to your invite email.", again: null },
  elsewhere: { title: "You joined from another window.", body: "The call is running there. You can close this page.", again: null },
  lost: { title: "The call dropped.", body: "Check your internet connection, then rejoin.", again: "Rejoin" },
  denied: { title: "You weren't let in.", body: "If you were expected, ask again or reply to your invite email.", again: "Ask again" },
};

export function GuestRoom({ token, title, when, from, name: knownName }: { token: string; title: string; when: string; from: string; name: string }) {
  const [name, setName] = useState(knownName);
  const [devices, setDevices] = useState<Devices>({ mic: true, cam: true });
  const [guest, setGuest] = useState<string | null>(null);
  const [pass, setPass] = useState<Pass | null>(null);
  const [over, setOver] = useState<Ended | "denied" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState(false);
  const saved = `room-guest:${token}`;

  const room = useCall(pass, devices, (why) => {
    setPass(null);
    setOver(why);
  });

  // Waiting: check every 3 seconds whether we've been let in. Also how a rejoin gets a fresh way in.
  useEffect(() => {
    if (!guest || pass || over) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const r = await roomApi<{ status: string } & Partial<Pass>>(API, { op: "status", token, guest });
      if (gone) return;
      if (r.ok && r.status === "admitted" && r.url && r.token) {
        setError(null);
        return setPass({ url: r.url, token: r.token });
      }
      if (r.ok && r.status !== "waiting") return setOver(r.status === "denied" ? "denied" : r.status === "removed" ? "removed" : "ended");
      if (!r.ok && r.status !== 0 && r.status < 500) {
        setGuest(null);
        return setError(r.error);
      }
      setError(r.ok ? null : r.error);
      timer = setTimeout(check, 3000);
    };
    void check();
    // Browsers slow a hidden page's timers right down, so look again the moment they come back to it
    const back = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      void check();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [guest, pass, over, token]);

  const knock = async () => {
    setBusy(true);
    setError(null);
    // Refreshed the page mid-call? Their place is still theirs, so they don't have to wait again
    const before = sessionStorage.getItem(saved);
    if (before) {
      const r = await roomApi<{ status: string }>(API, { op: "status", token, guest: before });
      if (r.ok && r.status === "admitted") {
        setBusy(false);
        return setGuest(before);
      }
    }
    const r = await roomApi<{ guest: string }>(API, { op: "knock", token, name, agreed: true, share });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    sessionStorage.setItem(saved, r.guest);
    setGuest(r.guest);
  };

  if (room && guest) return <GuestCall room={room} title={title} from={from} token={token} guest={guest} />;
  if (over) {
    const o = OVER[over];
    return (
      <RoomNotice light title={o.title} body={o.body}>
        {o.again && (
          <button type="button" className={`${button} mt-6`} onClick={() => { if (over === "denied") setGuest(null); setOver(null); }}>
            {o.again}
          </button>
        )}
      </RoomNotice>
    );
  }
  return (
    <main className="min-h-dvh bg-slate-50 px-4 py-8 text-slate-900 [color-scheme:light] sm:py-14">
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
        <p className="text-sm font-medium text-slate-500">{from}</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">{title}</h1>
        <p className="mt-1 text-[15px] text-slate-600">{when}</p>
        {guest ? (
          <div role="status" className="mt-8 flex flex-col items-center gap-3 py-6 text-center">
            <Loader2 className="size-6 animate-spin text-slate-400" />
            <p className="text-[17px] font-semibold">{pass ? "Joining…" : `Waiting for ${from} to let you in`}</p>
            <p className="text-sm text-slate-500">{error ?? "Keep this page open. It joins by itself."}</p>
          </div>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void knock(); }}>
            <Preview value={devices} onChange={setDevices} />
            <div>
              <label htmlFor="g-name" className="text-sm font-medium text-slate-700">Your name</label>
              <input id="g-name" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10" />
            </div>
            <p className="rounded-lg bg-slate-100 px-3 py-2.5 text-[13px] leading-relaxed text-slate-700">{CONSENT_TEXT}</p>
            <label className="flex items-start gap-2.5 text-[13px] leading-relaxed text-slate-700">
              <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-slate-900" />
              {shareText(from)}
            </label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button type="submit" className={button} disabled={busy || !name.trim()}>{busy ? "Joining…" : "Agree and join"}</button>
          </form>
        )}
      </div>
    </main>
  );
}

export function GuestCall({ room, title, from, token, guest }: { room: Room; title: string; from: string; token: string; guest: string }) {
  useRoomChanges(room);
  const doc = currentDoc([...room.remoteParticipants.values()]);
  // While the host lets them browse, their own place in this document; null = following along
  const [own, setOwn] = useState<(View & { file: string }) | null>(null);
  const mine = doc?.free && own?.file === doc.file?.id ? own : null;
  const pointer = useRemotePointer(room);
  return (
    <CallStage
      room={room}
      title={title}
      alone={`${from} will be right with you.`}
      onLeave={() => void room.disconnect()}
      showing={
        doc?.file && (
          <DocView
            key={doc.file.id}
            file={doc.file}
            view={mine ?? doc}
            onView={doc.free ? (v) => setOwn({ ...v, file: doc.file!.id }) : undefined}
            pointer={mine ? null : pointer}
            getUrl={async (file) => {
              const r = await roomApi<{ url: string }>(API, { op: "file", token, guest, file });
              return r.ok ? r.url : null;
            }}
          >
            {mine && <button type="button" className="ml-2 rounded-full bg-white px-3 py-1.5 font-medium text-neutral-900" onClick={() => setOwn(null)}>Follow {from}</button>}
          </DocView>
        )
      }
    />
  );
}

/** The presenter's pointer, gone 2 seconds after it last moved. */
export function useRemotePointer(room: Room) {
  const [point, setPoint] = useState<Point | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const on = (data: Uint8Array, p?: { identity: string }, _kind?: unknown, topic?: string) => {
      if (topic !== "pointer" || !p || !isHostIdentity(p.identity)) return;
      try {
        const { x, y } = JSON.parse(new TextDecoder().decode(data));
        if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
        setPoint({ x, y });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setPoint(null), 2000);
      } catch {
        // Not a pointer
      }
    };
    room.on(RoomEvent.DataReceived, on);
    return () => {
      room.off(RoomEvent.DataReceived, on);
      clearTimeout(timer.current);
    };
  }, [room]);
  return point;
}
