import type { Metadata } from "next";
import { SiteFooter, SiteHeader, SiteShell } from "@/components/site/SiteChrome";
import { FaqList } from "@/components/site/FaqList";
import { JsonLd, breadcrumbLd, faqLd } from "@/components/site/JsonLd";
import { WaitlistForm } from "@/components/site/WaitlistForm";
import type { Faq } from "@/lib/seo/insurance-types";
import { absoluteUrl, pageMeta } from "@/lib/site";
import "@/components/site/content.css";

export const metadata: Metadata = pageMeta({
  title: "for agencies · anryh labs",
  description: "a community for agency owners, with the tools anryh labs runs on: the crm, the prompts, a step-by-step setup guide and pointers. join the waitlist.",
  path: "/agencies",
});

const INSIDE = [
  {
    kind: "tools",
    name: "the crm we use every day",
    lead: "your own copy for your agency, with your clients, your team and your name on the emails.",
    points: [
      "call clients from the browser on your own number",
      "call notes written for you: a summary, the next tasks and the client’s details filled in",
      "an info email ready to send, and follow-ups that go out by themselves",
      "a calendar with a booking link and reminders",
      "a content tab that edits raw videos in a style you like",
      "csv import for your call lists",
    ],
  },
  {
    kind: "prompts",
    name: "the prompts behind it",
    lead: "copy them, change the niche, use them for your own clients.",
    points: [
      "finding businesses to call, ready to import",
      "cold call scripts, with answers to the usual pushback",
      "ad hooks, scripts and video ideas",
      "the follow-up email for “just send me something”",
      "an ai voice agent that calls new leads",
    ],
  },
  {
    kind: "setup guide",
    name: "set up step by step",
    lead: "from an empty account to your first call, in order.",
    points: [
      "getting into the crm and adding your team",
      "connecting your phone number, email address and ai keys",
      "writing your info email and follow-ups",
      "importing your first list",
      "making your first call and reading the notes",
    ],
  },
  {
    kind: "pointers",
    name: "what we’ve learned doing it",
    lead: "short, specific advice from running our own agency.",
    points: [
      "picking one niche and saying no to the rest",
      "why we take one client per city, and how to pitch it",
      "calling new leads within a minute",
      "staying inside meta’s ad rules",
      "pricing it, and what to put in your scope of work",
    ],
  },
];

const FAQS: Faq[] = [
  { q: "when does it open?", a: "we haven't set a date. people on the waitlist hear first, by email." },
  { q: "what does it cost?", a: "we haven't set a price yet. joining the waitlist is free and doesn't commit you to anything." },
  {
    q: "do i need my own accounts?",
    a: "for calling, emails and ai notes, yes: your own phone, email and ai accounts, which you pay for directly. the setup guide walks you through each one.",
  },
  { q: "is it only for agencies that work with clinics?", a: "no. we work with hair transplant clinics ourselves, but the crm, the prompts and the guide work for any local niche." },
];

export default function AgenciesPage() {
  return (
    <SiteShell>
      <JsonLd
        data={[
          faqLd(FAQS),
          breadcrumbLd([
            { name: "home", url: absoluteUrl() },
            { name: "for agencies", url: absoluteUrl("/agencies") },
          ]),
        ]}
      />
      <SiteHeader />
      <main>
        <div className="sb-help cx-wait">
          <div>
            <h1 className="sb-h2">run your agency on what we run ours on.</h1>
            <p className="sb-lead">a community for agency owners: our crm, our prompts, a setup guide and pointers from doing the work.</p>
          </div>
          <WaitlistForm />
        </div>

        <div className="sb-deep">
          <section className="sb-sec" aria-labelledby="inside-h">
            <h2 className="sb-h2" id="inside-h" data-reveal>
              what’s inside.
            </h2>
            <ul className="cx-verts">
              {INSIDE.map((v) => (
                <li key={v.kind}>
                  <small>{v.kind}</small>
                  <b>{v.name}</b>
                  <p>{v.lead}</p>
                  <ul>
                    {v.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>

          <section className="sb-sec" aria-labelledby="afaq-h">
            <h2 className="sb-h2" id="afaq-h" data-reveal>
              questions, answered.
            </h2>
            <FaqList faqs={FAQS} />
            <p className="cx-links">
              <a href="#waitlist">join the waitlist</a>
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </SiteShell>
  );
}
