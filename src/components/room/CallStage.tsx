"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { ConnectionState, DisconnectReason, Room, RoomEvent, Track, type Participant } from "livekit-client";
import { Mic, MicOff, MonitorUp, MonitorX, PhoneOff, Video, VideoOff } from "lucide-react";
import { isHostIdentity, isRecording } from "@/lib/room/core";
import type { Devices } from "@/components/room/Prejoin";
import { RoundButton } from "@/components/room/ui";
import { cn } from "@/lib/utils";

// The call itself: everyone's video, whatever is being shown (a document, or a screen), and the controls.
// Used by both sides; what only the host can do is passed in.

export type Pass = { url: string; token: string };
export type Ended = "left" | "ended" | "removed" | "elsewhere" | "lost";

const reasons: Partial<Record<DisconnectReason, Ended>> = {
  [DisconnectReason.CLIENT_INITIATED]: "left",
  [DisconnectReason.ROOM_DELETED]: "ended",
  [DisconnectReason.ROOM_CLOSED]: "ended",
  [DisconnectReason.PARTICIPANT_REMOVED]: "removed",
  [DisconnectReason.DUPLICATE_IDENTITY]: "elsewhere",
};

/** Connects to the room, and leaves it when the page goes away. */
export function useCall(pass: Pass | null, devices: Devices, onEnd: (why: Ended) => void, host = false) {
  const [room, setRoom] = useState<Room | null>(null);
  const latest = useRef({ devices, onEnd });
  useEffect(() => {
    latest.current = { devices, onEnd };
  });
  useEffect(() => {
    if (!pass) return;
    let gone = false;
    // Our side may be recording, so video keeps coming while we're in another tab
    const r = new Room({ adaptiveStream: host ? { pauseVideoInBackground: false } : true, dynacast: true });
    r.on(RoomEvent.Disconnected, (why) => {
      if (gone) return;
      setRoom(null);
      latest.current.onEnd((why !== undefined && reasons[why]) || "lost");
    });
    void (async () => {
      await Promise.resolve(); // React's dev double-run cleans up first, so only one of the two connects
      if (gone) return;
      try {
        await r.connect(pass.url, pass.token);
      } catch (e) {
        console.error("couldn't connect to the call", e);
        if (!gone) latest.current.onEnd("lost");
        return;
      }
      if (gone) return void r.disconnect();
      setRoom(r);
      // Joining still works with no mic or camera; the buttons show they're off
      const { mic, cam } = latest.current.devices;
      if (mic) await r.localParticipant.setMicrophoneEnabled(true).catch(() => {});
      if (cam && !gone) await r.localParticipant.setCameraEnabled(true).catch(() => {});
    })();
    return () => {
      gone = true;
      void r.disconnect();
      setRoom(null);
    };
  }, [pass, host]);
  return room;
}

const EVENTS = [
  RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ActiveSpeakersChanged, RoomEvent.ParticipantAttributesChanged, RoomEvent.ConnectionStateChanged, RoomEvent.AudioPlaybackStatusChanged,
] as const;

/** Redraws when anything about the people in the call changes. */
export function useRoomChanges(room: Room) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    EVENTS.forEach((e) => room.on(e, bump));
    bump(); // anything that changed before we were listening
    return () => EVENTS.forEach((e) => void room.off(e, bump));
  }, [room]);
}

function Media({ track, audio = false, mirror = false, fit = "cover" }: { track: Track; audio?: boolean; mirror?: boolean; fit?: "cover" | "contain" }) {
  const ref = useRef<HTMLMediaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => void track.detach(el);
  }, [track]);
  if (audio) return <audio ref={ref as React.RefObject<HTMLAudioElement>} autoPlay />;
  return <video ref={ref as React.RefObject<HTMLVideoElement>} autoPlay playsInline muted className={cn("size-full", fit === "cover" ? "object-cover" : "object-contain", mirror && "-scale-x-100")} />;
}

const trackOf = (p: Participant, source: Track.Source) => {
  const pub = p.getTrackPublication(source);
  return pub && !pub.isMuted ? pub.track : undefined;
};

function Tile({ p, me, onRemove }: { p: Participant; me: boolean; onRemove?: () => void }) {
  const cam = trackOf(p, Track.Source.Camera);
  const name = p.name || "Guest";
  return (
    <div className={cn("group relative size-full overflow-hidden rounded-xl bg-neutral-800 ring-2 ring-transparent transition-shadow", p.isSpeaking && "ring-emerald-400")}>
      {cam ? (
        <Media track={cam} mirror={me} />
      ) : (
        <div className="flex size-full items-center justify-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-neutral-700 text-2xl font-semibold text-white">{name.slice(0, 1).toUpperCase()}</span>
        </div>
      )}
      <span className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[12px] text-white">
        {!p.isMicrophoneEnabled && <MicOff aria-label="Muted" className="size-3 shrink-0 text-red-400" />}
        <span className="truncate">{me ? `${name} (you)` : name}</span>
      </span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="absolute bottom-2 right-2 rounded-md bg-black/60 px-2 py-1 text-[12px] text-white opacity-0 hover:bg-red-600 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
          Remove
        </button>
      )}
    </div>
  );
}

