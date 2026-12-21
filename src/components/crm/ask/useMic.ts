"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_VOICE_SECONDS } from "@/lib/crm/ask/core";

// Chrome, Edge and Firefox record WebM or Ogg; Safari and iPhones record MP4
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];

const supported = () => typeof window !== "undefined" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

function whyNot(e: unknown) {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") return "Your browser is blocking the microphone. Allow it for this site, then try again.";
  if (name === "NotFoundError") return "Couldn't find a microphone. Plug one in, or type instead.";
  return "Couldn't start the microphone. Try again, or type instead.";
}

/** Records one question, and hands over what was heard as words. */
export function useMic({ onHeard, onProblem }: { onHeard: (text: string) => void; onProblem: (text: string) => void }) {
  const [state, setState] = useState<"off" | "starting" | "recording" | "reading">("off");
  const [seconds, setSeconds] = useState(0);
  const live = useRef<{ recorder: MediaRecorder; keep: boolean } | null>(null);
  const here = useRef(true);
  const say = useRef({ onHeard, onProblem });
  useEffect(() => {
    say.current = { onHeard, onProblem };
  });

  /** keep: false throws the recording away */
  const finish = useCallback((keep: boolean) => {
    const l = live.current;
    if (!l || l.recorder.state === "inactive") return;
    l.keep = keep;
    l.recorder.stop();
  }, []);

  // Leaving the page turns the microphone off
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      finish(false);
    };
  }, [finish]);

  useEffect(() => {
    if (state !== "recording") return;
    const from = Date.now();
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - from) / 1000);
      setSeconds(s);
      if (s >= MAX_VOICE_SECONDS) finish(true);
    }, 250);
    return () => clearInterval(t);
  }, [state, finish]);

  async function start() {
    if (state !== "off") return;
    if (!supported()) return say.current.onProblem("This browser can't record. Type your question instead.");
    setState("starting");
    setSeconds(0);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const got = stream;
      const off = () => got.getTracks().forEach((t) => t.stop());
      if (!here.current) return off();
      const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(got, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 });
      const chunks: Blob[] = [];
      const mine = { recorder, keep: true };
      live.current = mine;
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = async () => {
        off();
        live.current = null;
        if (!here.current) return;
        if (!mine.keep) return setState("off");
        setState("reading");
        const audio = new Blob(chunks, { type: recorder.mimeType || type || "audio/webm" });
        let heard = "";
        let problem = "";
        try {
          const res = await fetch("/api/crm/ask/voice", { method: "POST", headers: { "Content-Type": audio.type }, body: audio });
          const body = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
          heard = (res.ok && body?.text) || "";
          problem = body?.error ?? "Couldn't make out that recording. Try again, or type it.";
        } catch {
          problem = "Couldn't send that recording. Check your connection and try again.";
        }
        if (!here.current) return;
        setState("off");
        if (heard) say.current.onHeard(heard);
        else say.current.onProblem(problem);
      };
      recorder.start();
      setState("recording");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      if (!here.current) return;
      setState("off");
      say.current.onProblem(whyNot(e));
    }
  }

  return { state, seconds, start, finish };
}
