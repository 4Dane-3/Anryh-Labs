"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Clock, Minus, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A world clock like Apple's: a button bottom-left opens the current time in the cities you pick (Pacific,
 * Central and Eastern to start). Add any city, remove the ones you don't need; the list is remembered in this browser.
 */

type City = { name: string; zone: string; region: string };

const STORE = "anryh.worldClock.v1";
const DEFAULTS: City[] = [
  { name: "Los Angeles", zone: "America/Los_Angeles", region: "Pacific" },
  { name: "Chicago", zone: "America/Chicago", region: "Central" },
  { name: "New York", zone: "America/New_York", region: "Eastern" },
];

// Cities people look for that aren't a time zone's own name
const ALIASES: City[] = [
  ["San Francisco", "America/Los_Angeles"], ["San Diego", "America/Los_Angeles"], ["Seattle", "America/Los_Angeles"], ["Portland", "America/Los_Angeles"],
  ["Las Vegas", "America/Los_Angeles"], ["Sacramento", "America/Los_Angeles"], ["Phoenix", "America/Phoenix"], ["Salt Lake City", "America/Denver"],
  ["Albuquerque", "America/Denver"], ["Dallas", "America/Chicago"], ["Houston", "America/Chicago"], ["Austin", "America/Chicago"],
  ["San Antonio", "America/Chicago"], ["Nashville", "America/Chicago"], ["Minneapolis", "America/Chicago"], ["Kansas City", "America/Chicago"],
  ["St. Louis", "America/Chicago"], ["New Orleans", "America/Chicago"], ["Oklahoma City", "America/Chicago"], ["Milwaukee", "America/Chicago"],
  ["Wichita", "America/Chicago"], ["Little Rock", "America/Chicago"], ["Miami", "America/New_York"], ["Atlanta", "America/New_York"],
  ["Boston", "America/New_York"], ["Philadelphia", "America/New_York"], ["Washington, D.C.", "America/New_York"], ["Orlando", "America/New_York"],
  ["Tampa", "America/New_York"], ["Charlotte", "America/New_York"], ["Raleigh", "America/New_York"], ["Pittsburgh", "America/New_York"],
  ["Cleveland", "America/New_York"], ["Columbus", "America/New_York"], ["Baltimore", "America/New_York"], ["Louisville", "America/Kentucky/Louisville"],
  ["Indianapolis", "America/Indiana/Indianapolis"], ["Honolulu", "Pacific/Honolulu"], ["Anchorage", "America/Anchorage"], ["Montreal", "America/Toronto"],
  ["Ottawa", "America/Toronto"], ["Calgary", "America/Edmonton"], ["San Juan", "America/Puerto_Rico"], ["Beijing", "Asia/Shanghai"],
  ["Mumbai", "Asia/Kolkata"], ["New Delhi", "Asia/Kolkata"], ["Bangalore", "Asia/Kolkata"], ["Abu Dhabi", "Asia/Dubai"],
  ["Cebu", "Asia/Manila"], ["Davao", "Asia/Manila"], ["Hanoi", "Asia/Bangkok"], ["Kyoto", "Asia/Tokyo"], ["Osaka", "Asia/Tokyo"],
  ["Melbourne", "Australia/Melbourne"], ["Canberra", "Australia/Sydney"], ["Wellington", "Pacific/Auckland"], ["Barcelona", "Europe/Madrid"],
  ["Milan", "Europe/Rome"], ["Munich", "Europe/Berlin"], ["Manchester", "Europe/London"], ["Edinburgh", "Europe/London"],
  ["Tel Aviv", "Asia/Jerusalem"], ["Rio de Janeiro", "America/Sao_Paulo"], ["Cancún", "America/Cancun"], ["Medellín", "America/Bogota"],
].map(([name, zone]) => ({ name, zone, region: regionOf(zone) }));

function regionOf(zone: string) {
  const parts = zone.split("/");
  return parts.length > 1 ? parts[0].replace("America", "Americas") : "";
}

