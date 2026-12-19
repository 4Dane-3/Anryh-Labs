"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { meetingPhone } from "@/lib/crm/phone-meeting";
import { bookCall } from "./actions";

type Booked = { starts_at: string; ends_at: string; meeting_url: string | null; title: string };

/** Open times grouped by day, in the visitor's own timezone; pick one, then confirm. */
export function BookingPicker({ token, slots, minutes, booked, ready }: { token: string; slots: string[]; minutes: number; booked: Booked | null; ready: boolean }) {
  const router = useRouter();
  const [day, setDay] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // The visitor's timezone, known only in the browser (the server renders a placeholder, so no mismatch)
  const zone = useSyncExternalStore(
    () => () => {},
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  );
  const days = useMemo(() => {
    if (!zone) return [];
    const m = new Map<string, string[]>();
    for (const s of slots) {
      const k = new Date(s).toLocaleDateString("en-CA", { timeZone: zone });
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.entries()];
  }, [slots, zone]);
  if (!zone) return <div className="mt-6 h-40 animate-pulse rounded-xl bg-slate-100" />;
  const fmtDay = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-US", { timeZone: zone, ...opts });
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
  const zoneName = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? zone;

  const phone = meetingPhone(booked?.meeting_url);
  if (booked)
    return (
      <div className="mt-6 rounded-xl border border-slate-200 px-4 py-3.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{booked.title}</p>
        <p className="mt-2 text-base font-semibold">{fmtDay(booked.starts_at, { weekday: "long", month: "long", day: "numeric" })}</p>
        <p className="text-[15px] text-slate-600">
          {fmtTime(booked.starts_at)}–{fmtTime(booked.ends_at)} · {zoneName}
        </p>
        {phone && <p className="mt-3 text-[15px] font-semibold text-slate-900">We&apos;ll call you at {phone}.</p>}
        {booked.meeting_url && !phone && (
          <a href={booked.meeting_url} className="mt-3 inline-block break-all text-[15px] font-semibold text-slate-900 underline decoration-slate-300 underline-offset-2">
            Join link
          </a>
        )}
      </div>
    );

  if (!ready || !days.length)
    return <p className="mt-6 rounded-xl border border-slate-200 px-4 py-3.5 text-[15px] text-slate-600">There are no open times right now. Please check back soon.</p>;

  const current = days[Math.min(day, days.length - 1)];
  return (
    <div className="mt-6">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
        {days.map(([k, list], i) => (
          <button
            key={k}
            onClick={() => {
              setDay(i);
              setPicked(null);
            }}
            className={`shrink-0 rounded-xl border px-3 py-2 text-left ${i === day ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-700 hover:border-slate-400"}`}
          >
            <span className="block text-xs font-medium opacity-70">{fmtDay(list[0], { weekday: "short" })}</span>
            <span className="block text-sm font-semibold">{fmtDay(list[0], { month: "short", day: "numeric" })}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">Times in {zoneName} · {minutes} minutes</p>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {current[1].map((s) => (
          <button
            key={s}
            onClick={() => setPicked(s)}
            className={`rounded-lg border px-2 py-2 text-sm font-medium ${picked === s ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-800 hover:border-slate-400"}`}
          >
            {fmtTime(s)}
          </button>
        ))}
      </div>
      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      <button
        disabled={!picked || pending}
        onClick={() =>
          start(async () => {
            if (!picked) return;
            setError(null);
            const r = await bookCall(token, picked);
            if (!r.ok) {
              setError(r.error);
              setPicked(null);
            }
            router.refresh();
          })
        }
        className="mt-5 w-full rounded-full bg-slate-900 px-5 py-3 text-[15px] font-semibold text-white disabled:opacity-40"
      >
        {pending ? "Booking…" : picked ? `Book ${fmtDay(picked, { weekday: "short", month: "short", day: "numeric" })} at ${fmtTime(picked)}` : "Pick a time"}
      </button>
    </div>
  );
}
