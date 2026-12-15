// Which address each CRM email comes from (professional or no-reply), and where replies and the copy go.
import assert from "node:assert/strict";
import { addressFor, noreplyProblem, readModes } from "../../src/lib/crm/email-from.ts";

assert.deepEqual(readModes(null), { info: "professional", followups: "professional", meetings: "professional" }, "nothing saved: all professional, as before");
assert.deepEqual(readModes({ meetings: "noreply", info: "bogus" }), { info: "professional", followups: "professional", meetings: "noreply" });

const home = { from: "dane@anryhlabs.com", replyTo: "dane@anryhlabs.com", noreply: "noreply@anryhlabs.com", modes: readModes({ meetings: "noreply" }) };
assert.deepEqual(addressFor(home, "info"), { from: "dane@anryhlabs.com", replyTo: "dane@anryhlabs.com", copyTo: "dane@anryhlabs.com", mode: "professional" });
assert.deepEqual(addressFor(home, "meetings"), { from: "noreply@anryhlabs.com", replyTo: null, copyTo: "dane@anryhlabs.com", mode: "noreply" }, "no-reply: no reply-to, copy still to the inbox");

// An agency with no reply-to of its own falls back to the CRM settings' reply-to, then its From address
const agency = { from: "jo@mail.acme.com", replyTo: null, noreply: null, modes: readModes({ info: "noreply" }) };
assert.equal(addressFor(agency, "info").from, "jo@mail.acme.com", "no-reply chosen but no address saved: professional");
assert.deepEqual(addressFor(agency, "followups", "team@acme.com"), { from: "jo@mail.acme.com", replyTo: "team@acme.com", copyTo: "team@acme.com", mode: "professional" });
assert.equal(addressFor(agency, "followups").copyTo, "jo@mail.acme.com");
assert.equal(addressFor({ ...agency, noreply: "noreply@mail.acme.com" }, "info", "team@acme.com").copyTo, "team@acme.com");

assert.equal(noreplyProblem("noreply@mail.acme.com", "jo@mail.acme.com"), null);
assert.match(noreplyProblem("noreply@acme.com", "jo@mail.acme.com")!, /mail\.acme\.com/, "must be the verified domain");
assert.match(noreplyProblem("jo@mail.acme.com", "Jo@mail.acme.com")!, /different/);
assert.match(noreplyProblem("not an address", "jo@mail.acme.com")!, /doesn't look right/);

console.log("ok: email from (professional or no-reply per email, replies, copy, domain check)");
