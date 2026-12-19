import { useCallback, useEffect, useRef, useState } from "react";
import { RoomEvent, type Room } from "livekit-client";
import { parseTip, type Line, type Tip } from "@/lib/room/core";
import { AudioMix, soundOf } from "@/components/room/audio";
import { roomApi } from "@/components/room/ui";

// The coach's ears and voice, in the host's browser only. Each side of the call is transcribed on its own, so it
// always knows who said what. When they finish a sentence, Claude gets the conversation and answers with a line to say.

const LISTEN = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
const EVENTS = [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantDisconnected] as const;

export type Brief = { pass: string; about: string };
export type Told = Tip & { id: number };
type Side = Line["who"];

const base64 = (buf: ArrayBuffer) => {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};

/** Streams one side of the call to live transcription, reconnecting if it drops. Returns how to stop. */
function listen(room: Room, ctx: AudioContext, side: Side, api: string, on: { partial: (t: string) => void; line: (t: string) => void; trouble: (why: string | null) => void }) {
  const mix = new AudioMix(ctx);
  const tap = new AudioWorkletNode(ctx, "room-pcm", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
  mix.out.connect(tap);
  const sync = () => mix.set(soundOf(room, side));
  sync();
  EVENTS.forEach((e) => room.on(e, sync));

  let gone = false;
  let ws: WebSocket | null = null;
  let fails = 0;
  let timer: ReturnType<typeof setTimeout>;
  const again = () => {
    if (gone) return;
    fails++;
    if (fails > 1) on.trouble("Can't hear the call right now. Trying again…");
    timer = setTimeout(connect, Math.min(15_000, 1000 * 2 ** (fails - 1)));
  };
  const connect = async () => {
    const r = await roomApi<{ token: string }>(api, { op: "listen" });
    if (gone) return;
    if (!r.ok) {
      on.trouble(r.error);
      return again();
    }
    const q = new URLSearchParams({ model_id: "scribe_v3_live", token: r.token, audio_format: "pcm_16000", commit_strategy: "vad", vad_silence_threshold_secs: "0.7" });
    const s = new WebSocket(`${LISTEN}?${q}`);
    ws = s;
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { message_type: string; text?: string; error?: string };
      if (m.message_type === "session_started") {
        fails = 0;
        on.trouble(null);
      } else if (m.message_type === "partial_transcript") on.partial(m.text ?? "");
      else if (m.message_type === "committed_transcript") {
        on.partial("");
        if (m.text?.trim()) on.line(m.text.trim());
      } else if (m.error) console.error("live transcription", m.message_type, m.error);
    };
    s.onclose = () => {
      if (ws !== s) return;
      ws = null;
      on.partial("");
      again();
    };
  };
  tap.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: base64(e.data), commit: false, sample_rate: 16000 }));
  };
  void connect();
  return () => {
    gone = true;
    clearTimeout(timer);
    const s = ws;
    ws = null;
    s?.close();
    tap.port.onmessage = null;
    tap.disconnect();
    mix.close();
    EVENTS.forEach((e) => void room.off(e, sync));
  };
}

export function useCoach(room: Room, meetingId: string, api: string, brief: Brief | null, on: boolean) {
  const key = `room-talk:${meetingId}`;
  const [lines, setLines] = useState<Line[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? "[]") as Line[]; // a refresh mid-call keeps the conversation
    } catch {
      return [];
    }
  });
  const [partial, setPartial] = useState<Record<Side, string>>({ us: "", them: "" });
  const [tips, setTips] = useState<Told[]>([]); // newest first
  const [thinking, setThinking] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const talk = useRef(lines);
  const given = useRef<string[]>([]);
  const job = useRef<{ stop: AbortController; spoke: boolean } | null>(null);
  const again = useRef(false);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);

  const think = useCallback(
    async (asked: boolean) => {
      if (!brief) return;
      // Already showing words? Let them finish reading it, then look at what's new
      if (job.current?.spoke && !asked) {
        again.current = true;
        return;
      }
      job.current?.stop.abort();
      const mine = { stop: new AbortController(), spoke: false };
      job.current = mine;
      again.current = false;
      setThinking(true);
      const id = Date.now();
      const show = (raw: string) => {
        const tip = parseTip(raw);
        if (!tip || job.current !== mine) return;
        mine.spoke = true;
        setTips((all) => [{ ...tip, id }, ...all.filter((t) => t.id !== id)].slice(0, 20));
        return tip;
      };
      try {
        const res = await fetch(`/api/room/coach/${meetingId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pass: brief.pass, about: brief.about, lines: talk.current.slice(-80).map(({ who, text }) => ({ who, text })), given: given.current.slice(-5), asked }),
          signal: mine.stop.signal,
        });
        if (!res.ok || !res.body) {
          const why = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "The coach didn't answer.";
          if (job.current === mine) setTrouble(why);
          return;
        }
        setTrouble(null);
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let raw = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          raw += value;
          show(raw);
        }
        const tip = show(raw);
        if (tip) given.current.push(tip.say);
      } catch (e) {
        if ((e as Error).name !== "AbortError" && job.current === mine) setTrouble("The coach lost its connection. It'll try again on the next thing they say.");
      } finally {
        if (job.current === mine) {
          job.current = null;
          setThinking(false);
          if (again.current) wait.current = setTimeout(() => void think(false), 300);
        }
      }
    },
    [brief, meetingId],
  );

  const add = useCallback(
    (who: Side, text: string) => {
      talk.current = [...talk.current, { who, text, at: Date.now() }].slice(-400);
      setLines(talk.current);
      sessionStorage.setItem(key, JSON.stringify(talk.current));
      if (who !== "them") return;
      // They may only be taking a breath
      clearTimeout(wait.current);
      wait.current = setTimeout(() => void think(false), 500);
    },
    [key, think],
  );
  const onLine = useRef(add);
  useEffect(() => {
    onLine.current = add;
  });

  useEffect(() => {
    if (!on || !brief) return;
    let gone = false;
    const stops: (() => void)[] = [];
    const ctx = new AudioContext();
    void (async () => {
      try {
        await ctx.audioWorklet.addModule("/room-pcm.js");
      } catch (e) {
        console.error("coach can't listen", e);
        if (!gone) setTrouble("This browser can't run the coach. Use Chrome or Edge.");
        return;
      }
      if (gone) return;
      void ctx.resume();
      for (const side of ["us", "them"] as const) stops.push(listen(room, ctx, side, api, { partial: (t) => setPartial((p) => ({ ...p, [side]: t })), line: (t) => onLine.current(side, t), trouble: setTrouble }));
    })();
    return () => {
      gone = true;
      stops.forEach((s) => s());
      void ctx.close();
      clearTimeout(wait.current);
      job.current?.stop.abort();
      setPartial({ us: "", them: "" });
    };
  }, [on, brief, room, api]);

  return { lines, partial, tips, thinking, trouble, help: () => void think(true) };
}
