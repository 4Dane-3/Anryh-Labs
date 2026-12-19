import { Track, type Participant, type Room } from "livekit-client";
import { isHostIdentity } from "@/lib/room/core";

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

export const peopleIn = (room: Room): Participant[] => [...room.remoteParticipants.values(), room.localParticipant];

/** The live sound of everyone, of our side, or of theirs. */
export function soundOf(room: Room, side: "all" | "us" | "them"): MediaStreamTrack[] {
  return peopleIn(room)
    .filter((p) => side === "all" || (side === "us") === isHostIdentity(p.identity))
    .flatMap((p) => [Track.Source.Microphone, ...(side === "all" ? [Track.Source.ScreenShareAudio] : [])].map((s) => p.getTrackPublication(s)))
    .flatMap((pub) => (pub?.track && !pub.isMuted ? [pub.track.mediaStreamTrack] : []));
}
