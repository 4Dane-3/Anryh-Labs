import type { Metadata } from "next";
import "./globals.css";
import { ErrorReporter } from "@/components/ErrorReporter";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  openGraph: { siteName: SITE_NAME, type: "website", locale: "en_US" },
  title: "anryh labs · meta ads for hair transplant clinics",
  description:
    "we fill consultation calendars for hair transplant clinics with facebook and instagram ads. migz ai makes and runs the ads every day, and emma, our ai assistant, calls every inquiry within about a minute to book the consultation. one clinic per city.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Lets CSS hide things for entrance animations only when script is running */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        <link rel="stylesheet" href="https://use.typekit.net/ypg2syz.css" />
      </head>
      <body
        className="antialiased font-manifold"
      >
        <ErrorReporter />
        {children}
      </body>
    </html>
  );
}
