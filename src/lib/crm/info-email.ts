import { clientFirstName } from "@/lib/crm/types";

// The info email: what staff send a prospect who asks "just send me an email". Short, no prices or
// promises, and one ask: book a 15-minute call on the booking page. Staff edit the subject and body in
// the admin (with placeholders), and can change it per send. Goes from a no-reply address. Pure.
// Two versions: "direct" for the person we spoke with, and "referral" for someone they sent us to (it opens
// with who referred us, the client's `reference`).

export const INFO_PLACEHOLDERS = ["{first_name}", "{company}", "{reference}", "{sender}", "{booking_link}", "{booking_button}"] as const;

export type InfoVersion = "direct" | "referral";

export const DEFAULT_INFO_SUBJECT = "More consultations for {company} from Meta ads";

export const DEFAULT_INFO_BODY = `Hi {first_name},

Thanks for taking my call today. Here's the short version, like you asked.

We help hair transplant clinics bring more of the right people to their consultation calendar from Facebook and Instagram, under the clinic's own name.

Meta's ad system, called Andromeda, now decides who sees an ad largely by matching many different creatives to many different people. Clinics running one or two ads for months usually get shown to fewer and fewer of the right people. We build and test a steady flow of new ads for {company}, stay inside Meta's health ad rules, and follow up with every inquiry within a minute so it turns into a booked consultation.

Whether that would make sense for you depends on your numbers, so instead of a generic pitch, I'd rather look at them with you. On a 15-minute call, we'll go over:

- Where {company} is now: how many consultations you see a month, where they come from, and what a new patient is worth to you
- Where you want to be in the next few months
- What's running today: your current ads, and how fast new inquiries get a call back
- How our process would work for you: fresh ad batches (owner-led videos plus image and video ads built from proven ads), Emma calling every new lead in about a minute, daily email follow-up for leads who aren't ready, and a referral program for patients whose procedure is complete
- An honest answer on whether we can help. If we don't think {company} needs us, we'll tell you and part ways
- If it's a fit, what getting started looks like

You'll leave with a clear picture of where your next consultations could come from, whether or not we work together.

Pick a time that works for you:

{booking_button}

Best,
{sender}`;

export const DEFAULT_REFERRAL_SUBJECT = "{reference} suggested I reach out about {company}";

export const DEFAULT_REFERRAL_BODY = `Hi {first_name},

{reference} suggested I reach out to you directly. We spoke today about how {company} brings in new consultations, and they said you're the right person to talk to.

We help hair transplant clinics bring more of the right people to their consultation calendar from Facebook and Instagram, under the clinic's own name.

Meta's ad system, called Andromeda, now decides who sees an ad largely by matching many different creatives to many different people. Clinics running one or two ads for months usually get shown to fewer and fewer of the right people. We build and test a steady flow of new ads for {company}, stay inside Meta's health ad rules, and follow up with every inquiry within a minute so it turns into a booked consultation.

Whether that would make sense for you depends on your numbers, so instead of a generic pitch, I'd rather look at them with you. On a 15-minute call, we'll go over:

- Where {company} is now: how many consultations you see a month, where they come from, and what a new patient is worth to you
- Where you want to be in the next few months
- What's running today: your current ads, and how fast new inquiries get a call back
- How our process would work for you: fresh ad batches (owner-led videos plus image and video ads built from proven ads), Emma calling every new lead in about a minute, daily email follow-up for leads who aren't ready, and a referral program for patients whose procedure is complete
- An honest answer on whether we can help. If we don't think {company} needs us, we'll tell you and part ways
- If it's a fit, what getting started looks like

You'll leave with a clear picture of where your next consultations could come from, whether or not we work together.

Pick a time that works for you:

{booking_button}

Best,
{sender}`;

/** Does this subject or message name the referrer? Then a send needs one. */
export const usesReference = (...texts: string[]) => texts.some((t) => t.includes("{reference}"));

export const INFO_CTA_LABEL = "Book a 15-minute call";
/** Where people can write to us, since the info email comes from a no-reply address. */
export const INFO_CONTACT_EMAIL = "anryhlabs@gmail.com";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const INK = "#0f172a";
const BODY = "#334155";
const MUTED = "#64748b";
const LINE = "#e2e8f0";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export type InfoVars = { firstName: string; company: string; reference: string; sender: string; bookingUrl: string };

