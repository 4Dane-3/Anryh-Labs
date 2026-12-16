import { plainEmail, type PlainBlock } from "@/lib/crm/plain-email";
import { clientFirstName } from "@/lib/crm/types";

// The info email: what staff send a prospect who asks "just send me an email". Short, no prices or
// promises, and one ask: book a 15-minute call on the booking page. Staff edit the subject and body in
// the admin (with placeholders), and can change it per send. Goes from a real address people can reply to. Pure.
// Two versions: "direct" for the person we spoke with, and "referral" for someone they sent us to (it opens
// with who referred us, the client's `reference`).

export const INFO_PLACEHOLDERS = ["{first_name}", "{company}", "{city}", "{reference}", "{sender}", "{booking_link}", "{booking_button}"] as const;

export type InfoVersion = "direct" | "referral";

export const DEFAULT_INFO_SUBJECT = "More consultations for {company} from Meta ads";

export const DEFAULT_INFO_BODY = `Hi {first_name},

Thanks for taking my call today. Here's the short version, like you asked.

We help hair transplant clinics bring more of the right people to their consultation calendar from Facebook and Instagram, under the clinic's own name.

Meta's ad system, called Andromeda, now decides who sees an ad largely by matching many different creatives to many different people. Clinics running one or two ads for months usually get shown to fewer and fewer of the right people. We build and test a steady flow of new ads for {company}, stay inside Meta's health ad rules, and follow up with every inquiry within a minute so it turns into a booked consultation.

Whether that would make sense for you depends on your numbers, so instead of a generic pitch, I'd rather look at them with you. On a 15-minute call, we'll go over:

- Where {company} is now: how many consultations you see a month, where they come from, and what a new patient is worth to you.
- Where you want to be in the next few months.
- What's running today: your current ads, and how fast new inquiries get a call back.
- How our process would work for you.
- An honest answer on whether we can help. If we don't think {company} needs us, we'll tell you and part ways.
- If it's a fit, what getting started looks like.

You'll leave with a clear picture of where your next consultations could come from, whether or not we work together.

We only partner with one hair transplant clinic per city. If we work together, we won't take on another clinic in {city}, so you'll never compete with another client of ours.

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

- Where {company} is now: how many consultations you see a month, where they come from, and what a new patient is worth to you.
- Where you want to be in the next few months.
- What's running today: your current ads, and how fast new inquiries get a call back.
- How our process would work for you.
- An honest answer on whether we can help. If we don't think {company} needs us, we'll tell you and part ways.
- If it's a fit, what getting started looks like.

You'll leave with a clear picture of where your next consultations could come from, whether or not we work together.

We only partner with one hair transplant clinic per city. If we work together, we won't take on another clinic in {city}, so you'll never compete with another client of ours.

Pick a time that works for you:

{booking_button}

Best,
{sender}`;

/** Does this subject or message name the referrer? Then a send needs one. */
export const usesReference = (...texts: string[]) => texts.some((t) => t.includes("{reference}"));

export const INFO_CTA_LABEL = "Book a 15-minute call";
/** Where people can write to Anryh Labs (Dane's inbox, the same address the email comes from). Other agencies use their reply-to. */
export const INFO_CONTACT_EMAIL = "dane@anryhlabs.com";

export type InfoVars = { firstName: string; company: string; city: string; reference: string; sender: string; bookingUrl: string };

/**
 * The placeholder values. The greeting is the client's contact, the person the email is for. Only with no
 * contact name does the "direct" version greet who we spoke with (the client's `reference`).
 */
export function infoVars(client: { name: string | null; company: string | null; /** From their City column */ city?: string | null; reference?: string | null }, sender: string, bookingUrl: string, version: InfoVersion = "referral"): InfoVars {
  const reference = client.reference?.trim() || null;
  const greet = clientFirstName(client) ?? (version === "direct" ? clientFirstName({ name: reference }) : null);
  return { firstName: greet ?? "there", company: client.company?.trim() || "your business", city: client.city?.trim() || "your city", reference: reference || "Your team", sender, bookingUrl };
}

/** Fills the placeholders; {booking_button} is left for the renderer to turn into the booking link. */
export function fill(text: string, v: InfoVars) {
  return text
    .replace(/\{first_name\}/g, v.firstName)
    .replace(/\{company\}/g, v.company)
    .replace(/\{city\}/g, v.city)
    .replace(/\{reference\}/g, v.reference)
    .replace(/\{sender\}/g, v.sender)
    .replace(/\{booking_link\}/g, v.bookingUrl);
}

/**
 * The email from a subject and body (placeholders filled here). A paragraph that's just {booking_button}
 * becomes the booking link; with none, the link goes at the end.
 */
export function infoEmail(input: { subject: string; body: string; vars: InfoVars; from: string; unsubscribeUrl: string; /** Where else questions can go; Anryh Labs' inbox if left out */ contact?: string }) {
  const contact = input.contact?.trim() || INFO_CONTACT_EMAIL;
  const subject = fill(input.subject, input.vars).replace(/\s+/g, " ").trim();
  const paras = fill(input.body, input.vars)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paras.some((p) => p === "{booking_button}")) paras.push("{booking_button}");
  const blocks = paras.map((p): PlainBlock => {
    if (p === "{booking_button}") return { link: INFO_CTA_LABEL, url: input.vars.bookingUrl };
    // A paragraph whose lines all start with "- " or "• " is a bulleted list
    const lines = p.split(/\r?\n/).map((l) => l.trim());
    return lines.every((l) => /^[-•*]\s+/.test(l)) ? { list: lines.map((l) => l.replace(/^[-•*]\s+/, "")) } : { p };
  });
  return plainEmail({ subject, blocks, footer: [`${input.from} · `, { link: contact, url: `mailto:${contact}` }, " · ", { link: "Unsubscribe", url: input.unsubscribeUrl }] });
}
