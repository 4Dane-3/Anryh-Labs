import { Upload } from "tus-js-client";
import { roomApi } from "@/components/room/ui";

// A recording is written to this browser's own storage every few seconds while the call runs, and only removed once
// it's safely uploaded. So a crash, a closed tab or a failed upload never loses it: the Meeting Room tab offers it again.

export type LocalRecording = { id: string; meetingId: string; title: string; mime: string; seconds: number; startedAt: number };
type Chunk = { rec: string; data: Blob };

let opening: Promise<IDBDatabase> | null = null;
const db = () =>
  (opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("room-recordings", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("recordings", { keyPath: "id" });
      r.result.createObjectStore("chunks", { autoIncrement: true }).createIndex("rec", "rec");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => {
      opening = null;
      reject(r.error);
    };
  }));

async function run<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const t = (await db()).transaction(["recordings", "chunks"], mode);
  const req = work(t);
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = t.onabort = () => reject(t.error ?? new Error("storage failed"));
  });
}

export const saveInfo = (r: LocalRecording) => run("readwrite", (t) => void t.objectStore("recordings").put(r));
export const saveChunk = (r: LocalRecording, data: Blob) =>
  run("readwrite", (t) => {
    t.objectStore("chunks").add({ rec: r.id, data } satisfies Chunk);
    t.objectStore("recordings").put(r);
  });
export async function wholeFile(r: LocalRecording): Promise<Blob> {
  const chunks = (await run("readonly", (t) => t.objectStore("chunks").index("rec").getAll(r.id) as IDBRequest<Chunk[]>)) ?? [];
  return new Blob(chunks.map((c) => c.data), { type: r.mime.split(";")[0] });
}
export const forget = (id: string) =>
  run("readwrite", (t) => {
    t.objectStore("recordings").delete(id);
    const cursor = t.objectStore("chunks").index("rec").openKeyCursor(id);
    cursor.onsuccess = () => {
      if (!cursor.result) return;
      t.objectStore("chunks").delete(cursor.result.primaryKey);
      cursor.result.continue();
    };
  });

/** Held while a recording is being made or uploaded, so another tab doesn't offer it as left over. */
export const lockName = (id: string) => `room-recording:${id}`;
export async function leftovers(): Promise<LocalRecording[]> {
  const all = (await run("readonly", (t) => t.objectStore("recordings").getAll() as IDBRequest<LocalRecording[]>)) ?? [];
  const held = new Set((await navigator.locks?.query())?.held?.map((l) => l.name));
  return all.filter((r) => !held.has(lockName(r.id))).sort((a, b) => b.startedAt - a.startedAt);
}

export function downloadBlob(file: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
export const fileName = (r: LocalRecording) => `${r.title.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "Call"} ${new Date(r.startedAt).toISOString().slice(0, 10)}.${r.mime.includes("mp4") ? "mp4" : "webm"}`;

type Start = { saved?: boolean; path: string; token: string; mime: string; bucket: string; endpoint: string };

/** Uploads a recording in pieces, carrying on after a dropped connection, then clears this browser's copy. */
export async function uploadRecording(r: LocalRecording, onProgress: (part: number) => void): Promise<{ ok: true } | { ok: false; error: string }> {
  const api = `/api/room/host/${r.meetingId}`;
  const work = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const file = await wholeFile(r);
    if (!file.size) {
      await forget(r.id);
      return { ok: true };
    }
    const start = await roomApi<Start>(api, { op: "record-upload", recording: r.id, mime: r.mime });
    if (!start.ok) return start;
    if (!start.saved) {
      const problem = await new Promise<string | null>((resolve) => {
        new Upload(file, {
          endpoint: start.endpoint,
          headers: { "x-signature": start.token, "x-upsert": "true" },
          chunkSize: 6 * 1024 * 1024, // the size Supabase asks for
          retryDelays: [0, 1000, 3000, 5000, 10_000, 20_000],
          uploadDataDuringCreation: true,
          removeFingerprintOnSuccess: true,
          storeFingerprintForResuming: false,
          metadata: { bucketName: start.bucket, objectName: start.path, contentType: start.mime, cacheControl: "3600" },
          onProgress: (sent, total) => onProgress(total ? sent / total : 0),
          onSuccess: () => resolve(null),
          onError: (e) => {
            console.error("recording upload failed", e);
            resolve(/413|exceeded|too large/i.test(e.message) ? "It's bigger than your Supabase storage allows. Raise the limit in Supabase → Storage → Settings, or download it." : "The upload stopped. Check your internet and try again.");
          },
        }).start();
      });
      if (problem) return { ok: false, error: problem };
      const done = await roomApi(api, { op: "record-saved", recording: r.id, path: start.path, seconds: r.seconds });
      if (!done.ok) return done;
    }
    await forget(r.id);
    return { ok: true };
  };
  try {
    return navigator.locks ? await navigator.locks.request(lockName(r.id), work) : await work();
  } catch (e) {
    console.error("recording didn't save", e);
    return { ok: false, error: "The recording didn't save. It's still in this browser, so you can try again." };
  }
}