export function CallStage({ room, title, host = false, showing, side, top, overlay, recordingControl, controls, alone, onLeave, onRemove, onPickScreen }: {
  room: Room;
  title: string;
  host?: boolean;
  /** The document on screen, which takes the main space */
  showing?: React.ReactNode;
  side?: React.ReactNode;
  top?: React.ReactNode;
  /** Floats over the top of the video without moving it */
  overlay?: React.ReactNode;
  /** Sits next to the Recording sign */
  recordingControl?: React.ReactNode;
  controls?: React.ReactNode;
  /** What to say while nobody else is here */
  alone: React.ReactNode;
  onLeave: () => void;
  onRemove?: (identity: string, name: string) => void;
  /** Called with true before our screen can be seen, and with false once we know what's shared */
  onPickScreen?: (picking: boolean) => void;
}) {
  useRoomChanges(room);
  const me = room.localParticipant;
  const others = [...room.remoteParticipants.values()];
  const everyone: Participant[] = [...others, me];
  const sharer = everyone.find((p) => trackOf(p, Track.Source.ScreenShare));
  const screen = sharer && trackOf(sharer, Track.Source.ScreenShare);
  const big = showing ?? (screen ? (sharer === me ? <p className="flex size-full items-center justify-center px-6 text-center text-neutral-300">You&apos;re sharing your screen.</p> : <Media track={screen} fit="contain" />) : null);
  const [problem, setProblem] = useState<string | null>(null);
  const canShare = host && typeof navigator !== "undefined" && !!navigator.mediaDevices && "getDisplayMedia" in navigator.mediaDevices;

  const set = async (what: "mic" | "cam" | "screen", on: boolean) => {
    setProblem(null);
    if (what === "screen" && on) onPickScreen?.(true);
    try {
      if (what === "mic") await me.setMicrophoneEnabled(on);
      else if (what === "cam") await me.setCameraEnabled(on);
      else await me.setScreenShareEnabled(on, { audio: true, selfBrowserSurface: "exclude" });
    } catch (e) {
      // Closing the "choose what to share" window isn't a problem
      if (what !== "screen") setProblem(`We can't reach your ${what === "mic" ? "microphone" : "camera"}. Allow it in your browser's address bar, then try again.`);
      else if ((e as Error).name !== "NotAllowedError") setProblem("Your screen didn't share. Try again.");
    } finally {
      if (what === "screen") onPickScreen?.(false);
    }
  };

  return (
    <main className="flex h-dvh flex-col bg-neutral-950 text-white [color-scheme:dark]">
      <header className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm">
        <h1 className="min-w-0 flex-1 truncate font-medium">{title}</h1>
        {isRecording(everyone) && <span role="status" className="flex items-center gap-1.5 text-[13px]"><span aria-hidden className="size-2.5 animate-pulse rounded-full bg-red-500" /> Recording</span>}
        {recordingControl}
        {room.state !== ConnectionState.Connected && <span role="status" className="text-amber-400">Reconnecting…</span>}
      </header>
      {top}
      {overlay}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className={cn("flex min-h-0 min-w-0 flex-1 gap-2 px-3", big ? "flex-col-reverse lg:flex-row" : "")}>
          {big && <div className="min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl bg-neutral-900 p-2">{big}</div>}
          {big ? (
            <div className="flex shrink-0 gap-2 overflow-auto lg:w-56 lg:flex-col">
              {everyone.map((p) => (
                <div key={p.identity} className="aspect-video h-20 shrink-0 lg:h-auto lg:w-full">
                  <Tile p={p} me={p === me} onRemove={onRemove && !isHostIdentity(p.identity) ? () => onRemove(p.identity, p.name || "Guest") : undefined} />
                </div>
              ))}
            </div>
          ) : (
            <div className={cn("grid min-h-0 flex-1 auto-rows-fr gap-2", everyone.length > 4 ? "grid-cols-2 lg:grid-cols-3" : everyone.length > 2 ? "grid-cols-2" : "grid-cols-1 md:grid-cols-2")}>
              {everyone.map((p) => (
                <Tile key={p.identity} p={p} me={p === me} onRemove={onRemove && !isHostIdentity(p.identity) ? () => onRemove(p.identity, p.name || "Guest") : undefined} />
              ))}
              {others.length === 0 && <div className="flex items-center justify-center rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-neutral-400">{alone}</div>}
            </div>
          )}
        </div>
        {side}
      </div>
      {others.flatMap((p) => [Track.Source.Microphone, Track.Source.ScreenShareAudio].map((s) => ({ p, s, t: trackOf(p, s) }))).map(({ p, s, t }) => t && <Media key={`${p.identity}-${s}`} track={t} audio />)}
      {(problem || !room.canPlaybackAudio) && (
        <div role="status" className="flex items-center justify-center gap-3 px-4 pt-2 text-center text-[13px] text-amber-300">
          {problem}
          {!room.canPlaybackAudio && <button type="button" className="rounded-full bg-amber-300 px-4 py-1.5 font-medium text-neutral-900" onClick={() => void room.startAudio()}>Turn on sound</button>}
        </div>
      )}
      <footer className="flex items-center justify-center gap-3 px-3 py-3">
        <RoundButton label={me.isMicrophoneEnabled ? "Mute" : "Unmute"} on={!me.isMicrophoneEnabled} onClick={() => void set("mic", !me.isMicrophoneEnabled)}>{me.isMicrophoneEnabled ? <Mic /> : <MicOff />}</RoundButton>
        <RoundButton label={me.isCameraEnabled ? "Turn camera off" : "Turn camera on"} on={!me.isCameraEnabled} onClick={() => void set("cam", !me.isCameraEnabled)}>{me.isCameraEnabled ? <Video /> : <VideoOff />}</RoundButton>
        {canShare && <RoundButton label={me.isScreenShareEnabled ? "Stop sharing your screen" : "Share your screen"} on={me.isScreenShareEnabled} onClick={() => void set("screen", !me.isScreenShareEnabled)}>{me.isScreenShareEnabled ? <MonitorX /> : <MonitorUp />}</RoundButton>}
        {controls}
        <RoundButton danger label="Leave" onClick={onLeave}><PhoneOff /></RoundButton>
      </footer>
    </main>
  );
}
