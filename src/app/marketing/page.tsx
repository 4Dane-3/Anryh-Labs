import type { Metadata } from "next";
import { DEMO_MAILTO, SiteFooter, SiteHeader, SiteShell } from "@/components/site/SiteChrome";
import { GlassHero } from "@/components/site/GlassHero";
import { Board } from "@/components/site/Board";
import { CreativeCycle } from "@/components/site/CreativeCycle";
import { Diagnose } from "@/components/site/Diagnose";
import { SignalChain } from "@/components/site/SignalChain";
import { BrainPreview } from "@/components/site/BrainPreview";
import { SlipFile } from "@/components/site/SlipFile";
import { PhoneStory } from "@/components/site/PhoneStory";
import { Limits } from "@/components/site/Limits";
import Link from "next/link";
import { FaqList } from "@/components/site/FaqList";
import { JsonLd, faqLd } from "@/components/site/JsonLd";
import { ClinicIncluded } from "@/components/site/ClinicIncluded";
import { HOME_FAQS } from "@/lib/seo/faqs";
import { absoluteUrl, pageMeta } from "@/lib/site";
import "@/components/site/content.css";

export const metadata: Metadata = pageMeta({
  title: "meta ads for hair transplant clinics · anryh labs",
  description:
    "we fill consultation calendars for hair transplant clinics with facebook and instagram ads. migz ai makes and runs the ads every day, and emma, our ai assistant, calls every inquiry within about a minute to book the consultation. one clinic per city.",
  path: "/marketing",
});

const PARTS = [
  {
    name: "migz ai runs your meta ads",
    goal: "our ai media buyer",
    lead: "facebook and instagram only, in your clinic’s own ad account, run every day.",
    points: [
      "adults near your clinic, within the radius you pick",
      "video and image ads around your surgeon, your credentials and your offer",
      "budget moves to the ads that book, and the rest get paused",
      "fresh ads every two weeks",
      "you approve every video before it runs",
      "meta’s health ad rules followed: no before-and-afters, no promised results",
    ],
  },
  {
    name: "emma books the consultation",
    goal: "our ai assistant",
    lead: "she calls every inquiry within about a minute, while they’re still thinking about it.",
    points: [
      "says she’s an ai assistant, and checks they’re 18 or older",
      "books the free consultation on your calendar",
      "calls back the ones who don’t pick up",
      "calls between 8am and 8pm their time; overnight inquiries come first the next morning",
      "never comments on anyone’s hair, quotes a price or promises a result",
      "passes anyone who wants a person to your team",
    ],
  },
];

export default function MarketingPage() {
  return (
    <SiteShell>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Service",
            name: "meta ads for hair transplant clinics",
            url: absoluteUrl("/marketing"),
            provider: { "@type": "Organization", name: "anryh labs", url: absoluteUrl() },
            description:
              "anryh labs fills consultation calendars for hair transplant clinics with meta (facebook and instagram) ads: migz ai makes and runs the ads, and emma, an ai assistant, calls every inquiry and books the consultation.",
          },
          faqLd(HOME_FAQS),
        ]}
      />
      <SiteHeader />
      <main>
        <GlassHero />

        <div className="sb-deep">
          <section className="sb-sec" aria-labelledby="what-h">
            <h2 className="sb-h2" id="what-h" data-reveal>
              built only for hair transplant clinics.
            </h2>
            <p className="cx-answer">
              anryh labs brings <b>hair transplant clinics</b> more booked consultations from facebook and instagram. we make your ads
              and run them every day, then call every inquiry within about a minute and book the consultation on your calendar. we
              partner with <b>one clinic per city</b>, so you never compete with another client of ours.
            </p>
          </section>

          <section className="sb-sec" id="who" aria-labelledby="who-h">
            <h2 className="sb-h2" id="who-h" data-reveal>
              two parts, one calendar.
            </h2>
            <ul className="cx-verts">
              {PARTS.map((v) => (
                <li key={v.name}>
                  <small>{v.goal}</small>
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

          <section className="sb-sec" aria-labelledby="board-h">
            <h2 className="sb-h2" id="board-h" data-reveal>
              your whole campaign, live.
            </h2>
            <Board />
          </section>

          <section className="sb-sec" aria-labelledby="reads">
            <h2 className="sb-h2" id="reads" data-reveal>
              it reads the numbers, then fixes the campaign.
            </h2>
            <Diagnose />
            <p className="sb-note" style={{ marginTop: 16 }}>
              sample reads with illustrative numbers. migz ai checks results through the day, acts within your limits, and
              when the right move is to wait, it says so.
            </p>
          </section>

          <section className="sb-sec" aria-labelledby="calls">
            <h2 className="sb-h2" id="calls" data-reveal>
              consultations, not clicks.
            </h2>
            <div className="calls">
              <SignalChain />
              <BrainPreview />
            </div>
          </section>

          <section className="sb-sec" aria-labelledby="slips">
            <h2 className="sb-h2" id="slips" data-reveal>
              every move comes with a reason.
            </h2>
            <SlipFile />
            <p className="sb-note" style={{ marginTop: 16 }}>
              sample activity, written the way migz ai writes it in your dashboard.
            </p>
          </section>

          <section className="sb-sec" aria-labelledby="creatives">
            <h2 className="sb-h2" id="creatives" data-reveal>
              10 to 13 ads at launch. better ones every cycle.
            </h2>
            <CreativeCycle />
            <p className="sb-note" style={{ marginTop: 16 }}>
              illustration. how many ads launch depends on your daily budget.
            </p>
          </section>

          <section className="sb-sec" id="how" aria-labelledby="how-h">
            <h2 className="sb-h2" id="how-h" data-reveal>
              from ad to booked consultation.
            </h2>
            <PhoneStory />
            <p className="sb-note" style={{ marginTop: 16 }}>
              illustrations with sample names. your page uses your clinic’s own name, fonts and colours.
            </p>
          </section>

          <section className="sb-sec" id="limits" aria-labelledby="limits-h">
            <h2 className="sb-h2" id="limits-h" data-reveal>
              hard limits it can’t cross.
            </h2>
            <Limits />
          </section>

          <section className="sb-sec" id="included" aria-labelledby="included-h">
            <h2 className="sb-h2" id="included-h" data-reveal>
              what you get.
            </h2>
            <ClinicIncluded />
          </section>

          <section className="sb-sec" id="faq" aria-labelledby="faq-h">
            <h2 className="sb-h2" id="faq-h" data-reveal>
              questions, answered.
            </h2>
            <FaqList faqs={HOME_FAQS} />
          </section>

          <section className="sb-sec" id="agencies" aria-labelledby="agencies-h">
            <h2 className="sb-h2" id="agencies-h" data-reveal>
              run an agency?
            </h2>
            <p className="cx-answer">
              we’re opening a community for agency owners, with the tools we use ourselves: our crm, our prompts, a step-by-step setup
              guide and pointers from running it.
            </p>
            <p className="cx-links">
              <Link href="/agencies">join the waitlist</Link>
            </p>
          </section>

          <section className="sb-close" aria-labelledby="close-h">
            <h2 className="sb-h2" id="close-h">
              is your city still open?
            </h2>
            <a href={DEMO_MAILTO} className="sb-cta">
              reach out
            </a>
            <p className="sb-invite">one clinic per city. tell us your clinic, your city and your monthly ad budget and we’ll reply.</p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </SiteShell>
  );
}