function allCities(): City[] {
  let zones: string[] = [];
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {}
  const fromZones = zones
    .filter((z) => z.includes("/") && !z.startsWith("Etc/"))
    .map((zone) => ({ name: zone.split("/").at(-1)!.replace(/_/g, " "), zone, region: regionOf(zone) }));
  const seen = new Set<string>();
  return [...ALIASES, ...fromZones].filter((c) => (seen.has(c.name + c.zone) ? false : (seen.add(c.name + c.zone), true))).sort((a, b) => a.name.localeCompare(b.name));
}

/** Minutes a zone is ahead of UTC at `at`. */
function offsetMinutes(zone: string, at: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  ) as Record<string, number>;
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

function dayKey(zone: string | undefined, at: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** "Today, −3 hrs" against this computer's own time. */
function relative(zone: string, at: Date) {
  const diff = offsetMinutes(zone, at) - -at.getTimezoneOffset();
  const here = dayKey(undefined, at);
  const there = dayKey(zone, at);
  const day = there === here ? "Today" : there > here ? "Tomorrow" : "Yesterday";
  if (diff === 0) return `${day}, same time`;
  const h = Math.floor(Math.abs(diff) / 60);
  const m = Math.abs(diff) % 60;
  return `${day}, ${diff > 0 ? "+" : "−"}${h}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h === 1 && !m ? "hr" : "hrs"}`;
}

function timeParts(zone: string, at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).formatToParts(at);
  const period = parts.find((p) => p.type === "dayPeriod")?.value ?? "";
  const clock = parts
    .filter((p) => p.type !== "dayPeriod")
    .map((p) => p.value)
    .join("")
    .trim();
  return { clock, period };
}

// The saved list lives in this browser's storage; other tabs and this one hear about changes
const CHANGED = "anryh:world-clock";
function subscribe(cb: () => void) {
  window.addEventListener(CHANGED, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGED, cb);
    window.removeEventListener("storage", cb);
  };
}
function readRaw() {
  try {
    return localStorage.getItem(STORE);
  } catch {
    return null;
  }
}
function parse(raw: string | null): City[] {
  if (!raw) return DEFAULTS;
  try {
    const list = JSON.parse(raw) as City[];
    if (Array.isArray(list) && list.every((c) => typeof c?.zone === "string" && typeof c?.name === "string")) return list;
  } catch {}
  return DEFAULTS;
}
function save(list: City[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(list));
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
}

