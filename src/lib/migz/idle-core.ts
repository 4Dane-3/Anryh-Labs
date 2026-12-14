// When Migz has nothing to watch, as a pure function so the rule is unit-tested. An idle account gets no
// scheduled reviews, health scans or check-ins, so nothing is read from Meta until ads run again.

export type IdleFacts = {
  adsPaused: boolean; // staff switched the ads off
  ended: boolean; // the campaign's last day is over
  liveAdsets: number; // ad sets switched on in a campaign that isn't retired
  batch: { over: boolean } | null; // the active batch, and whether its last day is over
};

export function isIdle(f: IdleFacts) {
  if (f.liveAdsets > 0) return false; // ads can spend (or still need pausing)
  if (f.batch?.over) return false; // a review closes the batch and returns its unspent money
  if (f.adsPaused) return true;
  // A running batch, or ads waiting on funds, get picked up by the next review
  return !f.batch && f.ended;
}
