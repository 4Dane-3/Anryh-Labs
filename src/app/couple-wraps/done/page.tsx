import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { Bow, WrapFooter } from "@/components/couple-wraps/Chrome";
import { ShareLink } from "@/components/couple-wraps/ShareLink";
import { paidWrap, wrapLink } from "@/lib/couple-wraps/server";

export const metadata: Metadata = { title: "Your couple wrap is ready", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Where Stripe sends people after paying. The payment is checked with Stripe itself, so this works even if the webhook is late. */
export default async function DonePage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const id = await paidWrap((await searchParams).paid).catch((e) => {
    console.error("couple wrap thank-you failed", e);
    return null;
  });
  const link = id ? wrapLink(id) : null;
  return (
    <div className="cwp cwp-done">
      <link rel="stylesheet" href="/wrap/fonts/fonts.css" precedence="default" />
      <main>
        <Bow />
        {link && id ? (
          <>
            <h1>It’s ready to send</h1>
            <p>Only people with this link can open it.</p>
            <ShareLink link={link} id={id} />
            <div className="cwp-qr" role="img" aria-label="A code that opens your page" dangerouslySetInnerHTML={{ __html: await QRCode.toString(link, { type: "svg", margin: 0, color: { dark: "#2a1a20", light: "#0000" } }) }} />
            <p>Giving it in person? Print this code, or let them scan your screen.</p>
            <p>
              Spotted a typo? <Link href="/couple-wraps?step=finish">Change your page</Link> for free, in this browser.
            </p>
          </>
        ) : (
          <>
            <h1>We’re still checking your payment</h1>
            <p>Refresh this page in a minute. Your link is also emailed to you once the payment goes through. If it doesn’t arrive, write to us and we’ll sort it out.</p>
            <p>
              <Link href="/contact">Get help</Link>
            </p>
          </>
        )}
      </main>
      <WrapFooter />
    </div>
  );
}
