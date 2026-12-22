import { useCallback, useEffect, useRef, useState } from "react";
import { Backlog, heard, isClear, isStage, parseTip, theirWords, type Line, type Live, type Side, type Stage, type Tip } from "@/lib/room/core";
import { saidIt } from "@/lib/room/script";
import { AudioMix, type Ears } from "@/components/room/mix";

// The coach's ears and voice, in our browser only: in the video room, and on phone calls from the CRM. Each side of the call is transcribed on its own, so it
// always knows who said what. When they pause, Claude gets the conversation and answers with a line to say.

const LISTEN = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";

export type Brief = { pass: string; about: string; plan: string; /** Their own script, to be fed line by line */ script?: string; /** We've talked with them before */ spoken?: boolean };
export type Told = Tip & { id: number };
type Why = "start" | "help" | "heard" | "said" | "next";
const KEEP = 400; // 40 seconds of sound, a little more than transcription ever holds back
const PAUSE = 900; // their words stopped changing for this long: they're done, or waiting for us

const saved = <T,>(key: string, or: T): T => {
  try {
    return (JSON.parse(sessionStorage.getItem(key) ?? "null") as T) ?? or; // a refresh mid-call keeps the conversation
  } catch {
    return or;
  }
};

const base64 = (bufs: ArrayBuffer[]) => {
  let s = "";
  for (const buf of bufs) for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};

/** Streams one side of the call to live transcription, reconnecting if it drops. Returns how to stop. */
function listen(ears: Ears, ctx: AudioContext, side: Side, on: { partial: (t: string) => void; line: (t: string) => void; trouble: (why: string | null) => void }) {
  const mix = new AudioMix(ctx);
  const tap = new AudioWorkletNode(ctx, "room-pcm", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
  mix.out.connect(tap);
  const unfollow = ears.follow(side, (tracks) => mix.set(tracks));

  const sound = new Backlog<ArrayBuffer>(KEEP);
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
    const r = await ears.token();
    if (gone) return;
    if (!r.ok) {
      on.trouble(r.error);
      return again();
    }
    const q = new URLSearchParams({ model_id: "scribe_v3_live", token: r.token, audio_format: "pcm_16000", commit_strategy: "vad", vad_silence_threshold_secs: "0.7", filter_background_audio: "true" });
    const s = new WebSocket(`${LISTEN}?${q}`);
    ws = s;
    sound.resend();
    s.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { message_type: string; text?: string; error?: string };
      if (m.message_type === "session_started") {
        fails = 0;
        on.trouble(null);
      } else if (m.message_type === "partial_transcript") on.partial(m.text ?? "");
      else if (m.message_type === "committed_transcript") {
        sound.finished();
        if (m.text?.trim()) on.line(m.text.trim());
        on.partial("");
      } else if (m.error) {
        console.error("live transcription", m.message_type, m.error);
        if (m.message_type === "quota_exceeded") on.trouble("ElevenLabs is out of credits, so the coach can't hear the call.");
      }
    };
    s.onclose = () => {
      if (ws !== s) return;
      ws = null;
      on.partial("");
      again();
    };
  };
  tap.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
    sound.add(e.data);
    // A second at a time when there's some to catch up on, so it's soon back to live
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: base64(sound.next(10)), commit: false, sample_rate: 16000 }));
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
    unfollow();
    mix.close();
  };
}

/**
 * id: the call, whose conversation survives a refresh. url: who answers. opens: also give an opening line, before
 * anyone has spoken.
 */
