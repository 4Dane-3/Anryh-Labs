import type { Metadata } from "next";
import { Builder } from "@/components/couple-wraps/Builder";
import { Bow, WrapFooter } from "@/components/couple-wraps/Chrome";
import { JsonLd, faqLd } from "@/components/site/JsonLd";
import { PRICE, PRICE_CENTS } from "@/lib/couple-wraps/core";
import { absoluteUrl, pageMeta } from "@/lib/site";

const description = `Turn your photos, songs and inside jokes into an animated page for your person. Build it, see the whole thing, then pay ${PRICE} for a private link to send.`;
export const metadata: Metadata = pageMeta({ title: "Couple Wraps · make your year together into a page", description, path: "/couple-wraps" });

const FAQS = [
  { q: "What do I get?", a: "One animated page with your photos, words and music, and a private link to send. They tap the link and it opens on their phone. No app." },
  { q: "When do I pay?", a: `After you've seen the whole page. Building and previewing are free, and the link costs ${PRICE} once.` },
  { q: "Who can see it?", a: "Anyone who has the link. We ask search engines not to list these pages, and the link can't be guessed." },
  { q: "Can I change it after I pay?", a: "Yes, for free. Come back to this page in the same browser, make your changes and save. The link stays the same." },
  { q: "Where are my photos kept?", a: "In your browser while you build. They're uploaded when you ask for your link. If you don't pay, we delete them after about a week." },
];

export default function CoupleWrapsPage() {
  return (
    <div className="cwp">
      <link rel="stylesheet" href="/wrap/fonts/fonts.css" precedence="default" />
      <JsonLd
        data={[
          { "@context": "https://schema.org", "@type": "Product", name: "Couple wrap", description, url: absoluteUrl("/couple-wraps"), image: absoluteUrl("/wrap/cover.jpg"), offers: { "@type": "Offer", price: (PRICE_CENTS / 100).toFixed(2), priceCurrency: "USD", availability: "https://schema.org/InStock" } },
          faqLd(FAQS),
        ]}
      />
      <header className="cwp-head">
        <h1>
          <Bow />
          Couple Wraps
        </h1>
        <p>Build it and see it free. {PRICE} to send it.</p>
        <a href="#music">Adding music</a>
      </header>
      <main>
        <Builder price={PRICE} />

        <section className="cwp-sec cwp-music" id="music" aria-labelledby="music-h">
          <div>
            <h2 id="music-h">Put your song in it</h2>
            <p>There are five songs ready to use. To add your own, you need it as a file: MP3, M4A or WAV, up to 15 MB.</p>
          </div>
          <ol>
            <li>
              <h3>Get the file</h3>
              <p>
                <b>Free songs:</b> go to{" "}
                <a href="https://pixabay.com/music/" target="_blank" rel="noreferrer">
                  Pixabay Music
                </a>
                , find one you like and tap download. You get an MP3 that’s free to use in something you make.
              </p>
              <p>
                <b>Your own voice:</b> record it in Voice Memos on an iPhone, then tap Share and Save to Files. On Android, use the Recorder app.
              </p>
              <p>
                <b>A song you made or have permission to use:</b> save it to your phone or computer.
              </p>
            </li>
            <li>
              <h3>Add it</h3>
              <p>In the Music step, tap the song, then “Add your own song”, and pick the file.</p>
            </li>
            <li>
              <h3>Slide to the good part</h3>
              <p>You’ll see the song as a wave. Drag it until your part is inside the frame, and choose 15, 30 or 60 seconds. It plays as you go.</p>
            </li>
            <li>
              <h3>Use this part</h3>
              <p>Keep one song all the way through, or give each part of the page its own. Songs fade into each other as they scroll.</p>
            </li>
          </ol>
          <p className="cwp-note">
            Songs in Spotify, Apple Music and YouTube videos are locked, and copying them out isn’t allowed, so they won’t work here. If your song is on one of those, write its name on the page and tell them to
            press play first.
          </p>
        </section>

        <section className="cwp-sec" aria-labelledby="faq-h">
          <h2 id="faq-h">Good to know</h2>
          <dl>
            {FAQS.map((f) => (
              <div key={f.q}>
                <dt>{f.q}</dt>
                <dd>{f.a}</dd>
              </div>
            ))}
          </dl>
          <a href="#builder" className="cwp-btn">
            Back to my page
          </a>
        </section>
      </main>
      <WrapFooter />
    </div>
  );
}