/**
 * The placeholder values. In the "direct" version the email goes to the person we spoke with, which is the
 * client's `reference` when there is one ("Sarah at the front desk" → "Hi Sarah"); otherwise the contact.
 */
export function infoVars(client: { name: string | null; company: string | null; reference?: string | null }, sender: string, bookingUrl: string, version: InfoVersion = "referral"): InfoVars {
  const reference = client.reference?.trim() || null;
  const greet = version === "direct" && reference ? clientFirstName({ name: reference }) : clientFirstName(client);
  return { firstName: greet ?? "there", company: client.company?.trim() || "your clinic", reference: reference || "Your team", sender, bookingUrl };
}

/** Fills the placeholders; {booking_button} is left for the renderer to turn into the button. */
export function fill(text: string, v: InfoVars) {
  return text
    .replace(/\{first_name\}/g, v.firstName)
    .replace(/\{company\}/g, v.company)
    .replace(/\{reference\}/g, v.reference)
    .replace(/\{sender\}/g, v.sender)
    .replace(/\{booking_link\}/g, v.bookingUrl);
}

/**
 * The email from a subject and body (placeholders filled here). A paragraph that's just {booking_button}
 * becomes the booking button; with none, the button goes at the end.
 */
export function infoEmail(input: { subject: string; body: string; vars: InfoVars; from: string; unsubscribeUrl: string }) {
  const subject = fill(input.subject, input.vars).replace(/\s+/g, " ").trim();
  const paras = fill(input.body, input.vars)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paras.some((p) => p === "{booking_button}")) paras.push("{booking_button}");
  const url = input.vars.bookingUrl;
  const button = `<a href="${esc(url)}" style="display:inline-block;padding:14px 26px;border-radius:999px;font:600 15px/1 ${FONT};text-decoration:none;background:${INK};color:#ffffff;">${esc(INFO_CTA_LABEL)}</a>`;
  const linkify = (s: string) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" style="color:${INK};">${u}</a>`).replace(/\r?\n/g, "<br />");
  // A paragraph whose lines all start with "- " or "• " is a bulleted list
  const items = (p: string) => {
    const lines = p.split(/\r?\n/).map((l) => l.trim());
    return lines.every((l) => /^[-•*]\s+/.test(l)) ? lines.map((l) => l.replace(/^[-•*]\s+/, "")) : null;
  };
  const block = (p: string) => {
    if (p === "{booking_button}") return `<div style="margin:20px 0;">${button}</div>`;
    const list = items(p);
    if (list) return `<ul style="margin:0 0 14px;padding-left:20px;font:400 15px/1.6 ${FONT};color:${BODY};">${list.map((i) => `<li style="margin:0 0 6px;">${linkify(i)}</li>`).join("")}</ul>`;
    return `<p style="margin:0 0 14px;font:400 15px/1.6 ${FONT};color:${BODY};">${linkify(p)}</p>`;
  };
  const bodyHtml = paras.map(block).join("\n");
  const preview = paras.find((p) => p !== "{booking_button}" && !/^hi\b/i.test(p) && !items(p)) ?? subject;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light only" />
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f8fafc;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preview.slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:16px;">
        <tr>
          <td style="padding:28px 28px 8px;">
            <div style="font:600 14px/1 ${FONT};color:${MUTED};margin-bottom:18px;">${esc(input.from)}</div>
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 28px;">
            <div style="border-top:1px solid ${LINE};padding-top:16px;font:400 12px/1.6 ${FONT};color:#94a3b8;">
              Sent from a no-reply address, so replies aren&rsquo;t read. Questions? Email <a href="mailto:${INFO_CONTACT_EMAIL}" style="color:#64748b;">${INFO_CONTACT_EMAIL}</a>, or <a href="${esc(url)}" style="color:#94a3b8;">book a time</a>.<br />
              <a href="${esc(input.unsubscribeUrl)}" style="color:#94a3b8;">Unsubscribe</a>
            </div>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const text = [
    ...paras.map((p) => (p === "{booking_button}" ? `${INFO_CTA_LABEL}: ${url}` : items(p) ? items(p)!.map((i) => `• ${i}`).join("\n") : p)).flatMap((p) => [p, ""]),
    "--",
    "Sent from a no-reply address, so replies aren't read.",
    `Questions? Email ${INFO_CONTACT_EMAIL}, or book a time: ${url}`,
    `Unsubscribe: ${input.unsubscribeUrl}`,
  ].join("\n");

  return { subject, html, text };
}