export function useCoach({ id: callId, url, ears, brief, on, opens }: { id: string; url: string; ears: Ears; brief: Brief | null; on: boolean; opens: boolean }) {
  const key = `room-talk:${callId}`;
  const noteKey = `room-notes:${callId}`;
  const [lines, setLines] = useState<Line[]>(() => saved(key, []));
  const [live, setLive] = useState<Live>({ us: null, them: null });
  const [tips, setTips] = useState<Told[]>([]); // newest first
  const [cleared, setCleared] = useState(false); // the newest tip has been dealt with
  const [notes, setNotes] = useState<string[]>(() => saved(noteKey, [])); // what we told the coach during the call
  const [picked, setPicked] = useState<Stage | null>(null); // null = the coach works it out
  const [thinking, setThinking] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  // The same, for code that runs between redraws
  const now = useRef({ lines, live, notes, picked, given: [] as string[], up: false, answered: "", /** The line on screen, until we've asked what follows it */ reading: null as { say: string; at: number } | null });
  const job = useRef<{ stop: AbortController; spoke: boolean } | null>(null);
  const again = useRef(false);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const step = useRef<ReturnType<typeof setTimeout>>(undefined);

  const clear = useCallback(() => {
    now.current.up = false;
    setCleared(true);
  }, []);
  const think = useCallback(
    async (why: Why) => {
      if (!brief) return;
      // Already showing words? Let them finish reading it, then look at what's new
      if (job.current?.spoke && why === "heard") {
        again.current = true;
        return;
      }
      const { lines, live, notes, picked, given, up } = now.current;
      const talk = heard(lines, live);
      const latest = theirWords(talk);
      if (why === "heard" && latest === now.current.answered) return; // the same words, now marked as finished
      now.current.answered = latest;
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
        now.current.up = true;
        setCleared(false);
        setTips((all) => [{ ...tip, id }, ...all.filter((t) => t.id !== id)].slice(0, 20));
        return tip;
      };
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...brief, lines: talk.map(({ who, text }) => ({ who, text })), now: up ? given.at(-1) : undefined, given: up ? given.slice(-7, -1) : given.slice(-6), notes, stage: picked, why }),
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
        if (tip) {
          given.push(tip.say);
          if (job.current === mine) now.current.reading = { say: tip.say, at: id };
        }
        else if (job.current === mine && isClear(raw)) clear();
      } catch (e) {
        if ((e as Error).name !== "AbortError" && job.current === mine) setTrouble("The coach lost its connection. It'll try again on the next thing they say.");
      } finally {
        if (job.current === mine) {
          job.current = null;
          setThinking(false);
          if (again.current) wait.current = setTimeout(() => void think("heard"), 300);
        }
      }
    },
    [brief, url, clear],
  );

  const soon = useCallback(
    (ms: number) => {
      clearTimeout(wait.current);
      wait.current = setTimeout(() => void think("heard"), ms);
    },
    [think],
  );
  // With a script: once we've read the line out, get the next one if we keep talking. A question waits for their answer.
  const follow = useCallback(() => {
    if (!brief?.script) return;
    clearTimeout(step.current);
    step.current = setTimeout(() => {
      const { reading, lines, live, up } = now.current;
      if (!reading || !up || job.current || live.them || /\?["”]?$/.test(reading.say)) return;
      const spoken = heard(lines, live).filter((l) => l.who === "us" && l.at >= reading.at);
      if (!saidIt(reading.say, spoken.map((l) => l.text).join(" "))) return;
      now.current.reading = null;
      void think("said");
    }, PAUSE);
  }, [brief, think]);
  const speaking = useCallback(
    (who: Side, text: string) => {
      const before = now.current.live[who];
      if ((before?.text ?? "") === text) return;
      now.current.live = { ...now.current.live, [who]: text ? { text, at: before?.at ?? Date.now() } : null };
      setLive(now.current.live);
      if (who === "them" && text) soon(PAUSE);
      if (who === "us" && text) follow();
    },
    [soon, follow],
  );
  const add = useCallback(
    (who: Side, text: string) => {
      const line = { who, text, at: now.current.live[who]?.at ?? Date.now() };
      now.current.lines = [...now.current.lines, line].sort((a, b) => a.at - b.at).slice(-400);
      setLines(now.current.lines);
      sessionStorage.setItem(key, JSON.stringify(now.current.lines));
      if (who === "them") soon(300);
      else follow();
    },
    [key, soon, follow],
  );
  const tell = (note: string) => {
    now.current.notes = [...now.current.notes, note.trim().slice(0, 300)].slice(-6);
    setNotes(now.current.notes);
    sessionStorage.setItem(noteKey, JSON.stringify(now.current.notes));
    void think("help");
  };
  const pick = (stage: Stage | null) => {
    now.current.picked = isStage(stage) ? stage : null;
    setPicked(now.current.picked);
    void think("help");
  };

  const handlers = useRef({ speaking, add, think });
  useEffect(() => {
    handlers.current = { speaking, add, think };
  });

  useEffect(() => {
    if (!on || !brief) return;
    let gone = false;
    const stops: (() => void)[] = [];
    const ctx = new AudioContext();
    const state = now.current;
    if (opens && !state.lines.length) void handlers.current.think("start"); // something to open with, before anyone speaks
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
      for (const side of ["us", "them"] as const) stops.push(listen(ears, ctx, side, { partial: (t) => handlers.current.speaking(side, t), line: (t) => handlers.current.add(side, t), trouble: setTrouble }));
    })();
    return () => {
      gone = true;
      stops.forEach((s) => s());
      void ctx.close();
      clearTimeout(wait.current);
      clearTimeout(step.current);
      job.current?.stop.abort();
      state.live = { us: null, them: null };
      setLive(state.live);
    };
  }, [on, brief, ears, opens]);

  return { talk: heard(lines, live), tips, cleared, clear, notes, picked, thinking, trouble, help: () => void think("help"), /** Only with a script */ next: brief?.script ? () => void think("next") : null, tell, pick };
}
