import { RoomEvent, Track, type Participant, type Room } from "livekit-client";
import { isHostIdentity } from "@/lib/room/core";
import type { Ears } from "@/components/room/mix";
import { roomApi } from "@/components/room/ui";

export const peopleIn = (room: Room): Participant[] => [...room.remoteParticipants.values(), room.localParticipant];

/** The live sound of everyone, of our side, or of theirs. */
export function soundOf(room: Room, side: "all" | "us" | "them"): MediaStreamTrack[] {
  return peopleIn(room)
    .filter((p) => side === "all" || (side === "us") === isHostIdentity(p.identity))
    .flatMap((p) => [Track.Source.Microphone, ...(side === "all" ? [Track.Source.ScreenShareAudio] : [])].map((s) => p.getTrackPublication(s)))
    .flatMap((pub) => (pub?.track && !pub.isMuted ? [pub.track.mediaStreamTrack] : []));
}

const EVENTS = [RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantDisconnected] as const;

/** What the coach hears in a video room. */
export const roomEars = (room: Room, api: string): Ears => ({
  follow(side, set) {
    const sync = () => set(soundOf(room, side));
    sync();
    EVENTS.forEach((e) => room.on(e, sync));
    return () => EVENTS.forEach((e) => void room.off(e, sync));
  },
  token: () => roomApi<{ token: string }>(api, { op: "listen" }),
});
