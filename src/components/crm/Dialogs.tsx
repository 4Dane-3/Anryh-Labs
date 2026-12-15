"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/dashboard/ui";
import { cn } from "@/lib/utils";

// The CRM's own "are you sure?" and "here's what happened" popups, instead of the browser's confirm() and
// alert(). Call ask() or tell() from any event handler; <Dialogs /> in the CRM layout draws them.

type Ask = {
  title: string;
  body?: string;
  /** The button that goes ahead, e.g. "Delete client" */
  confirm: string;
  /** A second way to go ahead, e.g. "Cancel without emailing" */
  alt?: string;
  /** The way out. Default "Cancel"; say what staying means when that reads wrong, like "Keep the meeting" */
  dismiss?: string;
  danger?: boolean;
};
export type Answer = "confirm" | "alt" | null;
type Open = Ask & { only?: boolean; /** What had focus before, to give it back */ back: Element | null; resolve: (a: Answer) => void };

let show: ((o: Open) => void) | null = null;

const open = (o: Omit<Open, "resolve" | "back">) =>
  new Promise<Answer>((resolve) => {
    if (!show) {
      // Outside the CRM layout there's nothing to draw it: never go ahead unasked
      console.error("ask()/tell() needs <Dialogs /> on the page");
      return resolve(null);
    }
    show({ ...o, back: document.activeElement, resolve });
  });

/** Asks before doing something. null = they backed out. */
export const ask = (o: Ask) => open(o);

/** Says something that needs no answer. */
export const tell = async (title: string, body?: string) => {
  await open({ title, body, confirm: "OK", only: true });
};

export function Dialogs() {
  const [d, setD] = useState<Open | null>(null);

  useEffect(() => {
    show = (next) =>
      setD((cur) => {
        cur?.resolve(null);
        return next;
      });
    return () => {
      show = null;
    };
  }, []);

  const answer = (a: Answer) => {
    d?.resolve(a);
    setD(null);
  };

  useEffect(() => {
    if (!d) return;
    // Caught first, so Esc closes this and not the form it was opened from
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      d.resolve(null);
      setD(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (d.back instanceof HTMLElement) d.back.focus();
    };
  }, [d]);

  if (!d) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-black/60 px-4 py-10 backdrop-blur-sm [color-scheme:dark]" onMouseDown={(e) => e.target === e.currentTarget && answer(null)}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="crm-dialog-title" aria-describedby={d.body ? "crm-dialog-body" : undefined} className={cn("w-full rounded-2xl border border-line bg-[#26282a] p-5 text-fg shadow-2xl", d.alt ? "max-w-xl" : "max-w-md")}>
        <h2 id="crm-dialog-title" className="break-words text-sm font-semibold">
          {d.title}
        </h2>
        {d.body && (
          <p id="crm-dialog-body" className="mt-1.5 break-words text-[13px] leading-relaxed text-fg-muted">
            {d.body}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {!d.only && (
            // Focused first, so a stray Enter backs out
            <Button type="button" variant="ghost" autoFocus onClick={() => answer(null)}>
              {d.dismiss ?? "Cancel"}
            </Button>
          )}
          {d.alt && (
            <Button type="button" onClick={() => answer("alt")}>
              {d.alt}
            </Button>
          )}
          <Button type="button" variant={d.danger ? "danger" : "primary"} className={d.danger ? "border border-bad/40 bg-bad/15 hover:bg-bad/25" : undefined} autoFocus={d.only} onClick={() => answer("confirm")}>
            {d.confirm}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
