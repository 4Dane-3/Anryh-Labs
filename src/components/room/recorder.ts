import { RoomEvent, Track, type Participant, type Room } from "livekit-client";
import { contain, cover, layoutFrame, REC_ATTRIBUTE } from "@/lib/room/core";
import { peopleIn, soundOf } from "@/components/room/audio";
import { AudioMix } from "@/components/room/mix";
import { lockName, saveChunk, saveInfo, type LocalRecording } from "@/components/room/recordings-store";

// Records the call in our own browser: everyone's video, the document or screen being shown, and all the sound, drawn
// as one picture. It draws from the call itself, not from our screen, so the coach and the waiting list can't be in it.

const W = 1280;
const H = 720;
const FPS = 30;
const PIECE = 4000; // how often what's recorded is kept, in ms
const TYPES = ["video/mp4;codecs=avc1.64001F,mp4a.40.2", "video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
/** Chrome's way of making a video track straight from frames. A canvas's own stream freezes while our tab is hidden. */
type Generator = MediaStreamTrack & { writable: WritableStream<VideoFrame> };

export const canRecord = () => typeof MediaRecorder !== "undefined" && typeof indexedDB !== "undefined" && TYPES.some((t) => MediaRecorder.isTypeSupported(t));

const shown = (p: Participant, s: Track.Source) => {
  const pub = p.getTrackPublication(s);
  return pub?.track && !pub.isMuted ? pub.track.mediaStreamTrack : null;
};

export class CallRecorder {
  readonly info: LocalRecording;
  private pointer: { x: number; y: number; at: number } | null = null;
  private canvas = document.createElement("canvas");
  private g = this.canvas.getContext("2d", { alpha: false })!;
  private videos = new Map<MediaStreamTrack, HTMLVideoElement>();
  private ctx = new AudioContext();
  private mix = new AudioMix(this.ctx);
  private media: MediaRecorder;
  private ticker: Worker;
  private writer: WritableStreamDefaultWriter<VideoFrame> | null = null;
  private video: MediaStreamTrack;
  private writes: Promise<unknown> = Promise.resolve();
  private release: () => void = () => {};
  private stopping: Promise<LocalRecording> | null = null;
  /** Set when this browser can't keep the recording (its storage is full) */
  onProblem: (why: string) => void = () => {};

  constructor(private room: Room, rec: { id: string; meetingId: string; title: string }) {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))!;
    this.info = { ...rec, mime: type, seconds: 0, startedAt: Date.now() };
    this.canvas.width = W;
    this.canvas.height = H;
    const Gen = (window as unknown as { MediaStreamTrackGenerator?: new (o: { kind: "video" }) => Generator }).MediaStreamTrackGenerator;
    if (Gen && typeof VideoFrame !== "undefined") {
      const t = new Gen({ kind: "video" });
      this.writer = t.writable.getWriter();
      this.video = t;
    } else this.video = this.canvas.captureStream(FPS).getVideoTracks()[0];

    const sound = this.ctx.createMediaStreamDestination();
    this.mix.out.connect(sound);
    // Keeps sound flowing when nobody's mic is on, or the recording's time would stop with it
    const hush = this.ctx.createConstantSource();
    hush.offset.value = 0;
    hush.connect(sound);
    hush.start();

    this.media = new MediaRecorder(new MediaStream([this.video, ...sound.stream.getAudioTracks()]), {
      mimeType: type,
      videoBitsPerSecond: 3_000_000,
      audioBitsPerSecond: 128_000,
      videoKeyFrameIntervalDuration: PIECE, // an MP4 piece only comes out at a key frame, so a crash loses seconds, not more
    } as MediaRecorderOptions);
    this.media.ondataavailable = (e) => {
      if (!e.data.size) return;
      this.info.seconds = (Date.now() - this.info.startedAt) / 1000;
      const now = { ...this.info };
      this.writes = this.writes.then(() => saveChunk(now, e.data)).catch((err) => {
        console.error("recording chunk didn't save", err);
        this.onProblem("This computer is out of space for the recording. What's recorded so far is kept.");
      });
    };
    // A worker's clock keeps time while our tab is in the background; the page's own slows to once a second
    const clock = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${1000 / FPS})`], { type: "text/javascript" }));
    this.ticker = new Worker(clock);
    URL.revokeObjectURL(clock);
    this.ticker.onmessage = this.tick;
  }

  async start() {
    await saveInfo(this.info);
    void navigator.locks?.request(lockName(this.info.id), () => new Promise<void>((r) => (this.release = r)));
    void navigator.storage?.persist?.().catch(() => {});
    await this.ctx.resume();
    this.sync();
    EVENTS.forEach((e) => this.room.on(e, this.sync));
    this.draw();
    this.media.start(PIECE);
    await this.room.localParticipant.setAttributes({ [REC_ATTRIBUTE]: "1" }).catch(() => {});
  }

  /** Ends the recording and waits until the last piece is kept. Safe to call twice. */
  stop(): Promise<LocalRecording> {
    return (this.stopping ??= (async () => {
      EVENTS.forEach((e) => void this.room.off(e, this.sync));
      void this.room.localParticipant.setAttributes({ [REC_ATTRIBUTE]: "" }).catch(() => {});
      if (this.media.state !== "inactive") {
        await new Promise<void>((done) => {
          this.media.onstop = () => done();
          this.media.stop();
        });
      }
      this.ticker.terminate();
      await this.writer?.close().catch(() => {});
      this.video.stop();
      this.mix.close();
      void this.ctx.close();
      this.videos.forEach((v) => (v.srcObject = null));
      this.videos.clear();
      await this.writes;
      this.release();
      return this.info;
    })());
  }

  /** Where our own pointer is on the page; other people's are read from the screen */
  pointAt(p: { x: number; y: number }) {
    this.pointer = { ...p, at: Date.now() };
  }

  private sync = () => {
    this.mix.set(soundOf(this.room, "all"));
    const now = peopleIn(this.room).flatMap((p) => [shown(p, Track.Source.Camera), shown(p, Track.Source.ScreenShare)]).filter((t) => !!t);
    for (const [t, v] of this.videos) {
      if (now.includes(t)) continue;
      v.srcObject = null;
      this.videos.delete(t);
    }
    for (const t of now) {
      if (this.videos.has(t)) continue;
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.srcObject = new MediaStream([t]);
      void v.play().catch(() => {});
      this.videos.set(t, v);
    }
  };

  private busy = false;
  private tick = () => {
    if (this.stopping) return;
    this.draw();
    if (!this.writer || this.busy) return;
    const frame = new VideoFrame(this.canvas, { timestamp: performance.now() * 1000 });
    this.busy = true;
    this.writer.write(frame).catch(() => frame.close()).finally(() => (this.busy = false));
  };

  private draw() {
    const { g } = this;
    const people = peopleIn(this.room);
    const page = document.querySelector<HTMLCanvasElement>("[data-room-doc] canvas");
    const sharer = people.find((p) => shown(p, Track.Source.ScreenShare));
    const screen = sharer && this.videos.get(shown(sharer, Track.Source.ScreenShare)!);
    const { main, tiles } = layoutFrame(W, H, people.length, !!page || !!screen?.videoWidth);
    g.fillStyle = "#0a0a0a";
    g.fillRect(0, 0, W, H);

    if (main && page) {
      // The same part of the page that's on everyone's screen, drawn from the page itself so it stays sharp
      const box = page.closest("[data-room-doc]")!.getBoundingClientRect();
      const at = page.getBoundingClientRect();
      if (box.width && at.width) {
        // All of the page in view? Then only the page counts, not the empty space our side panel leaves around it
        const whole = at.left >= box.left - 1 && at.right <= box.right + 1 && at.top >= box.top - 1 && at.bottom <= box.bottom + 1;
        const from = whole ? at : box;
        const spot = contain(from.width, from.height, main);
        const s = spot.w / from.width;
        g.save();
        g.beginPath();
        g.rect(spot.x, spot.y, spot.w, spot.h);
        g.clip();
        const px = spot.x + (at.left - from.left) * s;
        const py = spot.y + (at.top - from.top) * s;
        g.drawImage(page, px, py, at.width * s, at.height * s);
        const dot = document.querySelector("[data-room-pointer]")?.getBoundingClientRect();
        const mine = this.pointer && Date.now() - this.pointer.at < 2000 ? this.pointer : null;
        const dx = mine ? px + mine.x * at.width * s : dot ? spot.x + (dot.left + dot.width / 2 - from.left) * s : null;
        const dy = mine ? py + mine.y * at.height * s : dot ? spot.y + (dot.top + dot.height / 2 - from.top) * s : null;
        if (dx !== null && dy !== null) {
          g.fillStyle = "rgb(239 68 68 / 0.8)";
          g.beginPath();
          g.arc(dx, dy, 9, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
      }
    } else if (main && screen) {
      const spot = contain(screen.videoWidth, screen.videoHeight, main);
      g.drawImage(screen, spot.x, spot.y, spot.w, spot.h);
    }

    people.forEach((p, i) => {
      const t = tiles[i];
      const track = shown(p, Track.Source.Camera);
      const v = track && this.videos.get(track);
      const name = p.name || "Guest";
      g.save();
      g.beginPath();
      g.roundRect(t.x, t.y, t.w, t.h, 12);
      g.clip();
      g.fillStyle = "#262626";
      g.fillRect(t.x, t.y, t.w, t.h);
      if (v?.videoWidth) {
        const c = cover(v.videoWidth, v.videoHeight, t);
        g.drawImage(v, c.x, c.y, c.w, c.h, t.x, t.y, t.w, t.h);
      } else {
        g.fillStyle = "#fff";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = `600 ${Math.round(Math.min(t.w, t.h) * 0.3)}px system-ui, sans-serif`;
        g.fillText(name.slice(0, 1).toUpperCase(), t.x + t.w / 2, t.y + t.h / 2);
      }
      const size = main ? 13 : 18;
      g.font = `500 ${size}px system-ui, sans-serif`;
      g.textAlign = "left";
      g.textBaseline = "middle";
      const w = Math.min(g.measureText(name).width, t.w - 32);
      g.fillStyle = "rgb(0 0 0 / 0.6)";
      g.beginPath();
      g.roundRect(t.x + 8, t.y + t.h - size - 20, w + 16, size + 12, 6);
      g.fill();
      g.fillStyle = "#fff";
      g.fillText(name, t.x + 16, t.y + t.h - size / 2 - 14, t.w - 32);
      g.restore();
    });
  }
}

const EVENTS = [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.Reconnected] as const;
