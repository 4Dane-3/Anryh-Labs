import { startSoundUpload, startUpload } from "@/app/crm/content/actions";
import { shrinkVideo } from "@/components/crm/content/shrink";
import { soundProblem, STORAGE_BYTES, videoProblem } from "@/lib/content/types";
import { uploadToSignedUrl } from "@/lib/dashboard/upload";

export type UploadStep = "shrinking" | "uploading";

/** Sends a video from the browser straight to storage, making it smaller first if storage wouldn't take it. */
export async function uploadVideo(original: File, onProgress: (fraction: number, step: UploadStep) => void): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const problem = videoProblem(original);
  if (problem) return { ok: false, error: problem };
  try {
    let file = original;
    if (file.size > STORAGE_BYTES) {
      onProgress(0, "shrinking");
      file = await shrinkVideo(file, (f) => onProgress(f, "shrinking"));
      if (file.size > STORAGE_BYTES) return { ok: false, error: "This clip is still over 50 MB after shrinking it. Cut it into shorter clips." };
    }
    onProgress(0, "uploading");
    const started = await startUpload({ type: file.type, size: file.size });
    if (!started.ok) return started;
    await uploadToSignedUrl(started.signedUrl, file, (f) => onProgress(f, "uploading"));
    return { ok: true, path: started.path };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Upload failed." };
  }
}

/** Sends a sound effect straight to storage. */
export async function uploadSound(file: File): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const problem = soundProblem(file);
  if (problem) return { ok: false, error: problem };
  try {
    const started = await startSoundUpload({ type: file.type, size: file.size });
    if (!started.ok) return started;
    await uploadToSignedUrl(started.signedUrl, file, () => {});
    return { ok: true, path: started.path };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Upload failed." };
  }
}
