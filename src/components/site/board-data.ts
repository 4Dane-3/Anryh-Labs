// Sample activity for the switchboard demo. Everything here is illustrative: the changes mirror what Migz
// writes in an agent's dashboard, and the board is labelled as sample activity wherever it appears.

export type Kind = "video" | "image";

export type Ad = {
  id: string;
  name: string;
  kind: Kind;
  spend: number; // dollars per day (share of the daily budget)
  live: boolean;
  fresh?: boolean; // launched this loop: the label rolls in
};

export type SlipState = "applied" | "proposed" | "declined";

export type Slip = {
  id: number;
  title: string;
  reason: string;
  tag: string;
  state: SlipState;
};

export type DecisionId = "pause" | "move" | "hooks" | "hold";

export const DAILY_BUDGET = 70;
export const LAMPS = 10;

export const INITIAL_ADS: Ad[] = [
  { id: "a", name: "how a hairline is designed", kind: "video", spend: 18, live: true },
  { id: "c", name: "inside the clinic", kind: "image", spend: 20, live: true },
  { id: "x", name: "meet the surgeon", kind: "video", spend: 18, live: true },
  { id: "y", name: "free consultation", kind: "image", spend: 14, live: true },
  { id: "e", name: "open slot", kind: "video", spend: 0, live: false },
];

export const SETUP_SLIP: Omit<Slip, "id"> = {
  title: "Set up your consultations campaign",
  reason: "Targets adults within 25 miles of your clinic at $70/day, optimized for booked consultations.",
  tag: "launch",
  state: "applied",
};

type Decision = {
  tag: string;
  title: string;
  reason: string;
  /** Returns the ads after this decision is applied. */
  apply: (ads: Ad[]) => Ad[];
};

const set = (ads: Ad[], id: string, patch: Partial<Ad>) => ads.map((a) => (a.id === id ? { ...a, ...patch } : a));

export const DECISIONS: Record<DecisionId, Decision> = {
  pause: {
    tag: "creative",
    title: "Paused the “inside the clinic” image ad",
    reason: "Click-through rate was 0.41% after 2,100 impressions, a third of the other ads.",
    apply: (ads) => set(ads, "c", { live: false, spend: 0 }),
  },
  move: {
    tag: "budget",
    title: "Moved $20/day to the hairline design video",
    reason: "It books consultations at $58 each versus $94 for the rest of the campaign.",
    apply: (ads) => set(ads, "a", { spend: 38 }),
  },
  hooks: {
    tag: "creative",
    title: "Launched two new hooks on the winning video",
    reason: "Same body, new first three seconds: “What happens in a consultation…” and “How long does a transplant take…”.",
    apply: (ads) => {
      let next = set(ads, "a", { spend: 24 });
      next = set(next, "c", { name: "what happens in a consultation", kind: "video", live: true, spend: 7, fresh: true });
      next = set(next, "e", { name: "how long does it take", kind: "video", live: true, spend: 7, fresh: true });
      return next;
    },
  },
  hold: {
    tag: "budget",
    title: "Held budget steady",
    reason: "The new hooks are still in Meta’s learning phase, so no changes until they have more data.",
    apply: (ads) => ads,
  },
};

export type Beat =
  | { wait: number; kind: "call" }
  | { wait: number; kind: "decide"; id: DecisionId }
  | { wait: number; kind: "reset" };

export const BEATS: Beat[] = [
  { wait: 1500, kind: "call" },
  { wait: 2100, kind: "decide", id: "pause" },
  { wait: 2300, kind: "call" },
  { wait: 1700, kind: "decide", id: "move" },
  { wait: 2500, kind: "call" },
  { wait: 1900, kind: "decide", id: "hooks" },
  { wait: 2300, kind: "call" },
  { wait: 800, kind: "call" },
  { wait: 1700, kind: "decide", id: "hold" },
  { wait: 2700, kind: "call" },
  { wait: 4400, kind: "reset" },
];

/** What the board looks like with every beat applied: the resting picture for reduced motion. */
export function finishedState() {
  let ads = INITIAL_ADS;
  let calls = 2;
  const slips: Omit<Slip, "id">[] = [SETUP_SLIP];
  for (const beat of BEATS) {
    if (beat.kind === "call") calls += 1;
    if (beat.kind === "decide") {
      const d = DECISIONS[beat.id];
      ads = d.apply(ads);
      slips.push({ title: d.title, reason: d.reason, tag: d.tag, state: "applied" });
    }
  }
  return { ads, calls: Math.min(calls, LAMPS), slips: slips.map((s, i) => ({ ...s, id: i })) };
}