/** `sidebar`: the CRM's left sidebar is showing on desktop, so the button sits just past it. */
export function WorldClock({ sidebar = false }: { sidebar?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const cities = useMemo(() => parse(raw), [raw]);
  const [now, setNow] = useState<Date | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // Tick every second while open, so the minute turns over on time (opening sets the first value)
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (adding) setAdding(false);
      else setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open, adding]);

  useEffect(() => {
    if (adding) search.current?.focus();
  }, [adding]);

  const catalog = useMemo(() => (adding ? allCities() : []), [adding]);
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const starts = catalog.filter((c) => c.name.toLowerCase().startsWith(needle));
    const contains = catalog.filter((c) => !c.name.toLowerCase().startsWith(needle) && (c.name.toLowerCase().includes(needle) || c.zone.toLowerCase().includes(needle)));
    return [...starts, ...contains].slice(0, 8);
  }, [catalog, q]);

  const update = (next: City[]) => save(next);
  const add = (c: City) => {
    if (!cities.some((x) => x.name === c.name && x.zone === c.zone)) update([...cities, c]);
    setAdding(false);
    setQ("");
  };

  return (
    <div ref={box} className={cn("fixed bottom-4 left-4 z-40 flex flex-col items-start gap-2", sidebar && "lg:left-[17rem]")}>
      {open && (
        <div role="dialog" aria-label="World clock" className="w-[min(340px,calc(100vw-32px))] rounded-[22px] border border-white/20 bg-[rgb(38_40_42/0.88)] p-2 text-fg shadow-2xl backdrop-blur-2xl">
          <div className="flex items-center justify-between px-3 pb-1 pt-2">
            <button className="text-[13px] text-brand hover:underline disabled:opacity-40" onClick={() => setEditing((v) => !v)} disabled={!cities.length}>
              {editing ? "Done" : "Edit"}
            </button>
            <span className="text-[13px] font-medium">World clock</span>
            <button aria-label="Add a city" className="flex size-7 items-center justify-center rounded-full text-brand hover:bg-white/10" onClick={() => setAdding((v) => !v)}>
              {adding ? <X className="size-4" /> : <Plus className="size-4" />}
            </button>
          </div>

          {adding && (
            <div className="px-2 pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-faint" />
                <input
                  ref={search}
                  aria-label="Search for a city"
                  placeholder="Search for a city"
                  className="h-9 w-full rounded-xl border border-white/15 bg-white/[0.06] pl-9 pr-3 text-[13px] outline-none placeholder:text-fg-faint focus:border-brand/50"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && matches[0]) add(matches[0]);
                  }}
                />
              </div>
              {matches.length > 0 && (
                <ul className="mt-1 max-h-64 overflow-y-auto">
                  {matches.map((c) => (
                    <li key={c.name + c.zone}>
                      <button className="flex w-full items-baseline justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-[13px] hover:bg-white/10" onClick={() => add(c)}>
                        <span>
                          {c.name}
                          {c.region && <span className="text-fg-faint">, {c.region}</span>}
                        </span>
                        {now && <span className="shrink-0 font-mono text-[11px] text-fg-faint">{timeParts(c.zone, now).clock}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {q.trim() && !matches.length && <p className="px-3 py-2 text-[12px] text-fg-faint">No city by that name. Try a nearby big city.</p>}
            </div>
          )}

          <ul className="divide-y divide-white/10">
            {cities.map((c, i) => {
              const t = now ? timeParts(c.zone, now) : null;
              return (
                <li key={c.name + c.zone} className="flex items-center gap-3 px-3 py-2.5">
                  {editing && (
                    <button aria-label={`Remove ${c.name}`} className="flex size-5 shrink-0 items-center justify-center rounded-full bg-bad text-white" onClick={() => update(cities.filter((_, j) => j !== i))}>
                      <Minus className="size-3" />
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] text-fg-faint">{now ? relative(c.zone, now) : " "}</p>
                    <p className="truncate text-[17px] leading-tight">{c.name}</p>
                  </div>
                  <p className="shrink-0 text-[30px] font-light leading-none tracking-tight">
                    {t?.clock ?? "–:––"}
                    <span className="ml-1 text-[13px] font-normal text-fg-muted">{t?.period}</span>
                  </p>
                </li>
              );
            })}
          </ul>
          {!cities.length && !adding && <p className="px-3 py-4 text-center text-[13px] text-fg-faint">No cities yet. Press + to add one.</p>}
          {editing && cities.length > 0 && (
            <button className="w-full px-3 pb-2 pt-1 text-left text-[12px] text-fg-faint hover:text-fg" onClick={() => update(DEFAULTS)}>
              Reset to Pacific, Central and Eastern
            </button>
          )}
        </div>
      )}
      <button
        aria-label="World clock"
        aria-expanded={open}
        title="World clock"
        onClick={() => {
          setNow(new Date());
          setOpen((v) => !v);
        }}
        className={cn(
          "flex h-11 items-center gap-2 rounded-2xl border border-white/20 px-3.5 text-[13px] text-fg backdrop-blur-xl transition-colors",
          open ? "bg-white/20" : "bg-[rgb(38_40_42/0.6)] hover:bg-white/15",
        )}
      >
        <Clock className="size-4" />
        <span className="hidden sm:inline">Times</span>
      </button>
    </div>
  );
}
