/** Several people's sound as one, following them as they mute, unmute, join and leave. */
export class AudioMix {
  readonly out: GainNode;
  private on = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>();
  constructor(readonly ctx: AudioContext) {
    this.out = ctx.createGain();
  }
  set(tracks: MediaStreamTrack[]) {
    for (const [t, node] of this.on) {
      if (tracks.includes(t)) continue;
      node.disconnect();
      this.on.delete(t);
    }
    for (const t of tracks) {
      if (this.on.has(t) || t.readyState === "ended") continue;
      const node = this.ctx.createMediaStreamSource(new MediaStream([t]));
      node.connect(this.out);
      this.on.set(t, node);
    }
  }
  close() {
    this.set([]);
    this.out.disconnect();
  }
}

/** Where the coach gets a call's sound, and a key to have it transcribed: a video room, or a phone call. Keep one for the whole call. */
export type Ears = {
  /** Hands over that side's live sound, again whenever it changes. Returns how to stop. */
  follow(side: "us" | "them", set: (tracks: MediaStreamTrack[]) => void): () => void;
  /** A one-use key for live transcription */
  token(): Promise<{ ok: true; token: string } | { ok: false; error: string }>;
};
