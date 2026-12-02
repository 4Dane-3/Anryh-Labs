import { DateTime } from "luxon";

// The public booking page's open times. Pure: the page and the booking action both call openSlots, so a
// time that's no longer free (or no longer in the hours) can't be booked even from an old page.

export type BookingSettings = {
  minutes: number; // call length
  days: number[]; // 1 = Monday … 7 = Sunday
  start: string; // "09:00", in the CRM timezone
  end: string; // "17:00": the last call ends by then
  noticeHours: number; // nothing sooner than this
  daysAhead: number; // how far out the page shows
  timezone: string; // the CRM's (staff) timezone
};

export const DEFAULT_BOOKING: Omit<BookingSettings, "timezone"> = { minutes: 15, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", noticeHours: 2, daysAhead: 14 };

export type Busy = { start: number; end: number }; // ms

const hm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return { hour: h || 0, minute: m || 0 };
};

/** Start times (UTC ISO) that are open: in the booking hours, far enough ahead, and clear of anything busy. */
export function openSlots(cfg: BookingSettings, busy: Busy[], now: number, limit = 400): string[] {
  const out: string[] = [];
  const earliest = now + cfg.noticeHours * 3_600_000;
  const today = DateTime.fromMillis(now, { zone: cfg.timezone }).startOf("day");
  for (let d = 0; d < cfg.daysAhead && out.length < limit; d++) {
    const day = today.plus({ days: d });
    if (!cfg.days.includes(day.weekday)) continue;
    const end = day.set(hm(cfg.end));
    for (let t = day.set(hm(cfg.start)); t.plus({ minutes: cfg.minutes }) <= end && out.length < limit; t = t.plus({ minutes: cfg.minutes })) {
      const s = t.toMillis();
      const e = s + cfg.minutes * 60_000;
      if (s < earliest) continue;
      if (busy.some((b) => b.start < e && b.end > s)) continue;
      out.push(t.toUTC().toISO()!);
    }
  }
  return out;
}

/** Is this start one of the open times? (The booking action's check.) */
export const isOpenSlot = (cfg: BookingSettings, busy: Busy[], now: number, startIso: string) => {
  const ms = Date.parse(startIso);
  return Number.isFinite(ms) && openSlots(cfg, busy, now).some((s) => Date.parse(s) === ms);
};
