// Pure checks for the info email and meeting emails: who they greet, and that they look like a normal email.
import assert from "node:assert/strict";
import { DEFAULT_INFO_BODY, DEFAULT_REFERRAL_BODY, infoEmail, infoVars } from "../../src/lib/crm/info-email.ts";
import { meetingIcs } from "../../src/lib/crm/ics.ts";
import { meetingPhone, phoneLink } from "../../src/lib/crm/phone-meeting.ts";
import { inviteEmail, type InviteKind } from "../../src/lib/crm/invite-email.ts";

const DECORATED = /<table|<h1|<img|border|background/;
const rejali = { name: "Dr. Rejali", company: "Dr. Rejali Hair & Skin Institute", reference: "Abby" };

// The contact is greeted in both versions, even when we spoke with someone else
for (const v of ["direct", "referral"] as const) assert.equal(infoVars(rejali, "Dane", "u", v).firstName, "Dr. Rejali");
// No contact name: the person we spoke with, but never the referrer in a referral email
assert.equal(infoVars({ ...rejali, name: null, reference: "Sarah at the front desk" }, "Dane", "u", "direct").firstName, "Sarah");
assert.equal(infoVars({ ...rejali, name: null }, "Dane", "u", "referral").firstName, "there");
assert.equal(infoVars({ name: null, company: null }, "Dane", "u", "direct").firstName, "there");

const info = (body: string) => infoEmail({ subject: "For {company}", body, vars: infoVars(rejali, "Dane", "https://x.test/book/1", "referral"), from: "Anryh Labs", unsubscribeUrl: "https://x.test/u", contact: "hi@x.test" });
for (const body of [DEFAULT_INFO_BODY, DEFAULT_REFERRAL_BODY]) {
  const e = info(body);
  assert.equal(e.subject, "For Dr. Rejali Hair & Skin Institute");
  assert.ok(e.text.startsWith("Hi Dr. Rejali,\n\n"));
  assert.ok(!DECORATED.test(e.html) && !/\{[a-z_]+\}/.test(e.html + e.text));
  assert.ok(e.html.includes('<a href="https://x.test/book/1">Book a 15-minute call</a>') && e.text.includes("Book a 15-minute call: https://x.test/book/1"));
  assert.ok(e.html.includes("<ul") && e.html.includes("https://x.test/u") && e.text.includes("Unsubscribe: https://x.test/u"));
}
assert.ok(info("Hello").html.includes("Book a 15-minute call"), "the link goes at the end when it's left out");
const odd = info('<script>x</script> see https://a.test/?a=1&b="2. Or https://b.test.');
assert.ok(!odd.html.includes("<script>") && odd.html.includes('<a href="https://b.test">https://b.test</a>.'));

const meet = (kind: InviteKind, status = "scheduled", url = "https://zoom.test/j/1?pwd=2") =>
  inviteEmail({ kind, from: "Anryh Labs", client: { name: "Dr. Rejali" }, confirmUrl: "https://x.test/meet/1", meeting: { title: "Intro call", starts_at: "2026-12-22T18:00:00Z", ends_at: "2026-12-22T18:15:00Z", timezone: "America/Los_Angeles", meeting_url: url, meeting_details: null, description: "Your numbers", status } });
for (const kind of ["invite", "update", "reminder", "nudge", "hour", "cancel", "rebook"] as const) {
  const e = meet(kind);
  assert.ok(e.text.startsWith("Hi Dr. Rejali,\n\n") && !DECORATED.test(e.html), kind);
  assert.equal(e.html.includes("https://x.test/meet/1"), kind !== "hour" && kind !== "cancel", `${kind}: confirm or rebook link`);
  assert.equal(e.html.includes("https://zoom.test/j/1?pwd=2"), kind !== "cancel" && kind !== "rebook", `${kind}: join link`);
}
assert.ok(!meet("reminder", "confirmed").text.includes("https://x.test/meet/1"), "nothing to confirm once they have");
assert.ok(meet("update").text.includes("have changed"));

// ---------- Appointments by phone ----------
for (const typed of ["(206) 555-0100", "206.555.0100", "+1 206 555 0100"]) assert.equal(phoneLink(typed), "tel:+12065550100", typed);
assert.equal(phoneLink("206-555-0100 ext. 12"), "tel:+12065550100;ext=12");
assert.equal(phoneLink("+44 20 7946 0000"), "tel:+442079460000");
for (const bad of ["", "555-0100", "https://zoom.us/j/12065550100x", "call me"]) assert.equal(phoneLink(bad), null, bad);
assert.equal(meetingPhone("tel:+12065550100;ext=12"), "(206) 555-0100 ext. 12");
assert.equal(meetingPhone("tel:+442079460000"), "+442079460000");
assert.ok(!meetingPhone("https://zoom.us/j/1") && !meetingPhone(null));
for (const kind of ["invite", "update", "reminder", "nudge", "hour", "cancel", "rebook"] as const) {
  const e = meet(kind, "invited", "tel:+12065550100");
  assert.ok(!/Join:|tel:|the link for|your meeting/.test(e.text), `${kind}: nothing to join`);
  assert.equal(e.text.includes("we'll call you at (206) 555-0100"), kind !== "cancel" && kind !== "rebook", kind);
}
const ics = (url: string) => meetingIcs({ id: "1", title: "Call", starts_at: "2026-12-22T18:00:00Z", ends_at: "2026-12-22T18:15:00Z", meeting_url: url, meeting_details: null, description: null, sequence: 0 }, { name: "A", email: null });
assert.ok(ics("tel:+12065550100").includes("LOCATION:Phone call: (206) 555-0100") && !/URL:|Join/.test(ics("tel:+12065550100")));
assert.ok(ics("https://zoom.test/j/1").includes("URL:https://zoom.test/j/1"));
console.log("plain emails: all checks passed");
