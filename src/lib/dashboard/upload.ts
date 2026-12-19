/** Supabase answers 400 and puts the real 413 in the body. */
const tooBig = (xhr: XMLHttpRequest) => xhr.status === 413 || /"statusCode":\s*"?413|EntityTooLarge/.test(xhr.responseText);

/**
 * Uploads a file to a Supabase Storage signed upload URL with progress events.
 * (supabase-js's uploadToSignedUrl has no progress callback, which matters for videos.)
 */
export function uploadToSignedUrl(
  signedUrl: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append("", file);

    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(tooBig(xhr) ? "That file is too big for your storage plan." : "Upload failed."));
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
    xhr.send(body);
  });
}
