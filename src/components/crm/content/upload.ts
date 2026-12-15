import { startUpload } from "@/app/crm/content/actions";
import { uploadToSignedUrl } from "@/lib/dashboard/upload";
import { videoProblem } from "@/lib/content/types";

/** Sends a video from the browser straight to storage. */
export async function uploadVideo(file: File, onProgress: (fraction: number) => void): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const problem = videoProblem(file);
  if (problem) return { ok: false, error: problem };
  try {
    const started = await startUpload({ type: file.type, size: file.size });
    if (!started.ok) return started;
    await uploadToSignedUrl(started.signedUrl, file, onProgress);
    return { ok: true, path: started.path };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Upload failed." };
  }
}
