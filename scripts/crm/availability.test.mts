// Client availability: which days each choice covers, and reading a spreadsheet's wording.
import assert from "node:assert/strict";
import { availableOn, parseAvailability } from "../../src/lib/crm/types.ts";
import { guessField } from "../../src/lib/crm/csv.ts";

assert.ok(availableOn("weekends", [6]) && availableOn("any", [6]) && availableOn("saturday", [6]));
assert.ok(!availableOn("weekdays", [6]) && !availableOn("sunday", [6]) && !availableOn(null, [6]));
assert.ok(availableOn("weekdays", [1]) && !availableOn("weekends", [1]));

const cases: [string, string | null][] = [
  ["Weekdays only", "weekdays"], ["Mon-Fri", "weekdays"], ["Monday to Friday", "weekdays"],
  ["Weekends", "weekends"], ["Sat & Sun", "weekends"], ["Saturday", "saturday"], ["Sunday only", "sunday"],
  ["Any day", "any"], ["7 days a week", "any"], ["Mon-Sun", "any"], ["Weekdays and weekends", "any"],
  ["Tue and Thu", null], ["Mon-Fri, Sat", null], ["Not weekends", null], ["closed Sunday", null], ["", null], ["call after lunch", null],
];
for (const [text, want] of cases) assert.equal(parseAvailability(text), want, text);
assert.equal(guessField("Availability"), "availability");
assert.equal(guessField("Call Days"), "availability");
assert.equal(guessField("Status"), "status");
console.log("crm availability: ok");
