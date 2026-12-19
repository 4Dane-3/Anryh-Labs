"use client";

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { MAX_ZOOM, placePage } from "@/lib/room/core";

// A document on screen. Each person's browser draws its own copy from the file, so it stays sharp at any size;
// only the page number, zoom and position travel between them.

export type View = { page: number; zoom: number; x: number; y: number };
export type Point = { x: number; y: number };
type Loaded = { pages: number; size: (n: number) => Promise<{ w: number; h: number }>; draw: (n: number, scale: number) => Promise<HTMLCanvasElement>; close: () => void };

const MAX_PIXELS = 16_000_000; // past this, phones refuse to make the canvas

function blank(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

async function load(url: string, mime: string): Promise<Loaded> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`file ${res.status}`);
  if (mime !== "application/pdf") {
    const img = await createImageBitmap(await res.blob());
    return {
      pages: 1,
      size: async () => ({ w: img.width, h: img.height }),
      draw: async (_n, scale) => {
        const c = blank(img.width * scale, img.height * scale);
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        return c;
      },
      close: () => img.close(),
    };
  }
  // The legacy build also runs on the older browsers clients show up with
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as unknown as typeof import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const pdf: PDFDocumentProxy = await pdfjs.getDocument({ data: await res.arrayBuffer() }).promise;
  return {
    pages: pdf.numPages,
    size: async (n) => {
      const v = (await pdf.getPage(n)).getViewport({ scale: 1 });
      return { w: v.width, h: v.height };
    },
    draw: async (n, scale) => {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale });
      const c = blank(viewport.width, viewport.height);
      await page.render({ canvas: c, viewport }).promise;
      return c;
    },
    close: () => void pdf.destroy(),
  };
}

