"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import { clock, talkShare, TALKING, waveformPeaks, type TranscriptLine } from "@/lib/crm/calls-core";
import { cn } from "@/lib/utils";

// A call recording drawn as two waveforms, the caller on top and the client underneath, so you can see who
// talked when and jump straight to it. Calls are recorded one side per channel, so the lanes are the two people.
// The file is fetched once (when the row scrolls into view) and used both for the drawing and for playback.

const BUCKETS = 180;
const RATES = [1, 1.5, 2];

type Loaded = { url: string; lanes: number[][]; seconds: number };
const cache = new Map<string, Promise<Loaded>>();

async function load(id: string): Promise<Loaded> {
  const res = await fetch(`/api/crm/calls/${id}/audio`);
  if (!res.ok) throw new Error("No recording");
  const bytes = await res.arrayBuffer();
  const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
  // A low sample rate is plenty for a drawing and keeps long calls light on memory
  const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes.slice(0));
  const channels = Array.from({ length: Math.min(audio.numberOfChannels, 2) }, (_, i) => audio.getChannelData(i));
  return { url, lanes: waveformPeaks(channels, BUCKETS), seconds: audio.duration };
}

function loadOnce(id: string) {
  let p = cache.get(id);
  if (!p) {
    p = load(id);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

export function CallRecording({ id, caller, client, label, lines }: { id: string; caller: string; client: string; label: string; lines?: TranscriptLine[] | null }) {
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [rate, setRate] = useState(1);

  // Fetch when the row comes into view, not for every call on the page at once
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        loadOnce(id).then(
          (d) => live && setData(d),
          () => live && setFailed(true),
        );
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [id]);

  // Smooth progress while playing
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (audio.current) setTime(audio.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Couldn't draw it (old browser, odd file): the plain player still works
  if (failed) return <audio controls preload="none" src={`/api/crm/calls/${id}/audio`} className="mt-2 h-9 w-full" aria-label={label} />;

  const seconds = data?.seconds ?? 0;
  const progress = seconds ? Math.min(1, time / seconds) : 0;
  const lanes = data?.lanes ?? [];
  const share = talkShare(lanes);
  const names = lanes.length > 1 ? [caller, client] : ["Call"];

  const seekTo = (s: number) => {
    const a = audio.current;
    if (!a || !seconds) return;
    a.currentTime = Math.max(0, Math.min(seconds, s));
    setTime(a.currentTime);
  };
  const seekAt = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    seekTo(((e.clientX - r.left) / r.width) * seconds);
  };
  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -5, ArrowRight: 5, Home: -Infinity, End: Infinity }[e.key];
    if (e.key === " ") {
      e.preventDefault();
      toggle();
    } else if (step !== undefined) {
      e.preventDefault();
      seekTo(Number.isFinite(step) ? time + step : step < 0 ? 0 : seconds);
    }
  };

  return (
    <div ref={box} className="mt-2.5">
      <div className="flex items-center gap-3">
        <button
          aria-label={playing ? "Pause" : "Play"}
          disabled={!data}
          onClick={toggle}
          className="grid size-9 shrink-0 place-items-center rounded-full border border-line text-fg hover:bg-white/[0.06] disabled:opacity-50"
        >
          {!data ? <Loader2 className="size-4 animate-spin" /> : playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
        </button>

        <div
          role="slider"
          tabIndex={data ? 0 : -1}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Math.round(seconds)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${clock(time)} of ${clock(seconds)}`}
          onPointerDown={(e) => {
            if (!data) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            seekAt(e);
          }}
          onPointerMove={(e) => e.buttons === 1 && data && seekAt(e)}
          onKeyDown={keys}
          className="relative flex h-14 min-w-0 flex-1 cursor-pointer touch-none select-none flex-col justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
        >
          {!data ? (
            <div className="h-px w-full bg-line" />
          ) : (
            lanes.map((lane, li) => (
              <div key={li} className={cn("flex h-1/2 w-full gap-px", li === 0 && lanes.length > 1 ? "items-end pb-px" : "items-start pt-px", lanes.length === 1 && "h-full items-center")}>
                {lane.map((v, i) => {
                  const played = (i + 0.5) / lane.length <= progress;
                  return (
                    <span
                      key={i}
                      className={cn(
                        "min-w-0 flex-1 rounded-full",
                        li === 0 ? (played ? "bg-fg" : "bg-fg/35") : played ? "bg-brand" : "bg-brand/40",
                        v < TALKING && "opacity-60",
                      )}
                      style={{ height: `${Math.max(6, v * 100)}%` }}
                    />
                  );
                })}
              </div>
            ))
          )}
          {data && <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-fg/80" style={{ left: `${progress * 100}%` }} />}
        </div>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-12 font-mono text-[11px] text-fg-faint">
        <span className="text-fg-muted">
          {clock(time)} / {clock(seconds)}
        </span>
        {names.map((n, i) => (
          <span key={n + i} className="flex items-center gap-1.5">
            <span className={cn("size-2 rounded-full", i === 0 && names.length > 1 ? "bg-fg" : "bg-brand", names.length === 1 && "bg-fg")} />
            {n}
            {share && names.length > 1 && <span className="text-fg-muted">{share[i]}%</span>}
          </span>
        ))}
        <button
          onClick={() => {
            const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
            setRate(next);
            if (audio.current) audio.current.playbackRate = next;
          }}
          disabled={!data}
          aria-label={`Playback speed ${rate}x`}
          className="ml-auto rounded border border-line px-1.5 py-0.5 text-fg-muted hover:text-fg disabled:opacity-50"
        >
          {rate}×
        </button>
      </div>

      {lines && lines.length > 0 && (
        <details className="group mt-2 pl-12">
          <summary className="cursor-pointer list-none text-[12px] text-fg-muted hover:text-fg">
            <span className="group-open:hidden">Show transcript</span>
            <span className="hidden group-open:inline">Hide transcript</span>
          </summary>
          <ol className="mt-2 max-h-80 space-y-1 overflow-y-auto pr-1">
            {lines.map((l, i) => {
              const next = lines[i + 1]?.start ?? Infinity;
              const current = playing && time >= l.start && time < next;
              return (
                <li key={i}>
                  <button
                    onClick={() => {
                      seekTo(l.start);
                      if (audio.current?.paused) void audio.current.play();
                    }}
                    disabled={!data}
                    className={cn("flex w-full gap-2 rounded px-1.5 py-1 text-left text-[13px] hover:bg-white/[0.04]", current && "bg-white/[0.06]")}
                  >
                    <span className="w-9 shrink-0 pt-px font-mono text-[11px] text-fg-faint">{clock(l.start)}</span>
                    <span className={cn("shrink-0 font-medium", l.bg ? "text-fg-faint" : l.who === 0 ? "text-fg" : "text-brand")}>{l.bg ? `Background (${l.who === 0 ? "your side" : "their side"})` : l.who === 0 ? caller : client}</span>
                    <span className={cn("min-w-0", l.bg ? "italic text-fg-faint" : "text-fg-muted")} title={l.bg ? "Quiet speech behind the person on the call. Left out of the call notes." : undefined}>
                      {l.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </details>
      )}

      {data && (
        <audio
          ref={audio}
          src={data.url}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setTime(seconds);
          }}
          onLoadedMetadata={(e) => (e.currentTarget.playbackRate = rate)}
          className="hidden"
        />
      )}
    </div>
  );
}
