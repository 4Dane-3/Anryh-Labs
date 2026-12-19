"use client";

import { useEffect, useRef, useState } from "react";
import { createLocalTracks, type LocalAudioTrack, type LocalVideoTrack } from "livekit-client";
import { Mic, MicOff, Video, VideoOff } from "lucide-react";
import { RoundButton } from "@/components/room/ui";

export type Devices = { mic: boolean; cam: boolean };

/** See yourself before joining, and choose whether your mic and camera start on. Works without either. */
export function Preview({ value, onChange }: { value: Devices; onChange: (d: Devices) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [cam, setCam] = useState<LocalVideoTrack | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  // Ask for both at once so there's one permission prompt. The preview's tracks stop when it goes away; the call
  // opens its own.
  useEffect(() => {
    let gone = false;
    let mine: (LocalVideoTrack | LocalAudioTrack)[] = [];
    const open = async () => {
      for (const want of [{ audio: true, video: true }, { audio: true, video: false }, { audio: false, video: true }]) {
        try {
          return { tracks: (await createLocalTracks(want)) as (LocalVideoTrack | LocalAudioTrack)[], ...want };
        } catch {
          // Try with one of them: plenty of computers have no camera
        }
      }
      return null;
    };
    void open().then((got) => {
      mine = got?.tracks ?? [];
      if (gone) return mine.forEach((t) => t.stop());
      setCam((mine.find((t) => t.kind === "video") as LocalVideoTrack | undefined) ?? null);
      if (!got?.audio || !got.video) {
        setProblem(!got ? "We can't reach your camera or microphone. Allow them in your browser's address bar, then reload." : !got.video ? "No camera found, so you'll join with sound only." : "We can't reach your microphone. Allow it in your browser's address bar, then reload.");
        latest.current.onChange({ mic: latest.current.value.mic && !!got?.audio, cam: latest.current.value.cam && !!got?.video });
      }
      mine.filter((t) => t.kind === "audio").forEach((t) => t.stop());
    });
    return () => {
      gone = true;
      mine.forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!cam || !el) return;
    cam.attach(el);
    return () => void cam.detach(el);
  }, [cam]);

  return (
    <div>
      <div className="relative aspect-video overflow-hidden rounded-xl bg-neutral-800">
        <video ref={video} muted playsInline className={`size-full -scale-x-100 object-cover ${cam && value.cam ? "" : "invisible"}`} />
        {!(cam && value.cam) && <p className="absolute inset-0 flex items-center justify-center text-sm text-neutral-300">Camera off</p>}
        <div className="absolute inset-x-0 bottom-3 flex justify-center gap-3">
          <RoundButton label={value.mic ? "Join muted" : "Join with your mic on"} aria-pressed={value.mic} on={!value.mic} onClick={() => onChange({ ...value, mic: !value.mic })}>
            {value.mic ? <Mic /> : <MicOff />}
          </RoundButton>
          <RoundButton label={value.cam ? "Join with your camera off" : "Join with your camera on"} aria-pressed={value.cam} on={!value.cam} disabled={!cam} onClick={() => onChange({ ...value, cam: !value.cam })}>
            {value.cam ? <Video /> : <VideoOff />}
          </RoundButton>
        </div>
      </div>
      {problem && <p className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-[13px] text-amber-900">{problem}</p>}
    </div>
  );
}
