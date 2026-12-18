"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { setAvatar, startAvatarUpload } from "@/app/crm/settings/avatar-actions";
import { PersonAvatar } from "@/components/crm/PersonAvatar";
import { Button } from "@/components/ui/button";

/** Centre-crops a picture to a square and shrinks it to 512px, as WebP (JPEG where the browser can't). */
async function squareImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(512, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  const webp = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.88));
  return webp && webp.type === "image/webp" ? webp : ((await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9))) ?? file);
}

/** Your profile picture for the CRM: shown on the dashboard, in the team list and the activity feed. */
export function AvatarForm({ name, email, avatar }: { name: string | null; email: string; avatar: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(avatar);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const upload = (file: File) =>
    start(async () => {
      setNote(null);
      if (!["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(file.type)) return setNote({ ok: false, text: "Use a JPG, PNG or WebP picture." });
      let blob: Blob;
      try {
        blob = await squareImage(file);
      } catch {
        return setNote({ ok: false, text: "Couldn't read that picture. Try a JPG or PNG." });
      }
      const begun = await startAvatarUpload({ type: blob.type, size: blob.size });
      if (!begun.ok) return setNote({ ok: false, text: begun.error });
      const put = await fetch(begun.signedUrl, { method: "PUT", headers: { "Content-Type": blob.type }, body: blob }).catch(() => null);
      if (!put?.ok) return setNote({ ok: false, text: "The upload didn't go through. Try again." });
      const saved = await setAvatar(begun.path);
      if (!saved.ok) return setNote({ ok: false, text: saved.error });
      setPreview(URL.createObjectURL(blob));
      setNote({ ok: true, text: saved.message ?? "Saved." });
      router.refresh();
    });

  const remove = () =>
    start(async () => {
      const r = await setAvatar(null);
      if (!r.ok) return setNote({ ok: false, text: r.error });
      setPreview(null);
      setNote({ ok: true, text: r.message ?? "Removed." });
      router.refresh();
    });

  return (
    <div className="flex flex-wrap items-center gap-4">
      <button type="button" onClick={() => input.current?.click()} disabled={pending} className="group relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Change your picture">
        <PersonAvatar name={name} email={email} src={preview} className="size-16 ring-2 ring-white/15" />
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
          {pending ? <Loader2 className="size-5 animate-spin" /> : <Camera className="size-5" />}
        </span>
      </button>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium">Profile picture</p>
        <p className="text-[12px] text-muted-foreground">Your team sees it on the dashboard, the team list and next to your notes and calls.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => input.current?.click()}>
            {pending ? <Loader2 className="animate-spin" /> : <Camera />} {preview ? "Change picture" : "Upload a picture"}
          </Button>
          {preview && (
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={remove}>
              <Trash2 /> Remove
            </Button>
          )}
          {note && <span className={note.ok ? "text-[12px] text-muted-foreground" : "text-[12px] text-destructive"}>{note.text}</span>}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) upload(f);
        }}
      />
    </div>
  );
}