export function DocView({ file, getUrl, view, onView, pointing = false, onPoint, pointer, children }: {
  file: { id: string; name: string; mime: string };
  getUrl: (fileId: string) => Promise<string | null>;
  view: View;
  /** Left out when this person is only following along */
  onView?: (v: View) => void;
  pointing?: boolean;
  onPoint?: (p: Point) => void;
  /** Where the presenter is pointing */
  pointer?: Point | null;
  children?: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [doc, setDoc] = useState<Loaded | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const drag = useRef<{ px: number; py: number; view: View } | null>(null);
  const fetchUrl = useRef(getUrl);
  useEffect(() => {
    fetchUrl.current = getUrl;
  });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The parent gives each file its own key, so this runs once per file (and once more per "Try again")
  useEffect(() => {
    let gone = false;
    let opened: Loaded | null = null;
    void (async () => {
      try {
        const url = await fetchUrl.current(file.id);
        if (!url) throw new Error("no link");
        opened = await load(url, file.mime);
        if (gone) opened.close();
        else setDoc(opened);
      } catch (e) {
        console.error("document didn't open", e);
        if (!gone) setFailed(true);
      }
    })();
    return () => {
      gone = true;
      opened?.close();
    };
  }, [file.id, file.mime, attempt]);

  const page = doc ? Math.min(view.page, doc.pages) : view.page;
  const place = size && area.w > 0 && area.h > 0 ? placePage(area, size, view.zoom, view.x, view.y) : null;
  const scale = size && area.w > 0 && area.h > 0 ? Math.min(area.w / size.w, area.h / size.h) * view.zoom : 0;

  useEffect(() => {
    if (!doc) return;
    let gone = false;
    void doc.size(page).then((s) => !gone && setSize(s)).catch(() => {});
    return () => {
      gone = true;
    };
  }, [doc, page]);

  // Draw off screen and swap it in when done, so turning a page never flashes blank
  useEffect(() => {
    if (!doc || !size || !scale) return;
    let gone = false;
    const sharp = Math.min(scale * (window.devicePixelRatio || 1), Math.sqrt(MAX_PIXELS / (size.w * size.h)));
    const t = setTimeout(() => {
      doc
        .draw(page, sharp)
        .then((c) => {
          if (gone || !holder.current) return;
          c.style.width = "100%";
          c.style.height = "100%";
          c.setAttribute("role", "img");
          c.setAttribute("aria-label", `${file.name}, page ${page} of ${doc.pages}`);
          holder.current.replaceChildren(c);
        })
        .catch((e) => !gone && console.error("page didn't draw", e));
    }, 30);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [doc, size, page, scale, file.name]);

  const go = (n: number) => doc && onView?.({ page: Math.min(doc.pages, Math.max(1, n)), zoom: 1, x: 0.5, y: 0.5 });
  const zoom = (z: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, z));
    onView?.({ ...view, zoom: next, ...(next === 1 ? { x: 0.5, y: 0.5 } : {}) });
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (!onView || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
      else return;
      e.preventDefault();
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  const move = (e: React.PointerEvent) => {
    if (!place) return;
    if (pointing && onPoint) {
      const r = box.current!.getBoundingClientRect();
      const x = (e.clientX - r.left - place.left) / place.w;
      const y = (e.clientY - r.top - place.top) / place.h;
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1) onPoint({ x, y });
      return;
    }
    const d = drag.current;
    if (!d || !onView) return;
    // Keep the centre where the page can actually be, or dragging back from an edge would feel stuck
    const clamp = (v: number, b: number, s: number) => (s <= b ? 0.5 : Math.min(1 - b / 2 / s, Math.max(b / 2 / s, v)));
    onView({ ...view, x: clamp(d.view.x - (e.clientX - d.px) / place.w, area.w, place.w), y: clamp(d.view.y - (e.clientY - d.py) / place.h, area.h, place.h) });
  };

  const canPan = !!onView && view.zoom > 1 && !pointing;
  const small = "flex size-9 items-center justify-center rounded-full text-white hover:bg-white/10 disabled:opacity-30 [&_svg]:size-4";
  return (
    <div className="flex size-full min-h-0 flex-col">
      <div
        ref={box}
        data-room-doc=""
        className={`relative min-h-0 flex-1 select-none overflow-hidden ${pointing ? "cursor-crosshair" : canPan ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
        onPointerDown={(e) => {
          if (!canPan) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { px: e.clientX, py: e.clientY, view };
        }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div ref={holder} className="absolute bg-white shadow-2xl" style={place ? { left: place.left, top: place.top, width: place.w, height: place.h } : { display: "none" }} />
        {place && pointer && <span aria-hidden data-room-pointer="" className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-500/80 ring-4 ring-red-500/30 transition-[left,top] duration-75" style={{ left: place.left + pointer.x * place.w, top: place.top + pointer.y * place.h }} />}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-neutral-300">
            <p>This document didn&apos;t open.</p>
            <button type="button" className="rounded-full bg-white px-4 py-2 font-medium text-neutral-900" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>
              Try again
            </button>
          </div>
        ) : (
          !place && <Loader2 aria-label="Opening the document" className="absolute inset-0 m-auto size-6 animate-spin text-neutral-400" />
        )}
      </div>
      <div className="flex min-h-11 flex-wrap items-center justify-center gap-1 px-2 pt-2 text-[13px] text-neutral-300">
        {onView && <button type="button" aria-label="Previous page" className={small} disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft /></button>}
        <span className="min-w-16 text-center tabular-nums">{doc ? `${page} of ${doc.pages}` : "…"}</span>
        {onView && (
          <>
            <button type="button" aria-label="Next page" className={small} disabled={!doc || page >= doc.pages} onClick={() => go(page + 1)}><ChevronRight /></button>
            <button type="button" aria-label="Zoom out" className={small} disabled={view.zoom <= 1} onClick={() => zoom(view.zoom / 1.4)}><ZoomOut /></button>
            <button type="button" aria-label="Zoom in" className={small} disabled={view.zoom >= MAX_ZOOM} onClick={() => zoom(view.zoom * 1.4)}><ZoomIn /></button>
          </>
        )}
        {children}
      </div>
    </div>
  );
}
