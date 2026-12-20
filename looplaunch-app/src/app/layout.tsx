import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import { GeistMono } from "geist/font/mono";
import { getSiteUrl, siteConfig } from "@/lib/seo";
import { THEME_SCRIPT } from "@/lib/theme";
import { BrowserBar } from "@/components/ui/BrowserBar";
import { Toaster } from "@/components/ui/Toaster";
import { NavProgress } from "@/components/app/NavProgress";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";
import "./globals.css";

// One family for the whole product: landing page, app and the interface fragments on the page.
const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-brand",
  display: "swap",
});

const siteUrl = getSiteUrl();

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: siteConfig.title,
    template: "%s | Loop Launch",
  },
  description: siteConfig.description,
  applicationName: "Loop Launch",
  keywords: siteConfig.keywords,
  authors: [{ name: "Loop Launch", url: siteUrl }],
  creator: "Loop Launch",
  publisher: "Loop Launch",
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: [
      { url: "/icon.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: "/apple-icon.png",
  },
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: siteConfig.title,
    description: siteConfig.description,
    url: siteUrl,
    siteName: "Loop Launch",
    images: [
      {
        url: "/logo-black.png",
        width: 1200,
        height: 630,
        alt: siteConfig.title,
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.title,
    description: siteConfig.description,
    images: ["/logo-black.png"],
    creator: "@looplaunch",
  },
  robots: {
    index: true,
    follow: true,
    nocache: false,
    googleBot: {
      index: true,
      follow: true,
      noimageindex: false,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? {
        verification: {
          google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
        },
      }
    : {}),
  other: {
    // Verifies looplaunch.co as Loop Launch's business profile in ChatGPT (requested 2026-12-11).
    // Static metadata, so it is always rendered in <head>, never streamed into <body>.
    "business-profile-verification": "WWrAHqLV6mtIR6qPoKaCByLVf9gGoKt0C1yLTyyacRY",
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      "url": siteUrl,
      "name": "Loop Launch",
      // The one-word spellings people type into Google, so "looplaunch" matches this site by name.
      "alternateName": ["LoopLaunch", "looplaunch.co"],
      "description": siteConfig.description,
      "inLanguage": "en-US",
    },
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      "name": "Loop Launch",
      "url": siteUrl,
      "logo": `${siteUrl}/logo.png`,
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${siteUrl}/#software`,
      "name": "Loop Launch",
      "applicationCategory": "BusinessApplication",
      "operatingSystem": "Web Browser",
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "USD",
      },
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // data-scroll-behavior: Next turns the smooth scrolling off while it jumps to the top of a new page.
    // data-theme: the script below turns it to light before the first paint, so React mustn't mind the difference.
    <html lang="en" data-theme="dark" suppressHydrationWarning data-scroll-behavior="smooth" className={`${figtree.variable} ${GeistMono.variable} h-full antialiased`}>
      <head>
        {/* Here and not in `viewport`: Next writes that one again on every page change, back to dark */}
        <meta name="theme-color" content="#000000" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <GoogleAnalytics />
        <BrowserBar />
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
