// Pure checks for what the CRM fills in by itself: tasks an email settles, "Called", details from a call, the city.
import assert from "node:assert/strict";
import { answerColumn, calledValues, cityOf, columnValue, detailChanges, emailSettles, rang, type CallDetails, type DetailsClient } from "../../src/lib/crm/auto-core.ts";
import { DEFAULT_INFO_BODY, DEFAULT_REFERRAL_BODY, infoEmail, infoVars } from "../../src/lib/crm/info-email.ts";
import type { CrmColumn } from "../../src/lib/crm/types.ts";

// Tasks
for (const t of ["Send a follow-up email", "Send follow-up email to Dr. Lee", "Email Dr. Lee the info", "Follow up with Lee Clinic", "Follow-up email", "Send them more info", "E-mail the overview"]) assert.ok(emailSettles(t) && emailSettles(t, true), t);
for (const t of ["Call Dr. Lee", "Follow up by phone", "Follow-up call with Sam", "Send proposal to Lee", "Send the contract", "Get Dr. Lee's email address", "Call back about the email", "Send a meeting invite", "Check in with Lee", "Text Sam"]) assert.ok(!emailSettles(t), t);
assert.ok(emailSettles("Email Dr. Lee the before/after examples") && !emailSettles("Email Dr. Lee the before/after examples", true), "an automatic email doesn't cover a specific ask");
assert.ok(!emailSettles("Send them pricing", true));

// Called
assert.deepEqual(["completed", "no-answer", "busy", "failed", "canceled", null].map(rang), [true, true, true, false, false, false]);
const col = (id: string, label: string, type: CrmColumn["type"], options: string[] = []): CrmColumn => ({ id, label, type, options: options.map((value) => ({ value, color: "neutral" })), position: 0 });
const response = col("r", "Response", "select", ["Said yes", "Said maybe", "Said no"]);
const cols = [response, col("k", "Called", "checkbox"), col("s", "Call status", "select", ["Not called", "Called", "Voicemail"]), col("c", "City", "text"), col("m", "Runs Meta ads", "select", ["Yes", "No"]), col("n", "Consults a month", "number")];
assert.deepEqual(calledValues(cols, {}), { k: true, s: "Called" });
assert.deepEqual(calledValues(cols, { k: true, s: "Voicemail" }), {}, "a choice someone made stays");
assert.deepEqual(calledValues(cols, { k: true, s: "Not called" }), { s: "Called" });

// Details
assert.equal(answerColumn(cols)?.id, "r");
assert.equal(answerColumn([cols[4]]), undefined, "a plain yes/no question isn't their answer");
assert.equal(columnValue(cols[5], "about 40"), null);
assert.equal(columnValue(cols[5], "40"), 40);
assert.equal(columnValue(cols[4], "yes"), "Yes");
const now = Date.parse("2026-12-16T18:30:00Z");
const callStartedAt = "2026-12-16T18:00:00Z";
const base: DetailsClient = { name: null, email: null, reference: null, status: "called", callback_at: null, custom: {}, updated_at: "2026-12-10T00:00:00Z" };
const said = (d: Partial<CallDetails>): CallDetails => ({ answer: "none", contact_name: "", email: "", referred_by: "", fields: [], ...d });
const run = (client: Partial<DetailsClient>, d: Partial<CallDetails>, callbackAt: string | null = null) => detailChanges({ client: { ...base, ...client }, columns: cols, details: said(d), callStartedAt, callbackAt, now });

const no = run({}, { answer: "no", contact_name: "Dr. Lee", email: "Lee@Clinic.com", fields: [{ column_id: "n", value: "40" }, { column_id: "c", value: "Austin" }, { column_id: "zzz", value: "x" }] });
assert.deepEqual(no.custom, { r: "Said no", n: 40, c: "Austin" });
assert.equal(no.fields.status, "lost");
assert.equal(no.fields.name, "Dr. Lee");
assert.equal(no.fields.email, "lee@clinic.com");
assert.ok(no.lost);
const typed = run({ name: "Dana", email: "d@x.com", custom: { c: "Dallas" } }, { contact_name: "Dr. Lee", email: "l@x.com", fields: [{ column_id: "c", value: "Austin" }] });
assert.deepEqual([typed.fields, typed.custom, typed.lines], [{}, {}, []], "what someone typed is never replaced");
for (const status of ["client", "meeting", "lost"] as const) assert.ok(!("status" in run({ status }, { answer: "no" }).fields), status);
assert.equal(run({ custom: { r: "Said maybe" } }, { answer: "no" }).custom.r, "Said no", "the newest call wins");
assert.ok(!("r" in run({ custom: { r: "Said maybe" }, updated_at: "2026-12-16T18:10:00Z" }, { answer: "no" }).custom), "unless someone set it since");
assert.ok(!run({ status: "callback", updated_at: "2026-12-16T18:10:00Z" }, { answer: "no" }).lost);
assert.deepEqual(run({}, {}).lines, [], "a voicemail changes nothing");
assert.equal(run({}, { email: "lee at clinic" }).fields.email, undefined);
const cb = run({}, { answer: "maybe" }, "2026-12-17T20:00:00Z");
assert.deepEqual([cb.fields.status, cb.fields.callback_at, cb.custom.r], ["callback", "2026-12-17T20:00:00Z", "Said maybe"]);
assert.equal(run({}, { answer: "maybe" }, "2026-12-16T18:00:00Z").fields.status, undefined, "not for a time that's gone");
assert.equal(run({}, { answer: "no" }, "2026-12-17T20:00:00Z").fields.status, "lost");

// City in the info email
assert.equal(cityOf(cols, { c: " Austin " }), "Austin");
for (const v of ["", "N/A", "Not listed", "-", null]) assert.equal(cityOf(cols, { c: v }), null);
for (const body of [DEFAULT_INFO_BODY, DEFAULT_REFERRAL_BODY]) {
  const mail = (city: string | null) => infoEmail({ subject: "x", body, vars: infoVars({ name: "Dr. Lee", company: "Lee Clinic", city }, "Dane", "https://x.test/b"), from: "A", unsubscribeUrl: "https://x.test/u" }).text;
  assert.match(mail("Austin"), /one hair transplant clinic per city\. .*another clinic in Austin,/);
  assert.match(mail(null), /another clinic in your city,/);
}
console.log("auto: all checks passed");
