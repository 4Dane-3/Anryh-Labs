// Pure checks for the CRM follow-up emails: the schedule (9:00 local, weekdays), who's blocked, and the email.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { blockedReason, builtInEmails, cleanEmails, DEFAULT_OFFER, DEFAULT_PROCESS, firstMorning, followUpEmail, nextSendAt, processSteps } from "../../src/lib/crm/followups.ts";

const LA = "America/Los_Angeles";
const at = (iso: string) => new Date(iso);
const local = (d: Date) => d.toLocaleString("en-US", { timeZone: LA, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Mon Nov 9 2026, 2:15pm LA
const mon = at("2026-11-09T22:15:00Z");
assert.equal(local(nextSendAt(mon, "daily", LA)), "Tue, Nov 10, 9:00 AM");
assert.equal(local(nextSendAt(mon, "every_2_days", LA)), "Wed, Nov 11, 9:00 AM");
assert.equal(local(nextSendAt(mon, "twice_monthly", LA)), "Tue, Nov 24, 9:00 AM");
// Fri -> daily lands Sat -> Monday
const fri = at("2026-11-13T17:00:00Z");
assert.equal(local(nextSendAt(fri, "daily", LA)), "Mon, Nov 16, 9:00 AM");
assert.equal(local(nextSendAt(fri, "every_2_days", LA)), "Mon, Nov 16, 9:00 AM");
// First morning: before 9 -> today 9:00; after -> next weekday
assert.equal(local(firstMorning(at("2026-11-10T15:00:00Z"), LA)), "Tue, Nov 10, 9:00 AM"); // 7am LA
assert.equal(local(firstMorning(mon, LA)), "Tue, Nov 10, 9:00 AM");
assert.equal(local(firstMorning(fri, LA)), "Mon, Nov 16, 9:00 AM"); // Fri 9am exactly has passed
// DST change (Nov 1 2026): still 9:00 local
assert.equal(local(nextSendAt(at("2026-10-30T20:00:00Z"), "daily", LA)), "Mon, Nov 2, 9:00 AM");

// Who's blocked
assert.equal(blockedReason({ email: null, status: "lead" }), "No email address");
assert.equal(blockedReason({ email: "a@b.co", status: "lead", unsubscribed_at: "2026-11-01" }), "They unsubscribed");
assert.equal(blockedReason({ email: "a@b.co", status: "client" }), "They're a client now");
assert.equal(blockedReason({ email: "a@b.co", status: "contacted" }, true), "They have a meeting coming up");
assert.equal(blockedReason({ email: "a@b.co", status: "meeting" }), null, "a meeting that's passed doesn't block");
assert.equal(blockedReason({ email: "a@b.co", status: "lost" }, false, "every_2_days"), "Marked lost (only the Monthly retainer can run)");
assert.equal(blockedReason({ email: "a@b.co", status: "lost" }, false, "monthly"), null, "lost prospects can get the retainer");
assert.equal(blockedReason({ email: "a@b.co", status: "lost", unsubscribed_at: "x" }, false, "monthly"), "They unsubscribed");
assert.equal(blockedReason({ email: "a@b.co", status: "contacted" }), null);

// Process lines
assert.deepEqual(processSteps("1. Launch: ads\n- Call: fast\n\nPlain step"), [{ title: "Launch", body: "ads" }, { title: "Call", body: "fast" }, { title: "Plain step", body: "" }]);

// The email: openers rotate, the last asks to keep in touch, offer/process/unsubscribe/address are in every one
const copy = { offer: DEFAULT_OFFER, process: DEFAULT_PROCESS, ctaUrl: "https://cal.com/anryh/intro", ctaLabel: "Book a 15-minute call", postalAddress: "123 Main St, Seattle, WA 98101" };
// Anryh Labs' own (home) sequence: 5 hair clinic openers; every other agency gets 3 neutral ones
const mk = (step: number, total = 6, home = true) => followUpEmail({ step, total, home, from: "Anryh Labs", client: { name: "Dr. Alex Rivera", company: "Rivera Hair Clinic" }, copy, unsubscribeUrl: "https://x.test/unsubscribe/abc" });
const subjects = [1, 2, 3, 4, 5, 6].map((s) => mk(s).subject);
assert.equal(new Set(subjects).size, 6, "home: 5 different openers, then the last note");
assert.equal(subjects[0], "A quick intro from Anryh Labs");
assert.equal(subjects[5], "Should I keep in touch?");
assert.ok(!subjects.some((s) => /roof|inspection/i.test(s)), "no roofing left in Anryh Labs' subjects");
const agencySubjects = [1, 2, 3, 4, 5, 6].map((s) => mk(s, 6, false).subject);
assert.equal(new Set(agencySubjects).size, 4, "other agencies: 3 rotating openers (4 and 5 repeat 1 and 2), 6 is the last note");
assert.deepEqual(agencySubjects.slice(0, 3), ["A quick intro from Anryh Labs", "How we'd work together", "Still a fit for Rivera Hair Clinic?"]);
assert.deepEqual(agencySubjects.slice(3, 5), agencySubjects.slice(0, 2));
assert.ok(!agencySubjects.some((s) => /transplant|consultation/i.test(s)), "no hair clinic claims in another agency's subjects");
assert.ok(!mk(2, 6, false).html.includes("Andromeda") && !mk(1, 6, false).html.includes("We work only with"), "no hair clinic openers for other agencies");
// The first one, right after the info email, just says who we are: the offer, no process
const intro = mk(1);
assert.ok(intro.html.includes("Who we are") && intro.html.includes("hair transplant clinics") && !intro.html.includes("How it works") && !intro.text.includes("HOW IT WORKS"));
for (const s of [1, 2, 6]) {
  const e = mk(s);
  for (const needle of ["Hi Dr. Rivera", "hair transplant clinics", "Meta's health ad rules", "https://cal.com/anryh/intro", "Unsubscribe", "123 Main St"]) {
    assert.ok(e.html.includes(needle) && e.text.includes(needle.replace("Unsubscribe", "Unsubscribe:")), `#${s} has ${needle}`);
  }
}
for (const s of [2, 3, 4, 5, 6]) assert.ok(mk(s).html.includes("Book the consultation") && mk(s).text.includes("HOW IT WORKS"), `#${s} has the process`);
assert.ok(!/roof|inspection|guarantee/i.test(DEFAULT_OFFER + DEFAULT_PROCESS), "the built-in pitch is hair clinics only");
// An agency's own emails: in order, placeholders filled, process only where ticked, then the built-in last note
const own = [
  { subject: "Hello from {agency}", heading: "", opening: "Hi {first_name}, we're {agency}. We help {company} grow.", process: false },
  { subject: "How {company} could grow", heading: "Our way", opening: "Hi {first_name}, here's how we work.", process: true },
];
const om = (step: number, total = 4) => followUpEmail({ step, total, home: false, from: "Bright Dental Marketing", client: { name: "Sam Lee", company: "Lee Dental" }, copy: { ...copy, emails: own }, unsubscribeUrl: "u" });
assert.deepEqual([1, 2, 3, 4].map((s) => om(s).subject), ["Hello from Bright Dental Marketing", "How Lee Dental could grow", "Hello from Bright Dental Marketing", "Should I keep in touch?"]);
assert.ok(om(1).html.includes("Hi Sam, we&#39;re Bright Dental Marketing") || om(1).html.includes("Hi Sam, we're Bright Dental Marketing"), "opening filled in");
assert.ok(om(1).html.includes(">Hello from Bright Dental Marketing</h1>"), "no heading = the subject");
assert.ok(!om(1).text.includes("HOW IT WORKS") && om(2).text.includes("HOW IT WORKS") && om(2).html.includes(">Our way</h1>"));
assert.ok(!om(1).html.includes("{"), "no placeholders left");
assert.equal(cleanEmails([{ subject: " x ", opening: "" }, { subject: "a", opening: "b" }, null, "junk"]).length, 1, "drops half-written emails and junk");
assert.equal(cleanEmails(Array.from({ length: 20 }, () => ({ subject: "a", opening: "b" }))).length, 8);
assert.equal(builtInEmails(true)[0].subject, "A quick intro from {agency}");
assert.equal(builtInEmails(true)[0].process, false);
assert.equal(builtInEmails(false).length, 3);
// The built-in ones, used as an agency's own, give the same email
assert.equal(followUpEmail({ step: 2, total: 6, home: true, from: "Anryh Labs", client: { name: "Dr. Alex Rivera", company: "Rivera Hair Clinic" }, copy: { ...copy, emails: builtInEmails(true) }, unsubscribeUrl: "https://x.test/unsubscribe/abc" }).html, mk(2).html);

// A company-only client gets "Hi there"; no button without a link
const co = followUpEmail({ step: 1, total: 3, home: false, from: "Anryh Labs", client: { name: null, company: null }, copy: { ...copy, ctaUrl: null }, unsubscribeUrl: "u" });
assert.ok(co.html.includes("Hi there") && !co.html.includes("Book a 15-minute call"));
// HTML escapes what staff type
const x = followUpEmail({ step: 1, total: 1, home: false, from: "A<b>", client: { name: "<script>", company: "X" }, copy: { ...copy, offer: "<img src=x onerror=alert(1)>" }, unsubscribeUrl: "u" });
assert.ok(!x.html.includes("<script>") && !x.html.includes("<img src=x"));

// Monthly retainer: a calendar month later at 9:00 (weekend -> Monday), rotating notes, never the "last" one
assert.equal(local(nextSendAt(mon, "monthly", LA)), "Wed, Dec 9, 9:00 AM");
assert.equal(local(nextSendAt(at("2026-12-07T17:00:00Z"), "monthly", LA)), "Thu, Jan 7, 9:00 AM");
assert.equal(local(nextSendAt(at("2026-10-10T17:00:00Z"), "monthly", LA)), "Tue, Nov 10, 9:00 AM"); // Nov 10 2026 is a Tuesday
assert.equal(local(nextSendAt(at("2026-11-14T17:00:00Z"), "monthly", LA)), "Mon, Dec 14, 9:00 AM"); // Dec 14 is a Monday
const mo = (step: number, home = true) => followUpEmail({ step, total: 6, cadence: "monthly", home, from: "Anryh Labs", client: { name: "Alex Rivera", company: "Rivera Hair Clinic" }, copy, unsubscribeUrl: "https://x.test/u" });
const moSubjects = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => mo(s).subject);
assert.equal(new Set(moSubjects).size, 4, "four monthly notes that repeat");
assert.equal(new Set([1, 2, 3, 4].map((s) => mo(s, false).subject)).size, 2, "other agencies: two neutral monthly notes");
assert.ok(!moSubjects.includes("Should I keep in touch?"));
assert.ok(mo(6).html.includes("once a month") && mo(1).html.includes("hair transplant clinics") && mo(1).html.includes("Unsubscribe"));
assert.ok(mo(1).text.includes("Whenever the timing's right"));

writeFileSync(process.env.OUT ?? "/dev/null", mk(1).html);
console.log("followups: all checks passed");
