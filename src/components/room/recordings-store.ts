import { useSyncExternalStore } from "react";
import { Upload } from "tus-js-client";
import { roomApi } from "@/components/room/ui";

// A recording is written to this browser's own storage every few seconds while the call runs, and only removed once
// it's safely uploaded, or written to the folder they chose. So a crash, a closed tab or a failed upload never loses it: the Meeting Room tab offers it again.

export type LocalRecording = { id: string; meetingId: string; title: string; mime: string; seconds: number; startedAt: number };
type Chunk = { rec: string; data: Blob };

let opening: Promise<IDBDatabase> | null = null;
const db = () =>
  (opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("room-recordings", 2);
    r.onupgradeneeded = () => {
      const has = r.result.objectStoreNames;
      if (!has.contains("recordings")) r.result.createObjectStore("recordings", { keyPath: "id" });
      if (!has.contains("chunks")) r.result.createObjectStore("chunks", { autoIncrement: true }).createIndex("rec", "rec");
      if (!has.contains("settings")) r.result.createObjectStore("settings");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => {
      opening = null;
      reject(r.error);
    };
  }));

async function run<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const t = (await db()).transaction(["recordings", "chunks", "settings"], mode);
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

// ---------- A folder on this computer, instead of uploading ----------

// Chrome and Edge only, and not in TypeScript's own list yet
type Access = { mode: "readwrite" };
type Folder = FileSystemDirectoryHandle & { queryPermission(o: Access): Promise<PermissionState>; requestPermission(o: Access): Promise<PermissionState>; values(): AsyncIterable<FileSystemHandle> };
type Picker = { showDirectoryPicker?: (o: Access & { id: string; startIn: string }) => Promise<Folder> };
const ACCESS: Access = { mode: "readwrite" };

export const canUseFolder = () => typeof (window as Picker).showDirectoryPicker === "function";
export const getFolder = () => run("readonly", (t) => t.objectStore("settings").get("folder") as IDBRequest<Folder | undefined>);
export const forgetFolder = () => run("readwrite", (t) => void t.objectStore("settings").delete("folder"));
/** Asks for a folder and remembers it in this browser. Null when they close the window without choosing. */
export async function chooseFolder(): Promise<Folder | null> {
  try {
    const folder = await (window as Picker).showDirectoryPicker!({ id: "recordings", startIn: "videos", ...ACCESS });
    await run("readwrite", (t) => void t.objectStore("settings").put(folder, "folder"));
    return folder;
  } catch (e) {
    if ((e as Error).name === "AbortError") return null;
    throw e;
  }
}
/** Whether we may use the folder. The browser only lets us ask right after a click, so joining the call asks too. */
export async function folderAllowed(folder: Folder): Promise<boolean> {
  try {
    return (await folder.queryPermission(ACCESS)) === "granted" || (await folder.requestPermission(ACCESS)) === "granted";
  } catch {
    return false;
  }
}

// The end of the name is how the Meeting Room tab finds the file again, even if the meeting gets renamed
const tag = (id: string) => id.slice(0, 8);
const folderFileName = (r: LocalRecording) => fileName(r).replace(/^[.\s]+/, "").replace(/\.(mp4|webm)$/, ` ${tag(r.id)}.$1`);

async function saveToFolder(folder: Folder, r: LocalRecording, file: Blob, onProgress: (part: number) => void): Promise<string | null> {
  if (!(await folderAllowed(folder))) return `Your browser needs your OK to save to “${folder.name}”. Press Try again and allow it.`;
  try {
    const handle = await folder.getFileHandle(folderFileName(r), { create: true });
    const out = await handle.createWritable(); // the file only appears once it's whole
    const piece = 8 * 1024 * 1024;
    for (let at = 0; at < file.size; at += piece) {
      await out.write(file.slice(at, at + piece));
      onProgress(Math.min(1, (at + piece) / file.size));
    }
    await out.close();
    return (await handle.getFile()).size === file.size ? null : "The recording didn't save in full. Try again.";
  } catch (e) {
    console.error("recording didn't save to the folder", e);
    const name = (e as Error).name;
    if (name === "NotFoundError") return `The folder “${folder.name}” was moved or deleted. Choose it again in the Meeting Room tab, or download the recording.`;
    if (name === "QuotaExceededError") return "This computer is out of space. Free some up, then try again.";
    return `Couldn't save to “${folder.name}”. Try again, or download the recording.`;
  }
}

/** A saved recording's file in the folder on this computer. */
export async function findInFolder(id: string): Promise<{ ok: true; file: File } | { ok: false; error: string }> {
  const folder = await getFolder();
  if (!folder) return { ok: false, error: "This video is in a folder on the computer that recorded it." };
  if (!(await folderAllowed(folder))) return { ok: false, error: `Allow your browser to open “${folder.name}” to watch it here.` };
  try {
    for await (const h of folder.values()) if (h.kind === "file" && new RegExp(`${tag(id)}\\.(mp4|webm)$`).test(h.name)) return { ok: true, file: await (h as FileSystemFileHandle).getFile() };
  } catch {
    // The folder itself is gone
  }
  return { ok: false, error: `It isn't in “${folder.name}”. It may have been moved or renamed, or recorded on another computer.` };
}

type Start = { saved?: boolean; path: string; token: string; mime: string; bucket: string; endpoint: string };

/** Saves a recording to their folder if they chose one, or else uploads it in pieces. Then clears this browser's copy. */
export async function saveRecording(r: LocalRecording, onProgress: (part: number) => void): Promise<{ ok: true } | { ok: false; error: string }> {
  const api = `/api/room/host/${r.meetingId}`;
  const work = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
    const file = await wholeFile(r);
    if (!file.size) {
      await forget(r.id);
      return { ok: true };
    }
    const folder = await getFolder();
    if (folder) {
      const problem = await saveToFolder(folder, r, file, onProgress);
      if (problem) return { ok: false, error: problem };
      const listed = await roomApi(api, { op: "record-saved", recording: r.id, local: true, size: file.size, mime: r.mime, seconds: r.seconds });
      if (!listed.ok) return { ok: false, error: `The video is in “${folder.name}”, but it isn't on the recordings list yet. ${listed.error}` };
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
            resolve(/413|exceeded|too large/i.test(e.message) ? "It's bigger than your Supabase storage allows. Download it, and choose a folder on this computer in the Meeting Room tab for next time." : "The upload stopped. Check your internet and try again.");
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

// ---------- Whether calls get recorded without asking each time ----------

const AUTO = "room-record";
const changed = "room-record-changed";
const watch = (on: () => void) => {
  window.addEventListener("storage", on);
  window.addEventListener(changed, on);
  return () => {
    window.removeEventListener("storage", on);
    window.removeEventListener(changed, on);
  };
};
/** This browser's choice, the same one before joining and in the Meeting Room tab. On until it's turned off. */
export function useAutoRecord(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(watch, () => localStorage.getItem(AUTO) !== "off", () => true);
  return [on, (next) => {
    localStorage.setItem(AUTO, next ? "on" : "off");
    window.dispatchEvent(new Event(changed));
  }];
}
