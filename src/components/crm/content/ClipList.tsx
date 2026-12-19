"use client";

import { ChevronDown, ChevronUp, Play, X } from "lucide-react";
import type { UploadStep } from "@/components/crm/content/upload";
import { cn } from "@/lib/utils";

export type Up = { id: string; name: string; preview: string; progress: number; step: UploadStep; path: string | null; error: string | null };

const iconButton = "grid size-10 shrink-0 place-items-center rounded-lg text-fg-muted hover:bg-white/10 hover:text-fg disabled:opacity-25 disabled:hover:bg-transparent sm:size-8";

/** The clips in the order they play, numbered, with buttons to move or remove each one (they work the same on a phone). */
export function ClipList({ clips, selected, onSelect, onMove, onRemove }: { clips: Up[]; selected: string | null; onSelect: (id: string) => void; onMove: (index: number, by: -1 | 1) => void; onRemove: (id: string) => void }) {
  return (
    <ol aria-label="Your clips, in the order they play" className="space-y-1.5">
      {clips.map((c, i) => (
        <li key={c.id} className={cn("flex items-center gap-2 rounded-xl border bg-white/[0.04] p-1.5 sm:gap-3", c.error ? "border-bad/40" : c.id === selected ? "border-line-strong" : "border-line")}>
          <span className="w-5 shrink-0 text-center text-sm font-semibold tabular-nums">{i + 1}</span>
          <button type="button" onClick={() => onSelect(c.id)} aria-label={`Watch clip ${i + 1}, ${c.name}`} className="relative h-14 w-9 shrink-0 overflow-hidden rounded-md bg-black">
            <video src={`${c.preview}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden className="pointer-events-none size-full object-cover" />
            <Play className="absolute inset-0 m-auto size-3.5 fill-white text-white drop-shadow" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{c.name}</p>
            <p role="status" className={cn("text-[12px]", c.error ? "text-bad" : "text-fg-faint")}>
              {c.error ? `${c.error} Remove it to go on.` : c.path ? (i === 0 ? "Plays first" : "Ready") : `${c.step === "shrinking" ? "Making it smaller" : "Uploading"} ${Math.round(c.progress * 100)}%`}
            </p>
          </div>
          <div className="flex shrink-0">
            <button type="button" className={iconButton} disabled={i === 0} onClick={() => onMove(i, -1)} aria-label={`Move clip ${i + 1} earlier`}>
              <ChevronUp className="size-5" />
            </button>
            <button type="button" className={iconButton} disabled={i === clips.length - 1} onClick={() => onMove(i, 1)} aria-label={`Move clip ${i + 1} later`}>
              <ChevronDown className="size-5" />
            </button>
            <button type="button" className={iconButton} onClick={() => onRemove(c.id)} aria-label={`Remove clip ${i + 1}`}>
              <X className="size-4" />
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
}
