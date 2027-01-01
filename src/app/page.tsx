import Link from "next/link";
import type { Metadata } from "next";
import { AnryhMark } from "@/components/brand/AnryhMark";
import { HomeHeader } from "@/components/site/HomeHeader";
import { JsonLd } from "@/components/site/JsonLd";
import { SiteFooter } from "@/components/site/SiteChrome";
import { SiteEffects } from "@/components/site/SiteEffects";
import { absoluteUrl, pageMeta } from "@/lib/site";
import "@/components/site/home.css";

export const metadata: Metadata = pageMeta({
  title: "anryh labs · ai that does the work",
  description: "ai that runs your ads, calls your leads and writes up your calls. meet migz, emma and the tools anryh labs runs on.",
  path: "/",
});

// The same every render, so the server and the browser draw the same wave
const WAVE = Array.from({ length: 72 }, (_, i) => {
  const near = 1 - Math.abs(i - 35.5) / 40;
  const x = Math.sin((i + 1) * 12.9898) * 43758.5453;
  return Math.round(14 + near * (30 + (x - Math.floor(x)) * 56));
});

export default function Home() {
  return (
    <div className="site hm">
      <SiteEffects />
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "anryh labs",
            url: absoluteUrl(),
            logo: absoluteUrl("/anryh-labs-logo.png"),
            email: "anryhlabs@gmail.com",
            description: "anryh labs builds ai that does the work: migz ai makes and runs meta ads, and emma, an ai assistant, calls leads and books them.",
          },
          { "@context": "https://schema.org", "@type": "WebSite", name: "anryh labs", url: absoluteUrl() },
        ]}
      />
      <HomeHeader />
      <main>
        <section className="hm-hero" aria-labelledby="hm-title">
          <h1 id="hm-title">ai that does the work.</h1>
          <p>it runs the ads, calls the leads and writes the notes.</p>
          <div className="hm-acts">
            <Link href="/contact" className="hm-btn hm-btn--lime">
              talk to us
            </Link>
            <a href="#solutions" className="hm-more">
              see what it does
            </a>
          </div>
          <AnryhMark className="hm-rotor" />
        </section>

        <div className="hm-tiles" id="solutions">
          <section className="hm-tile hm-tile--wide hm-lime" aria-labelledby="t-emma">
            <h2 id="t-emma">emma</h2>
            <p>she calls every new lead within about a minute, and books them.</p>
            <div className="hm-acts">
              <Link href="/marketing#how" className="hm-btn hm-btn--navy">
                see how she calls
              </Link>
            </div>
            <div className="hm-call" data-reveal>
              <div className="hm-wave" aria-hidden="true">
                {WAVE.map((h, i) => (
                  <i key={i} style={{ height: `${h}%`, animationDelay: `${(i % 12) * -130}ms` }} />
                ))}
              </div>
              <p>“hi, this is emma, an ai assistant. is now a good time?”</p>
            </div>
          </section>

          <section className="hm-tile hm-navy" aria-labelledby="t-migz">
            <h2 id="t-migz">migz ai</h2>
            <p>makes your meta ads, then runs them every day.</p>
            <div className="hm-acts">
              <Link href="/marketing" className="hm-btn hm-btn--lime">
                meet migz
              </Link>
            </div>
            <div className="hm-ads" data-reveal>
              <div>
                <b>consultation video</b>
                <span>cost per booking</span>
                <strong>$58</strong>
                <em className="up">budget up $15 a day</em>
              </div>
              <div>
                <b>clinic photo ad</b>
                <span>cost per booking</span>
                <strong>$212</strong>
                <em>paused</em>
              </div>
              <small>sample numbers</small>
            </div>
          </section>

          <section className="hm-tile hm-gray" aria-labelledby="t-crm">
            <h2 id="t-crm">notes that write themselves</h2>
            <p>a crm that sums up each call and lists what to do next.</p>
            <div className="hm-acts">
              <Link href="/agencies" className="hm-btn hm-btn--navy">
                join the waitlist
              </Link>
            </div>
            <div className="hm-note" data-reveal>
              <b>call with dana, 6 min</b>
              <p>wants to start in march. asked about the contract.</p>
              <ul>
                <li>send the info email</li>
                <li>call back thursday at 2</li>
              </ul>
              <small>sample call</small>
            </div>
          </section>

          <section className="hm-tile hm-orange" aria-labelledby="t-coach">
            <h2 id="t-coach">a coach on every call</h2>
            <p>it hears the objection and shows you what to say.</p>
            <div className="hm-acts">
              <Link href="/agencies" className="hm-btn hm-btn--navy">
                join the waitlist
              </Link>
            </div>
            <div className="hm-coach" data-reveal>
              <p>“we already have someone for that.”</p>
              <p>“makes sense. what would you change about how it’s going?”</p>
              <small>sample call</small>
            </div>
          </section>

          <section className="hm-tile hm-blue" aria-labelledby="t-clinics">
            <h2 id="t-clinics">for hair transplant clinics</h2>
            <p>migz and emma together, filling your calendar. one clinic per city.</p>
            <div className="hm-acts">
              <Link href="/marketing" className="hm-btn hm-btn--navy">
                see the service
              </Link>
            </div>
            <div className="hm-week" data-reveal>
              {["mon", "tue", "wed", "thu", "fri"].map((d, i) => (
                <div key={d}>
                  <span>{d}</span>
                  {Array.from({ length: [3, 4, 2, 5, 3][i] }, (_, k) => (
                    <i key={k} style={{ transitionDelay: `${(i * 3 + k) * 55}ms` }} />
                  ))}
                </div>
              ))}
              <small>sample week</small>
            </div>
          </section>
        </div>

        <section className="hm-end" aria-labelledby="hm-end">
          <h2 id="hm-end">put it to work.</h2>
          <Link href="/contact" className="hm-btn hm-btn--lime">
            talk to us
          </Link>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
