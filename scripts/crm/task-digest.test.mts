// Pure checks for the 9 AM Pacific tasks digest: when it fires and what it says.
import assert from "node:assert/strict";
import { digestDay, digestText, type DigestTask } from "../../src/lib/crm/task-digest-core.ts";

// 9 AM Pacific in winter (PST, UTC-8) and summer (PDT, UTC-7); not at 8:59 or 10:00
assert.equal(digestDay(Date.parse("2026-12-11T17:00:00Z")), "2026-12-11");
assert.equal(digestDay(Date.parse("2026-12-11T17:59:00Z")), "2026-12-11");
assert.equal(digestDay(Date.parse("2026-12-11T16:59:00Z")), null);
assert.equal(digestDay(Date.parse("2026-12-11T18:00:00Z")), null);
assert.equal(digestDay(Date.parse("2027-07-01T16:15:00Z")), "2027-07-01", "PDT");
assert.equal(digestDay(Date.parse("2027-07-01T17:15:00Z")), null, "10 AM PDT");

const c = (id: string, company: string | null, name: string | null = null) => ({ id, company, name });
const tasks: DigestTask[] = [
  { title: "Send pricing", due_on: "2026-12-11", due_at: null, client: c("a", "Bosley Bellevue") },
  { title: "Call back the surgeon", due_on: "2026-12-11", due_at: "2026-12-11T23:00:00Z", client: c("b", null, "Dr. Lee") },
  { title: "Follow up on proposal", due_on: "2026-12-08", due_at: null, client: c("c", "Hair Restore <PDX>") },
  { title: "Tomorrow's task", due_on: "2026-12-12", due_at: null, client: c("d", "Later") },
];
const text = digestText(tasks, "2026-12-11", "https://anryhlabs.com")!;
const lines = text.split("\n");
assert.equal(lines[0], "☀️ 3 tasks due (Fri, Dec 11), 1 overdue");
assert.equal(lines[1], "*Today*");
assert.equal(lines[2], "• 3:00 PM · Call back the surgeon · <https://anryhlabs.com/crm/clients/b|Dr. Lee>", "timed tasks first, in Pacific time");
assert.equal(lines[3], "• Send pricing · <https://anryhlabs.com/crm/clients/a|Bosley Bellevue>");
assert.equal(lines[4], "*Overdue*");
assert.equal(lines[5], "• Follow up on proposal · <https://anryhlabs.com/crm/clients/c|Hair Restore PDX> · was due Tue, Dec 8", "Slack link characters are stripped");
assert.ok(!text.includes("Tomorrow"), "future tasks are left out");

assert.equal(digestText([tasks[3]], "2026-12-11", "x"), null, "nothing due, no message");
assert.equal(digestText([], "2026-12-11", "x"), null);

// A long list stops at 40 lines and counts the rest
const many: DigestTask[] = Array.from({ length: 60 }, (_, i) => ({ title: `Task ${String(i).padStart(2, "0")}`, due_on: "2026-12-11", due_at: null, client: null }));
const long = digestText(many, "2026-12-11", "x")!.split("\n");
assert.equal(long[0], "☀️ 60 tasks due (Fri, Dec 11)");
assert.equal(long.length, 1 + 40 + 1);
assert.equal(long.at(-1), "…and 21 more in the CRM.");

console.log("crm task digest: ok");
