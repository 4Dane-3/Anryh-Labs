import { shrinkTo } from "@/lib/content/types";

// One at a time: a phone or laptop struggles with several big videos at once
let queue: Promise<unknown> = Promise.resolve();

const STUCK_MS = 20_000;
const CANT = "This clip is over 50 MB and this browser can't make it smaller. Try Chrome, or export it at 1080p.";
const STUCK = "Making this clip smaller got stuck. Reload the page and try again.";

/** A problem whose message is written for the person, not for us. */
class Told extends Error {}

/** Makes a video small enough for storage, in the browser. Throws a message people can read when it can't. */
export function shrinkVideo(file: File, onProgress: (fraction: number) => void): Promise<File> {
  const mine = queue.then(async () => {
    try {
      // A browser's video decoder sometimes stalls. Starting over usually clears it
      const made = (await shrink(file, onProgress)) ?? (await shrink(file, onProgress));
      if (!made) throw new Told(STUCK);
      return made;
    } catch (e) {
      if (e instanceof Told) throw e;
      console.error("[content] shrink", e);
      throw new Told(CANT);
    }
  });
  queue = mine.catch(() => {});
  return mine;
}

/** The smaller file, or null when it stopped making progress. */
async function shrink(file: File, onProgress: (fraction: number) => void): Promise<File | null> {
  if (typeof VideoEncoder === "undefined") throw new Told(CANT);
  onProgress(0);
  // Only loaded when someone adds a big file
  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const target = new BufferTarget();
  let cancel = () => {};
  let moved = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stuck = new Promise<"stuck">((done) => {
    moved = () => {
      clearTimeout(timer);
      timer = setTimeout(() => done("stuck"), STUCK_MS);
    };
  });

  async function convert() {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Told(CANT);
    const to = shrinkTo({ width: await track.getDisplayWidth(), height: await track.getDisplayHeight(), seconds: await input.computeDuration() });
    if (!to) throw new Told("This clip is too long to fit in 50 MB. Cut it into shorter clips and add them in order.");
    const work = await Conversion.init({
      input,
      output: new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target }),
      tracks: "primary",
      video: { width: to.width, height: to.height, fit: "fill", frameRate: 30, codec: "avc", bitrate: to.bitrate, forceTranscode: true, allowRotationMetadata: false },
      audio: { bitrate: 128_000 },
      showWarnings: false,
    });
    // Never hand back a clip that quietly lost its sound or picture
    if (!work.isValid || work.discardedTracks.length) throw new Told(CANT);
    cancel = () => void work.cancel().catch(() => {});
    work.onProgress = (f) => {
      moved();
      onProgress(f);
    };
    await work.execute();
  }

  try {
    moved();
    const working = convert();
    working.catch(() => {}); // cancelling makes it fail after we've stopped listening
    if ((await Promise.race([working, stuck])) === "stuck") {
      cancel();
      return null;
    }
  } finally {
    clearTimeout(timer);
    input.dispose();
  }
  if (!target.buffer?.byteLength) throw new Told(CANT);
  return new File([target.buffer], file.name.replace(/\.[^.]+$/, "") + ".mp4", { type: "video/mp4" });
}
