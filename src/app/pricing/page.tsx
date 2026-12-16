import type { Metadata } from "next";
import { Bullets, ContentPage, Crumbs, H1, H2, InviteLine } from "@/components/site/ContentPage";
import { FaqList } from "@/components/site/FaqList";
import { JsonLd, breadcrumbLd, faqLd } from "@/components/site/JsonLd";
import { ClinicPricing } from "@/components/site/PricingBlock";
import { CLINIC_MONTHLY, CLINIC_PRICING_SUMMARY, SETUP_FEE } from "@/lib/pricing";
import { PRICING_FAQS } from "@/lib/seo/faqs";
import { absoluteUrl, pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "pricing · anryh labs · meta ads for hair transplant clinics",
  description: `anryh labs pricing for hair transplant clinics: ${CLINIC_PRICING_SUMMARY}`,
  path: "/pricing",
});

export default function PricingPage() {
  return (
    <ContentPage>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "Service",
            name: "meta ads for hair transplant clinics",
            serviceType: "meta (facebook and instagram) ad management, ad creative and consultation booking for hair transplant clinics",
            provider: { "@type": "Organization", name: "anryh labs", url: absoluteUrl() },
            areaServed: "US",
            url: absoluteUrl("/pricing"),
            description: CLINIC_PRICING_SUMMARY,
            offers: [
              { "@type": "Offer", name: "one-time setup", price: String(SETUP_FEE), priceCurrency: "USD" },
              { "@type": "Offer", name: "monthly", price: String(CLINIC_MONTHLY), priceCurrency: "USD", description: CLINIC_PRICING_SUMMARY },
            ],
          },
          faqLd(PRICING_FAQS),
          breadcrumbLd([
            { name: "home", url: absoluteUrl() },
            { name: "pricing", url: absoluteUrl("/pricing") },
          ]),
        ]}
      />

      <Crumbs items={[{ name: "home", href: "/" }, { name: "pricing" }]} />
      <H1>pricing</H1>
      <p className="cx-answer">
        <b>hair transplant clinics:</b> {CLINIC_PRICING_SUMMARY}
      </p>

      <H2 id="covers">what you get</H2>
      <ClinicPricing />

      <H2 id="no-guarantees">what we promise, and what we don&apos;t</H2>
      <Bullets
        items={[
          "one clinic per city. we won't take on another hair transplant clinic in yours while we work together.",
          "no promise of a number of consultations or patients. nobody can honestly make one.",
          "every change migz ai makes comes with a reason you can read in your dashboard, and it can't spend past your budget.",
          "the ads run in your own meta ad account, the leads are yours, and you can remove access any time.",
        ]}
      />

      <H2 id="questions">questions about pricing</H2>
      <FaqList faqs={PRICING_FAQS} />

      <InviteLine />
    </ContentPage>
  );
}
