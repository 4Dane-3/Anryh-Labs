// What Anryh Labs charges. Shown on the site, in the structured data and in llms.txt, so change it here only.
//
// Life insurance agents (not sold any more, but their pages and accounts still use this): no monthly fee.
// An agent adds ad funds to their account; we keep 20% of what they add, and the rest is their ad budget. Once the total they've added passes $20,000, the fee on everything after that is 12%
// (the first $20,000 always stays at 20%). The dashboard charges the same way (src/lib/campaign.ts); keep the
// two in step. A one-time setup fee comes first.

import { MIN_DEPOSIT_CENTS, SETUP_FEE_CENTS } from "@/lib/campaign";

export const SETUP_FEE = SETUP_FEE_CENTS / 100;
export const MIN_FUNDS = MIN_DEPOSIT_CENTS / 100;

// `upTo` is where the slice ends (the last has none); each slice starts where the one before ended, counting
// everything the agent has added in all
export const TIERS = [
  { upTo: 20000, rate: 0.2 },
  { upTo: null, rate: 0.12 },
] as const;

export const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
export const pct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

const startOf = (i: number) => (i === 0 ? 0 : TIERS[i - 1].upTo!);

/** The part of what an agent adds that a tier covers, in words: "the first $20,000 you add", "everything you add after that". */
export function sliceLabel(i: number) {
  const t = TIERS[i];
  if (t.upTo === null) return "everything you add after that";
  return i === 0 ? `the first ${usd(t.upTo)} you add` : `the next ${usd(t.upTo - startOf(i))} you add`;
}

/** The fee, what's left for ads, and how it adds up slice by slice; null below the minimum. */
export function feeFor(funds: number) {
  if (!Number.isFinite(funds) || funds < MIN_FUNDS) return null;
  const slices = TIERS.map((t, i) => {
    const amount = Math.max(0, Math.min(funds, t.upTo ?? Infinity) - startOf(i));
    return { rate: t.rate, amount, fee: Math.round(amount * t.rate), label: sliceLabel(i) };
  }).filter((s) => s.amount > 0);
  const fee = slices.reduce((sum, s) => sum + s.fee, 0);
  return { slices, fee, adBudget: funds - fee, effectiveRate: fee / funds };
}

/** The amount used in worked examples */
export const EXAMPLE_FUNDS = 25000;

/** "20% of the first $20,000 you add and 12% of everything you add after that" */
export const RATES_IN_WORDS = (() => {
  const parts = TIERS.map((t, i) => `${pct(t.rate)} of ${sliceLabel(i)}`);
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
})();

/** One sentence on how the drop works, with a worked example. */
export const HOW_IT_ADDS_UP = (() => {
  const e = feeFor(EXAMPLE_FUNDS)!;
  const line = TIERS[0].upTo;
  return `the total counts everything you've added so far, across all your deposits. the moment it passes ${usd(line)}, the fee on every dollar after that is ${pct(TIERS[1].rate)}; the first ${usd(line)} always stays at ${pct(TIERS[0].rate)}. for example, adding ${usd(EXAMPLE_FUNDS)} in all costs ${usd(e.fee)} (${pct(Math.round(e.effectiveRate * 1000) / 1000)} overall) and puts ${usd(e.adBudget)} into your ads.`;
})();

/** The one-paragraph answer used on the pricing page, the home page and llms.txt. */
export const PRICING_SUMMARY =
  `no monthly fee. there is a one-time ${usd(SETUP_FEE)} setup fee, then we keep a percentage of the ad funds you add: ${RATES_IN_WORDS}. ` +
  `${HOW_IT_ADDS_UP} the minimum is ${usd(MIN_FUNDS)}. the percentage covers operations, creative generation and automation, so there are no extra charges for the ads migz ai makes or the work of running them. the rest of what you add is your ad budget.`;

// Hair transplant clinics (what we sell now): the one-time setup fee, then a revenue share instead of a monthly fee. The
// percentage is agreed with each clinic, so the site doesn't quote one. Ad spend is separate (Meta bills their card).
// Client Setup doesn't match yet: its checkout still charges MIGZ_MONTHLY_CENTS a month (src/lib/stripe.ts).
export const CLINIC_MIN_AD_SPEND = 2000; // a month
export const CLINIC_INBOUND_MONTHLY = 250;
export const CLINIC_PRICING_SUMMARY = `a one-time ${usd(SETUP_FEE)} setup fee, then a revenue share instead of a monthly fee. we agree the share with you before anything starts. that covers your meta ads, the videos and images, and emma, the ai assistant who calls every inquiry and books the consultation. your ad spend is separate: at least ${usd(CLINIC_MIN_AD_SPEND)} a month, billed by meta straight to your clinic's own card.`;

export const CLINIC_COVERED = [
  { title: "your ads, run every day", text: "migz ai reads the results several times a day, moves budget to the ads that book, pauses the ones that don't and launches fresh ads every two weeks." },
  { title: "videos and images, made for you", text: "built around your surgeon, your credentials and your offer. you approve every video before it runs." },
  { title: "emma", text: "calls every inquiry within about a minute between 8am and 8pm their time, books the consultation and calls back the ones who miss her." },
  { title: "your booking page", text: "on your own web address, in your clinic's fonts and colours, with confirmations and reminders." },
  { title: "a live dashboard", text: "spend, bookings and cost per booked consultation, and every change migz ai made and why." },
] as const;

export const CLINIC_NOT_COVERED = [
  "the ad spend itself, which meta bills to your card. we never touch it or take a cut",
  "the consultation, the procedure and any medical advice, which stay with your team",
  "any promised number of consultations or patients. nobody can honestly promise one",
];
